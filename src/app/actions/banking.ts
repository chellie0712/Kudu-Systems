"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { parseJson, str } from "@/lib/form";
import { dayKey, fromLocalInput, toCents } from "@/lib/format";
import { getSettings } from "@/lib/settings";
import { lineHashes, type StatementLine } from "@/lib/bank/parse";
import { autoProcess, candidatesFor, matchLine, postStatementLine, reconciliation } from "@/lib/bank/match";
import { postJournal, syncLedger } from "@/lib/ledger/sync";
import { refreshBillPaid } from "@/lib/ledger/suppliers";
import { refreshInvoicePaid } from "@/lib/invoicePayments";
import { emit } from "@/lib/workflows/events";
import { autoSend } from "@/lib/accounting/sync";

const enc = encodeURIComponent;
const go = (path: string, key: "msg" | "err", text: string): never => {
  const [p, hash] = path.split("#");
  redirect(`${p}${p.includes("?") ? "&" : "?"}${key}=${enc(text)}${hash ? `#${hash}` : ""}`);
};
const backTo = (fd: FormData, fallback: string) => {
  const b = str(fd, "back");
  return b.startsWith("/") && !b.startsWith("//") ? b : fallback;
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_LINES = 5000;
const who = (u: { name?: string | null; email?: string | null }) => u.name || u.email || "";
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function bankAccount(id: string, back: string) {
  const db = await tenantDb();
  const a = await db.ledgerAccount.findFirst({ where: { id, isBank: true } });
  if (!a) go(back, "err", "Pick a bank or cash account.");
  return a!;
}

async function assertOpenDay(day: string, back: string) {
  const s = await getSettings();
  if (!s.ledgerStartDate) go("/accounting/setup", "err", "Set up the books first.");
  if (s.ledgerLockedUntil && day <= dayKey(s.ledgerLockedUntil)) go(back, "err", `This line is dated in the locked period (up to ${dayKey(s.ledgerLockedUntil)}). Unlock it in Setup first.`);
  return s;
}

/** A statement line that is still to be dealt with. */
async function openLine(id: string, back: string) {
  const db = await tenantDb();
  const line = await db.bankStatementLine.findUnique({ where: { id } });
  if (!line) go(back, "err", "Statement line not found.");
  if (line!.status !== "NEW") go(back, "err", "That line has already been dealt with.");
  return line!;
}

// ---------- Import ----------

export async function importStatement(fd: FormData) {
  const user = await requirePermission("banking.manage");
  const db = await tenantDb();
  const accountId = str(fd, "accountId");
  const back = backTo(fd, `/accounting/banking/${accountId}/import`);
  await bankAccount(accountId, back);
  if (!(await getSettings()).ledgerStartDate) go("/accounting/setup", "err", "Set up the books first.");
  const raw = parseJson<StatementLine[]>(fd, "lines", []);
  if (!Array.isArray(raw) || !raw.length) go(back, "err", "No transactions to import.");
  if (raw.length > MAX_LINES) go(back, "err", `At most ${MAX_LINES} lines per file. Download a shorter period.`);
  const lines: StatementLine[] = [];
  for (const l of raw) {
    if (!DAY.test(String(l.date)) || !Number.isInteger(l.amount) || l.amount === 0) continue;
    lines.push({
      date: l.date,
      amount: l.amount,
      description: String(l.description ?? "").slice(0, 300) || "(no description)",
      reference: String(l.reference ?? "").slice(0, 80),
      balance: Number.isInteger(l.balance) ? l.balance : null,
      fitId: l.fitId ? String(l.fitId).slice(0, 120) : undefined,
    });
  }
  const hashes = lineHashes(lines);
  const existing = new Set((await db.bankStatementLine.findMany({ where: { accountId, hash: { in: hashes } }, select: { hash: true } })).map((r) => r.hash));
  const fresh = lines.map((l, i) => ({ l, hash: hashes[i] })).filter((x) => !existing.has(x.hash));
  const imp = await db.bankImport.create({
    data: { accountId, fileName: str(fd, "fileName").slice(0, 200), format: str(fd, "format").slice(0, 10), added: fresh.length, skipped: lines.length - fresh.length, createdBy: who(user) },
  });
  await db.bankStatementLine.createMany({
    data: fresh.map(({ l, hash }) => ({ accountId, importId: imp.id, date: fromLocalInput(l.date)!, description: l.description, reference: l.reference, amount: l.amount, balance: l.balance, hash })),
    skipDuplicates: true,
  });
  const ids = (await db.bankStatementLine.findMany({ where: { importId: imp.id }, select: { id: true } })).map((r) => r.id);
  let auto = { matched: 0, ruled: 0 };
  try {
    await syncLedger(db, who(user));
    auto = await autoProcess(db, accountId, ids, who(user));
  } catch (e) {
    go(`/accounting/banking/${accountId}`, "err", `Imported ${fresh.length} lines, but automatic matching stopped: ${errText(e)}`);
  }
  revalidatePath("/accounting");
  go(
    `/accounting/banking/${accountId}`,
    "msg",
    `${fresh.length} lines imported${lines.length - fresh.length ? `, ${lines.length - fresh.length} already there` : ""}. ${auto.matched} matched automatically, ${auto.ruled} posted by bank rules.`,
  );
}

/** Take an import back out, as long as none of its lines has been matched or posted. */
export async function undoImport(fd: FormData) {
  await requirePermission("banking.manage");
  const db = await tenantDb();
  const imp = await db.bankImport.findUnique({ where: { id: str(fd, "id") } });
  if (!imp) go("/accounting/banking", "err", "Import not found.");
  const back = `/accounting/banking/${imp!.accountId}/import`;
  const used = await db.bankStatementLine.count({ where: { importId: imp!.id, status: "MATCHED" } });
  if (used) go(back, "err", `${used} lines of this import are already matched. Undo those matches first.`);
  await db.$transaction([db.bankStatementLine.deleteMany({ where: { importId: imp!.id } }), db.bankImport.delete({ where: { id: imp!.id } })]);
  go(back, "msg", `Import of ${imp!.fileName || "the file"} undone.`);
}

// ---------- Dealing with a line ----------

/** Match to a ledger line that is already there (a payment, an expense, a transfer...). */
export async function matchToLedger(fd: FormData) {
  const user = await requirePermission("banking.manage");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/banking");
  const line = await openLine(str(fd, "lineId"), back);
  const journalLineId = str(fd, "journalLineId");
  const ok = (await candidatesFor(db, line, 120)).some((c) => c.lineId === journalLineId);
  if (!ok) go(back, "err", "That ledger line is not on this account with the same amount, or is already matched.");
  await matchLine(db, line.id, journalLineId, who(user));
  go(back, "msg", "Matched.");
}

/** Post the line to an account (bank charges, interest, a transfer between accounts, drawings...). */
export async function postLineToAccount(fd: FormData) {
  const user = await requirePermission("banking.manage");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/banking");
  const line = await openLine(str(fd, "lineId"), back);
  const settings = await assertOpenDay(dayKey(line.date), back);
  const accountId = str(fd, "accountId");
  if (accountId === line.accountId) go(back, "err", "Pick the other account, not this bank account.");
  if (!(await db.ledgerAccount.findFirst({ where: { id: accountId, active: true } }))) go(back, "err", "Pick an account.");
  const withVat = fd.get("withVat") === "on";
  try {
    await db.$transaction((tx) => postStatementLine(tx, line, accountId, { withVat, vatRate: settings.vatRate, description: str(fd, "description"), by: who(user) }));
  } catch (e) {
    go(back, "err", errText(e));
  }
  const ruleText = str(fd, "ruleText").slice(0, 80);
  if (fd.get("makeRule") === "on" && ruleText) {
    await db.bankRule.create({ data: { name: ruleText, contains: ruleText, direction: line.amount > 0 ? "IN" : "OUT", accountId, withVat } });
  }
  revalidatePath("/accounting");
  go(back, "msg", fd.get("makeRule") === "on" && ruleText ? `Posted. Lines containing “${ruleText}” will go there automatically from now on.` : "Posted.");
}

/** Money in from a customer: record the payment on their invoice and match it. */
export async function receiveFromLine(fd: FormData) {
  const user = await requirePermission("banking.manage");
  await requirePermission("payments.record");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/banking");
  const line = await openLine(str(fd, "lineId"), back);
  await assertOpenDay(dayKey(line.date), back);
  if (line.amount <= 0) go(back, "err", "Only money coming in can be a customer payment.");
  const inv = await db.invoice.findUnique({ where: { id: str(fd, "invoiceId") } });
  if (!inv || inv.status === "DRAFT" || inv.status === "CANCELLED") go(back, "err", "Pick a sent invoice.");
  if (line.amount > inv!.total - inv!.amountPaid) go(back, "err", `Only ${((inv!.total - inv!.amountPaid) / 100).toFixed(2)} is owed on ${inv!.number}.`);
  const was = inv!.status;
  const p = await db.payment.create({ data: { invoiceId: inv!.id, amount: line.amount, date: line.date, method: "EFT", reference: (line.reference || line.description).slice(0, 80), bankAccountId: line.accountId } });
  await refreshInvoicePaid(db, inv!.id);
  await emit(db, "payment.received", inv!.id);
  const now = await db.invoice.findUnique({ where: { id: inv!.id }, select: { status: true } });
  if (now && now.status !== was) await emit(db, "invoice.status", inv!.id, { status: now.status });
  await autoSend(db, inv!.id).catch(() => undefined);
  await matchPosted(db, line.id, "PAYMENT", p.id, line.accountId, who(user), back);
  revalidatePath(`/invoices/${inv!.id}`);
  go(back, "msg", `Payment recorded on ${inv!.number} and matched.`);
}

/** Money out to a supplier: record the supplier payment (against a bill or on account) and match it. */
export async function payFromLine(fd: FormData) {
  const user = await requirePermission("banking.manage");
  await requirePermission("bills.edit");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/banking");
  const line = await openLine(str(fd, "lineId"), back);
  await assertOpenDay(dayKey(line.date), back);
  if (line.amount >= 0) go(back, "err", "Only money going out can be a supplier payment.");
  const [supplierId, billId] = str(fd, "target").split(":");
  const supplier = await db.supplier.findUnique({ where: { id: supplierId } });
  if (!supplier) go(back, "err", "Pick the supplier.");
  if (billId) {
    const bill = await db.supplierBill.findUnique({ where: { id: billId } });
    if (!bill || bill.supplierId !== supplierId) go(back, "err", "That bill isn't this supplier's.");
    if (-line.amount > bill!.total - bill!.amountPaid) go(back, "err", `Only ${((bill!.total - bill!.amountPaid) / 100).toFixed(2)} is owed on ${bill!.number}. Pick "on account".`);
  }
  const p = await db.supplierPayment.create({
    data: { supplierId, billId: billId || null, date: line.date, amount: -line.amount, paidFromId: line.accountId, method: "EFT", reference: (line.reference || line.description).slice(0, 80), createdBy: who(user) },
  });
  await refreshBillPaid(db, billId || null);
  await matchPosted(db, line.id, "SUPPLIER_PAYMENT", p.id, line.accountId, who(user), back);
  go(back, "msg", `Payment to ${supplier!.name} recorded and matched.`);
}

/** Post the new document to the books, then match the statement line to its bank line. */
async function matchPosted(db: Awaited<ReturnType<typeof tenantDb>>, statementLineId: string, source: string, sourceId: string, accountId: string, by: string, back: string) {
  try {
    await syncLedger(db, by);
  } catch (e) {
    go(back, "err", `Saved, but posting to the books failed: ${errText(e)}`);
  }
  const jl = await db.journalLine.findFirst({ where: { accountId, statementLine: null, entry: { source, sourceId } }, orderBy: { entry: { number: "desc" } } });
  if (jl) await matchLine(db, statementLineId, jl.id, by);
  revalidatePath("/accounting");
}

export async function ignoreLine(fd: FormData) {
  const user = await requirePermission("banking.manage");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/banking");
  const line = await openLine(str(fd, "lineId"), back);
  await db.bankStatementLine.update({ where: { id: line.id }, data: { status: "IGNORED", matchedBy: who(user), matchedAt: new Date() } });
  go(back, "msg", "Line ignored. It no longer counts in the reconciliation.");
}

/** Undo a match or an ignore. A journal made from the line itself is reversed. */
export async function unmatchLine(fd: FormData) {
  const user = await requirePermission("banking.manage");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/banking");
  const line = await db.bankStatementLine.findUnique({ where: { id: str(fd, "lineId") }, include: { matchedLine: { include: { entry: { include: { lines: true, reversedBy: true } } } } } });
  if (!line || line.status === "NEW") go(back, "err", "That line is not matched.");
  const entry = line!.matchedLine?.entry;
  try {
    await db.$transaction(async (tx) => {
      await tx.bankStatementLine.update({ where: { id: line!.id }, data: { status: "NEW", matchedLineId: null, matchedBy: "", matchedAt: null } });
      if (entry && entry.source === "BANK" && entry.sourceId === line!.id && !entry.reversedBy) {
        const s = await tx.settings.findUnique({ where: { id: 1 }, select: { ledgerLockedUntil: true } });
        const today = dayKey(new Date());
        const day = s?.ledgerLockedUntil && dayKey(entry.date) <= dayKey(s.ledgerLockedUntil) ? today : dayKey(entry.date);
        await postJournal(tx, {
          day,
          memo: `Reversal of ${entry.number}: ${entry.memo}`,
          source: "REVERSAL",
          reversesId: entry.id,
          sourceRef: entry.number,
          createdBy: who(user),
          lines: entry.lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit, description: l.description, customerId: l.customerId, supplierId: l.supplierId })),
        });
      }
    });
  } catch (e) {
    go(back, "err", errText(e));
  }
  revalidatePath("/accounting");
  go(back, "msg", entry?.source === "BANK" ? `Match undone and ${entry.number} reversed.` : "Match undone. The payment or document itself is unchanged.");
}

// ---------- Rules ----------

export async function saveBankRule(fd: FormData) {
  await requirePermission("banking.manage");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/banking/rules");
  const contains = str(fd, "contains").slice(0, 80);
  const accountId = str(fd, "accountId");
  const direction = ["IN", "OUT", "ANY"].includes(str(fd, "direction")) ? str(fd, "direction") : "ANY";
  if (contains.length < 2) go(back, "err", "Type at least two letters the statement line must contain.");
  if (!(await db.ledgerAccount.findFirst({ where: { id: accountId, active: true, isBank: false } }))) go(back, "err", "Pick the account.");
  await db.bankRule.create({ data: { name: str(fd, "name").slice(0, 80) || contains, contains, direction, accountId, withVat: fd.get("withVat") === "on" } });
  go(back, "msg", "Rule added.");
}

export async function deleteBankRule(fd: FormData) {
  await requirePermission("banking.manage");
  const db = await tenantDb();
  await db.bankRule.deleteMany({ where: { id: str(fd, "id") } });
  go("/accounting/banking/rules", "msg", "Rule deleted.");
}

// ---------- Reconciliation ----------

export async function saveReconciliation(fd: FormData) {
  const user = await requirePermission("banking.manage");
  const db = await tenantDb();
  const accountId = str(fd, "accountId");
  const day = str(fd, "date");
  const back = `/accounting/banking/${accountId}/reconcile?date=${day}&balance=${enc(str(fd, "balance"))}`;
  await bankAccount(accountId, back);
  if (!DAY.test(day)) go(back, "err", "Pick the statement date.");
  const balance = toCents(str(fd, "balance"));
  const r = await reconciliation(db, accountId, day, balance);
  if (r.difference !== 0) go(back, "err", `It doesn't reconcile yet: the difference is ${((r.difference ?? 0) / 100).toFixed(2)}. Match or post the open lines first.`);
  const saved = await db.bankReconciliation.create({
    data: { accountId, statementDate: fromLocalInput(day)!, statementBalance: balance, ledgerBalance: r.ledgerBalance, difference: 0, items: r.items, notes: str(fd, "notes").slice(0, 1000), createdBy: who(user) },
  });
  go(`/accounting/banking/reconciliations/${saved.id}`, "msg", "Reconciliation saved.");
}
