import type { Prisma, PrismaClient } from "@prisma/client";
import { dayKey, fromLocalInput } from "@/lib/format";
import { lineTotal } from "@/lib/totals";
import type { SystemKey } from "./chart";

// Automatic postings. Invoices, payments and expenses are the source documents; the ledger
// follows them. Posted entries are never changed (the database refuses), so this works by
// comparing what each document should have posted with what it has posted so far, and
// posting only the difference:
//   - a new document gets its full entry, on its own date;
//   - a changed document gets an adjustment (and a reversal on its old date if the date moved);
//   - a deleted or cancelled document gets a reversal.
// Anything that would land on or before the lock date goes on the first open day instead.

type Tx = Prisma.TransactionClient;
export type DraftLine = { accountId: string; debit: number; credit: number; description?: string; customerId?: string | null };

type Desired = { source: string; sourceId: string; ref: string; memo: string; day: string; lines: DraftLine[] };

const AUTO_SOURCES = ["INVOICE", "PAYMENT", "EXPENSE", "CLAIM_PAID"];
const POSTED_STATUSES = ["SENT", "PARTIALLY_PAID", "PAID"] as const;

/** Local midnight of a YYYY-MM-DD day, the date every journal is stored at. */
export const dayStart = (day: string) => fromLocalInput(day)!;

/** Reserve the next journal number, e.g. JNL-0042. Call inside the posting transaction. */
export async function nextJournalNumber(tx: Tx): Promise<string> {
  const s = await tx.settings.update({ where: { id: 1 }, data: { nextJournalNo: { increment: 1 } } });
  return `JNL-${String(s.nextJournalNo - 1).padStart(4, "0")}`;
}

/** Post one balanced journal. Throws if it doesn't balance or has no lines. */
export async function postJournal(
  tx: Tx,
  e: { day: string; memo: string; source: string; sourceId?: string | null; sourceRef?: string; reversesId?: string | null; createdBy: string; lines: DraftLine[] },
) {
  const lines = e.lines.filter((l) => l.debit !== 0 || l.credit !== 0);
  const dr = lines.reduce((s, l) => s + l.debit, 0);
  const cr = lines.reduce((s, l) => s + l.credit, 0);
  if (!lines.length) throw new Error("A journal needs at least one line with an amount.");
  if (dr !== cr) throw new Error(`Debits (${dr}) and credits (${cr}) are not equal.`);
  if (lines.some((l) => l.debit < 0 || l.credit < 0 || !Number.isInteger(l.debit) || !Number.isInteger(l.credit))) throw new Error("Amounts must be positive.");
  return tx.journalEntry.create({
    data: {
      number: await nextJournalNumber(tx),
      date: dayStart(e.day),
      memo: e.memo.slice(0, 300),
      source: e.source,
      sourceId: e.sourceId ?? null,
      sourceRef: (e.sourceRef ?? "").slice(0, 80),
      reversesId: e.reversesId ?? null,
      createdBy: e.createdBy,
      lines: {
        create: lines.map((l, i) => ({ accountId: l.accountId, debit: l.debit, credit: l.credit, description: (l.description ?? "").slice(0, 300), customerId: l.customerId ?? null, sortOrder: i })),
      },
    },
  });
}

/** The account ids the automatic postings use, or the keys that are missing. */
export async function systemAccounts(db: PrismaClient | Tx) {
  const rows = await db.ledgerAccount.findMany({ where: { system: { not: null } }, select: { id: true, system: true } });
  return Object.fromEntries(rows.map((r) => [r.system, r.id])) as Partial<Record<SystemKey, string>>;
}

/** Signed amount as a debit or credit line. */
const signed = (accountId: string, amount: number, description: string, customerId?: string | null): DraftLine =>
  amount >= 0 ? { accountId, debit: amount, credit: 0, description, customerId } : { accountId, debit: 0, credit: -amount, description, customerId };

async function desiredPostings(tx: Tx, start: Date): Promise<Desired[]> {
  const sys = await systemAccounts(tx);
  const need = (k: SystemKey) => {
    const id = sys[k];
    if (!id) throw new Error(`The chart of accounts has no ${k} account. Open Accounting → Setup and add the starter accounts.`);
    return id;
  };
  const accounts = await tx.ledgerAccount.findMany({ where: { type: "EXPENSE", active: true }, select: { id: true, category: true } });
  const byCategory = new Map<string, string>();
  for (const a of accounts) for (const c of a.category.split("\n")) if (c.trim()) byCategory.set(c.trim().toLowerCase(), a.id);
  const expenseAccount = (category: string) => byCategory.get(category.trim().toLowerCase()) ?? need("GENERAL_EXPENSE");

  const out: Desired[] = [];

  const invoices = await tx.invoice.findMany({
    where: { issueDate: { gte: start }, status: { in: [...POSTED_STATUSES] } },
    select: {
      id: true, number: true, issueDate: true, customerId: true, subtotal: true, discount: true, vatAmount: true, total: true,
      customer: { select: { name: true } },
      items: { select: { quantity: true, unitPrice: true, stockItem: { select: { kind: true } } } },
    },
  });
  for (const inv of invoices) {
    let products = 0;
    for (const it of inv.items) if (it.stockItem?.kind === "PRODUCT") products += lineTotal(it);
    const services = inv.subtotal - products; // stored subtotal wins over re-adding lines
    const net = inv.total - inv.vatAmount;
    const discount = inv.subtotal - net; // the discount actually given (never more than the subtotal)
    const label = `Invoice ${inv.number} – ${inv.customer.name}`;
    out.push({
      source: "INVOICE", sourceId: inv.id, ref: inv.number, memo: label, day: dayKey(inv.issueDate),
      lines: [
        signed(need("AR"), inv.total, label, inv.customerId),
        signed(need("SALES_SERVICES"), -services, label),
        signed(need("SALES_PRODUCTS"), -products, label),
        signed(need("DISCOUNT"), discount, label),
        signed(need("VAT_OUTPUT"), -inv.vatAmount, label),
      ],
    });
  }

  const payments = await tx.payment.findMany({
    where: { date: { gte: start } },
    select: { id: true, amount: true, date: true, method: true, reference: true, invoice: { select: { number: true, customerId: true, customer: { select: { name: true } } } } },
  });
  for (const p of payments) {
    const cash = /cash/i.test(p.method);
    const label = `Payment on ${p.invoice.number} – ${p.invoice.customer.name}${p.reference ? ` (${p.reference})` : ""}`;
    out.push({
      source: "PAYMENT", sourceId: p.id, ref: p.invoice.number, memo: label, day: dayKey(p.date),
      lines: [signed(need(cash ? "CASH" : "BANK"), p.amount, `${p.method} ${label}`), signed(need("AR"), -p.amount, label, p.invoice.customerId)],
    });
  }

  const expenses = await tx.expense.findMany({
    where: { status: "APPROVED", OR: [{ date: { gte: start } }, { reimbursedAt: { gte: start } }] },
    select: { id: true, date: true, category: true, description: true, supplier: true, amount: true, vatAmount: true, totalPaid: true, accountId: true, paidFromId: true, claimantId: true, claimantName: true, reimbursedAt: true },
  });
  for (const e of expenses) {
    const account = e.accountId ?? expenseAccount(e.category);
    const what = [e.category, e.description, e.supplier].filter(Boolean).join(" – ");
    if (e.claimantId) {
      const vat = Math.max(0, e.totalPaid - e.amount);
      const label = `Claim by ${e.claimantName}: ${what}`;
      if (e.date >= start) {
        out.push({
          source: "EXPENSE", sourceId: e.id, ref: "Claim", memo: label, day: dayKey(e.date),
          lines: [signed(account, e.amount, label), signed(need("VAT_INPUT"), vat, label), signed(need("CLAIMS"), -(e.amount + vat), label)],
        });
      }
      if (e.reimbursedAt && e.reimbursedAt >= start) {
        const paid = `Paid back to ${e.claimantName}: ${what}`;
        out.push({
          source: "CLAIM_PAID", sourceId: e.id, ref: "Claim", memo: paid, day: dayKey(e.reimbursedAt),
          lines: [signed(need("CLAIMS"), e.amount + vat, paid), signed(need("BANK"), -(e.amount + vat), paid)],
        });
      }
    } else if (e.date >= start) {
      const label = `Expense: ${what}`;
      out.push({
        source: "EXPENSE", sourceId: e.id, ref: e.supplier.slice(0, 80), memo: label, day: dayKey(e.date),
        lines: [signed(account, e.amount, label), signed(need("VAT_INPUT"), e.vatAmount, label), signed(e.paidFromId ?? need("BANK"), -(e.amount + e.vatAmount), label)],
      });
    }
  }
  return out;
}

type NetMap = Map<string, { accountId: string; customerId: string | null; net: number; description: string }>;
const lineKey = (accountId: string, customerId: string | null | undefined) => `${accountId}|${customerId ?? ""}`;

function addTo(map: NetMap, l: { accountId: string; customerId?: string | null; debit: number; credit: number; description?: string }, sign = 1) {
  const k = lineKey(l.accountId, l.customerId);
  const cur = map.get(k) ?? { accountId: l.accountId, customerId: l.customerId ?? null, net: 0, description: l.description ?? "" };
  cur.net += sign * (l.debit - l.credit);
  if (l.description) cur.description = l.description;
  map.set(k, cur);
}

export type SyncResult = { ready: boolean; posted: number; message?: string };

/**
 * Bring the ledger up to date with the documents. Safe to call often (every ledger page load):
 * when nothing changed it posts nothing. One run at a time per company (advisory lock).
 */
export async function syncLedger(db: PrismaClient, by = "Automatic"): Promise<SyncResult> {
  const settings = await db.settings.findUnique({ where: { id: 1 }, select: { ledgerStartDate: true, ledgerLockedUntil: true } });
  if (!settings?.ledgerStartDate) return { ready: false, posted: 0, message: "The books are not set up yet." };
  const start = settings.ledgerStartDate;
  const lockedDay = settings.ledgerLockedUntil ? dayKey(settings.ledgerLockedUntil) : "";
  const firstOpen = lockedDay ? dayKey(new Date(dayStart(lockedDay).getTime() + 36 * 3600000)) : "";
  const effective = (day: string) => (lockedDay && day <= lockedDay ? firstOpen : day);

  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(4242077)`;
      const desired = await desiredPostings(tx, start);
      const posted = await tx.journalEntry.findMany({
        where: { source: { in: AUTO_SOURCES } },
        select: { source: true, sourceId: true, sourceRef: true, memo: true, date: true, lines: { select: { accountId: true, customerId: true, debit: true, credit: true, description: true } } },
      });

      // source|id -> day -> net per account/customer
      type Slot = { ref: string; memo: string; byDay: Map<string, NetMap> };
      const slots = new Map<string, Slot>();
      const slot = (source: string, id: string, ref: string, memo: string) => {
        const k = `${source}|${id}`;
        let s = slots.get(k);
        if (!s) slots.set(k, (s = { ref, memo, byDay: new Map() }));
        return s;
      };
      const dayMap = (s: Slot, day: string) => {
        let m = s.byDay.get(day);
        if (!m) s.byDay.set(day, (m = new Map()));
        return m;
      };
      // Start from "what should be" minus "what is": the remainder is what to post.
      for (const d of desired) {
        const s = slot(d.source, d.sourceId, d.ref, d.memo);
        s.ref = d.ref;
        s.memo = d.memo;
        for (const l of d.lines) addTo(dayMap(s, d.day), l);
      }
      for (const e of posted) {
        if (!e.sourceId) continue;
        const s = slot(e.source, e.sourceId, e.sourceRef, e.memo);
        for (const l of e.lines) addTo(dayMap(s, dayKey(e.date)), l, -1);
      }

      const desiredKeys = new Set(desired.map((d) => `${d.source}|${d.sourceId}`));
      const postedKeys = new Set(posted.map((e) => `${e.source}|${e.sourceId}`));
      let count = 0;
      for (const [key, s] of slots) {
        const [source, sourceId] = key.split("|");
        const isDesired = desiredKeys.has(key);
        // Differences per effective day (locked days move to the first open day).
        const perDay = new Map<string, NetMap>();
        for (const [day, m] of s.byDay) {
          const eff = effective(day);
          let target = perDay.get(eff);
          if (!target) perDay.set(eff, (target = new Map()));
          for (const v of m.values()) if (v.net !== 0) addTo(target, { accountId: v.accountId, customerId: v.customerId, debit: Math.max(0, v.net), credit: Math.max(0, -v.net), description: v.description });
        }
        for (const [day, m] of [...perDay.entries()].sort()) {
          const lines = [...m.values()].filter((v) => v.net !== 0).map((v) => signed(v.accountId, v.net, v.description, v.customerId));
          if (!lines.length) continue;
          const memo = !isDesired ? `Reversal: ${s.memo} (deleted or cancelled)` : postedKeys.has(key) ? `Adjustment: ${s.memo} (changed)` : s.memo;
          await postJournal(tx, { day, memo, source, sourceId, sourceRef: s.ref, createdBy: by, lines });
          count++;
        }
      }
      return { ready: true, posted: count };
    },
    { timeout: 120_000, maxWait: 20_000 },
  );
}
