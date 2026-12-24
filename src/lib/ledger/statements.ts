import type { LedgerType, PrismaClient } from "@prisma/client";
import { accountBalances, type AccountBalance } from "./reports";
import { syncLedger } from "./sync";

// Financial statements straight from the journals. No year-end closing entries are needed:
// profit of earlier years is shown as retained earnings, the current year's as "profit for the year".

/** Post the latest document changes before a report; a failure is returned, not thrown. */
export async function freshBooks(db: PrismaClient): Promise<string> {
  try {
    await syncLedger(db, "Automatic");
    return "";
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

export type Row = { id: string; code: string; name: string; amount: number };
const rows = (list: AccountBalance[], pred: (a: AccountBalance) => boolean): Row[] =>
  list.filter((a) => pred(a) && a.balance !== 0).map((a) => ({ id: a.id, code: a.code, name: a.name, amount: a.balance }));
const total = (r: Row[]) => r.reduce((s, x) => s + x.amount, 0);

/** 5000-5999 expense accounts are cost of sales; the rest of the expenses are operating expenses. */
const isCostOfSales = (a: { type: LedgerType; code: string }) => a.type === "EXPENSE" && /^5\d{3}/.test(a.code);

export async function incomeStatement(db: PrismaClient, from: Date, to: Date) {
  const list = await accountBalances(db, { from, to });
  const income = rows(list, (a) => a.type === "INCOME");
  const cos = rows(list, (a) => isCostOfSales(a));
  const expenses = rows(list, (a) => a.type === "EXPENSE" && !isCostOfSales(a));
  const revenue = total(income);
  const grossProfit = revenue - total(cos);
  return { income, cos, expenses, revenue, costOfSales: total(cos), grossProfit, totalExpenses: total(expenses), netProfit: grossProfit - total(expenses) };
}

/** Balance sheet at the end of the day before `to` (exclusive). */
export async function balanceSheet(db: PrismaClient, to: Date, yearStart: Date) {
  const [all, before] = await Promise.all([accountBalances(db, { to }), accountBalances(db, { to: yearStart })]);
  const profitOf = (l: AccountBalance[]) => l.filter((a) => a.type === "INCOME").reduce((s, a) => s + a.balance, 0) - l.filter((a) => a.type === "EXPENSE").reduce((s, a) => s + a.balance, 0);
  const assets = rows(all, (a) => a.type === "ASSET");
  const liabilities = rows(all, (a) => a.type === "LIABILITY");
  const equity = rows(all, (a) => a.type === "EQUITY");
  const priorProfit = profitOf(before);
  const yearProfit = profitOf(all) - priorProfit;
  if (priorProfit) equity.push({ id: "", code: "", name: "Profit of earlier years (not yet moved to retained earnings)", amount: priorProfit });
  equity.push({ id: "", code: "", name: "Profit for the year to date", amount: yearProfit });
  const totalAssets = total(assets);
  const totalLiabilities = total(liabilities);
  const totalEquity = total(equity);
  return { assets, liabilities, equity, totalAssets, totalLiabilities, totalEquity, difference: totalAssets - totalLiabilities - totalEquity };
}

export type CashGroup = { key: string; label: string; amount: number };

const CASH_LABELS: Record<string, string> = {
  AR: "Received from customers",
  AP: "Paid to suppliers",
  CLAIMS: "Staff expense claims paid back",
  VAT: "VAT paid to / refunded by SARS, and VAT on bank items",
  EXPENSE: "Expenses paid directly",
  INCOME: "Other income received",
  ASSET: "Equipment, deposits and other assets",
  LIABILITY: "Loans and other liabilities",
  EQUITY: "Owners: capital, drawings, opening balances",
};
const CASH_ORDER = ["AR", "INCOME", "AP", "EXPENSE", "CLAIMS", "VAT", "ASSET", "LIABILITY", "EQUITY"];

/**
 * Cash flow (direct method): every movement on the bank and cash accounts, grouped by what the
 * other side of the journal was. Transfers between two bank accounts cancel out.
 */
export async function cashFlow(db: PrismaClient, from: Date, to: Date) {
  const banks = await db.ledgerAccount.findMany({ where: { isBank: true }, select: { id: true } });
  const bankIds = new Set(banks.map((b) => b.id));
  const [opening, entries] = await Promise.all([
    db.journalLine.aggregate({ where: { accountId: { in: [...bankIds] }, entry: { date: { lt: from } } }, _sum: { debit: true, credit: true } }),
    db.journalEntry.findMany({
      where: { date: { gte: from, lt: to }, lines: { some: { accountId: { in: [...bankIds] } } } },
      select: { lines: { select: { accountId: true, debit: true, credit: true, account: { select: { type: true, system: true } } } } },
    }),
  ]);
  const groups = new Map<string, number>();
  for (const e of entries) {
    // Cash moved = − (sum of the other lines); give each other line its share directly.
    for (const l of e.lines) {
      if (bankIds.has(l.accountId)) continue;
      const sys = l.account.system;
      const key = sys === "AR" || sys === "AP" || sys === "CLAIMS" ? sys : sys === "VAT_INPUT" || sys === "VAT_OUTPUT" ? "VAT" : l.account.type;
      groups.set(key, (groups.get(key) ?? 0) + (l.credit - l.debit));
    }
  }
  const list: CashGroup[] = CASH_ORDER.filter((k) => groups.get(k)).map((k) => ({ key: k, label: CASH_LABELS[k], amount: groups.get(k)! }));
  const openingCash = (opening._sum.debit ?? 0) - (opening._sum.credit ?? 0);
  const net = list.reduce((s, g) => s + g.amount, 0);
  return { groups: list, openingCash, net, closingCash: openingCash + net };
}

/**
 * VAT201 worksheet for a VAT period, from the VAT accounts. Field numbers follow the SARS
 * VAT201 return; check them against the form on eFiling before submitting.
 */
export async function vat201(db: PrismaClient, from: Date, to: Date, rate: number) {
  const entries = await db.journalEntry.findMany({
    where: { date: { gte: from, lt: to } },
    select: { lines: { select: { debit: true, credit: true, account: { select: { type: true, system: true, isBank: true, code: true } } } } },
  });
  let outputTax = 0;
  let salesNoVat = 0;
  let inputCapital = 0;
  let inputOther = 0;
  for (const e of entries) {
    const out = e.lines.filter((l) => l.account.system === "VAT_OUTPUT").reduce((s, l) => s + l.credit - l.debit, 0);
    const inp = e.lines.filter((l) => l.account.system === "VAT_INPUT").reduce((s, l) => s + l.debit - l.credit, 0);
    const sales = e.lines.filter((l) => l.account.type === "INCOME").reduce((s, l) => s + l.credit - l.debit, 0);
    outputTax += out;
    if (!out) salesNoVat += sales;
    // Input VAT on a journal that also buys a fixed asset (non-bank, non-system asset account) is capital goods.
    const capital = e.lines.some((l) => l.account.type === "ASSET" && !l.account.isBank && !l.account.system && l.debit > l.credit && /^14/.test(l.account.code));
    if (capital) inputCapital += inp;
    else inputOther += inp;
  }
  const field1 = Math.round((outputTax * (100 + rate)) / rate); // standard-rated supplies incl. VAT
  const totalOutput = outputTax;
  const totalInput = inputCapital + inputOther;
  return { field1, field4: outputTax, salesNoVat, field13: totalOutput, field14: inputCapital, field15: inputOther, field19: totalInput, field20: totalOutput - totalInput };
}

export type AgedDebtorRow = { customerId: string; name: string; buckets: number[]; total: number };

/** Aged debtors by invoice due date (sent and part-paid invoices). */
export async function agedDebtors(db: PrismaClient, ageBucket: (d: Date) => number, bucketCount: number) {
  const invoices = await db.invoice.findMany({
    where: { status: { in: ["SENT", "PARTIALLY_PAID"] } },
    select: { customerId: true, total: true, amountPaid: true, dueDate: true, customer: { select: { name: true } } },
  });
  const map = new Map<string, AgedDebtorRow>();
  for (const i of invoices) {
    const owed = i.total - i.amountPaid;
    if (owed <= 0) continue;
    const r = map.get(i.customerId) ?? { customerId: i.customerId, name: i.customer.name, buckets: Array(bucketCount).fill(0), total: 0 };
    r.buckets[ageBucket(i.dueDate)] += owed;
    r.total += owed;
    map.set(i.customerId, r);
  }
  const list = [...map.values()].sort((a, b) => b.total - a.total);
  const totals = Array.from({ length: bucketCount }, (_, k) => list.reduce((s, r) => s + r.buckets[k], 0));
  return { rows: list, totals, total: totals.reduce((s, v) => s + v, 0) };
}
