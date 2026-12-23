"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { LedgerType } from "@prisma/client";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { num, parseJson, str } from "@/lib/form";
import { dayKey, fromLocalInput, toCents } from "@/lib/format";
import { getSettings } from "@/lib/settings";
import { DEFAULT_CHART } from "@/lib/ledger/chart";
import { AUTO_SOURCES, postJournal, syncLedger, type DraftLine } from "@/lib/ledger/sync";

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
const TYPES: LedgerType[] = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"];
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Days on or before the lock date are closed. */
async function assertOpen(day: string, back: string) {
  const s = await getSettings();
  if (s.ledgerLockedUntil && day <= dayKey(s.ledgerLockedUntil)) go(back, "err", `The books are locked up to ${dayKey(s.ledgerLockedUntil)}. Pick a later date, or unlock the period in Setup.`);
}

// ---------- Setup ----------

/** Start the books (or change the start date / year end) and add the starter chart of accounts. */
export async function setupLedger(fd: FormData) {
  const user = await requirePermission("ledger.manage");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/setup");
  const start = str(fd, "startDate");
  const yearEnd = Math.round(num(fd, "yearEndMonth", 2));
  if (!DAY.test(start)) go(back, "err", "Pick the date the books start.");
  if (yearEnd < 1 || yearEnd > 12) go(back, "err", "Pick the month your financial year ends.");
  await getSettings();
  const existing = new Set((await db.ledgerAccount.findMany({ select: { code: true, system: true } })).flatMap((a) => [a.code, a.system ?? ""]));
  const missing = DEFAULT_CHART.filter((r) => !existing.has(r.code) && !(r.system && existing.has(r.system)));
  await db.ledgerAccount.createMany({
    data: missing.map((r) => ({ code: r.code, name: r.name, type: r.type, system: r.system ?? null, isBank: r.isBank ?? false, category: r.category ?? "", description: r.description ?? "" })),
    skipDuplicates: true,
  });
  await db.settings.update({ where: { id: 1 }, data: { ledgerStartDate: fromLocalInput(start), ledgerYearEndMonth: yearEnd } });
  let result;
  try {
    result = await syncLedger(db, user.name || user.email);
  } catch (e) {
    go(back, "err", `Saved, but posting failed: ${errText(e)}`);
  }
  revalidatePath("/accounting");
  go(back, "msg", `Books set up from ${start}.${result?.posted ? ` ${result.posted} journals posted from existing invoices, payments and expenses.` : ""}`);
}

/** Lock (or unlock) the books up to a date, e.g. after a VAT return is filed or the year is closed. */
export async function setLedgerLock(fd: FormData) {
  await requirePermission("ledger.manage");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/setup");
  const until = str(fd, "lockedUntil");
  if (until && !DAY.test(until)) go(back, "err", "Pick a valid date.");
  if (until && until >= dayKey(new Date())) go(back, "err", "The lock date must be in the past.");
  await db.settings.update({ where: { id: 1 }, data: { ledgerLockedUntil: until ? fromLocalInput(until) : null } });
  revalidatePath("/accounting");
  go(back, "msg", until ? `Books locked up to and including ${until}.` : "Lock removed.");
}

/** Post whatever changed in invoices, payments and expenses since the last run. */
export async function syncLedgerNow(fd: FormData) {
  const user = await requirePermission("ledger.view");
  const back = backTo(fd, "/accounting");
  let result;
  try {
    result = await syncLedger(await tenantDb(), user.name || user.email);
  } catch (e) {
    go(back, "err", errText(e));
  }
  revalidatePath("/accounting");
  go(back, "msg", result!.ready ? (result!.posted ? `${result!.posted} journals posted.` : "Everything is already posted.") : result!.message ?? "Not set up.");
}

// ---------- Chart of accounts ----------

export async function saveLedgerAccount(fd: FormData) {
  await requirePermission("ledger.manage");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/accounts");
  const id = str(fd, "id");
  const code = str(fd, "code").slice(0, 12);
  const name = str(fd, "name").slice(0, 120);
  const type = str(fd, "type") as LedgerType;
  if (!/^[A-Za-z0-9./-]{1,12}$/.test(code)) go(back, "err", "The code may only use letters, numbers, dots, slashes and dashes.");
  if (!name) go(back, "err", "The account needs a name.");
  if (!TYPES.includes(type)) go(back, "err", "Pick the account type.");
  const data = {
    code,
    name,
    type,
    isBank: type === "ASSET" && fd.get("isBank") === "on",
    category: str(fd, "category").split("\n").map((c) => c.trim()).filter(Boolean).join("\n").slice(0, 1000),
    description: str(fd, "description").slice(0, 500),
    active: fd.get("active") === "on",
  };
  const clash = await db.ledgerAccount.findUnique({ where: { code } });
  if (clash && clash.id !== id) go(back, "err", `Code ${code} is already used by ${clash.name}.`);
  if (id) {
    const current = await db.ledgerAccount.findUnique({ where: { id }, include: { _count: { select: { lines: true } } } });
    if (!current) go(back, "err", "Account not found.");
    if (current!.type !== type && (current!.system || current!._count.lines)) go(back, "err", "The type of an account that has postings, or that automatic postings use, can't be changed.");
    if (current!.system && !data.active) go(back, "err", "This account is used by automatic postings, so it can't be switched off.");
    if (current!.system === "BANK" || current!.system === "CASH") data.isBank = true;
    await db.ledgerAccount.update({ where: { id }, data });
  } else {
    await db.ledgerAccount.create({ data });
  }
  revalidatePath("/accounting");
  go(back.replace(/[?&]edit=[^&#]*/, ""), "msg", `Account ${code} ${name} saved.`);
}

export async function deleteLedgerAccount(fd: FormData) {
  await requirePermission("ledger.manage");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/accounts");
  const a = await db.ledgerAccount.findUnique({ where: { id: str(fd, "id") }, include: { _count: { select: { lines: true } } } });
  if (!a) go(back, "err", "Account not found.");
  if (a!.system) go(back, "err", "Automatic postings use this account, so it can't be deleted.");
  if (a!._count.lines) go(back, "err", "This account has postings, so it can't be deleted. Switch it off instead.");
  await db.ledgerAccount.delete({ where: { id: a!.id } });
  go(back, "msg", `Account ${a!.code} deleted.`);
}

// ---------- Journals ----------

type FormLine = { accountId?: string; debit?: string; credit?: string; description?: string };

/** A manual or opening-balance journal. Posted at once and never editable afterwards. */
export async function postManualJournal(fd: FormData) {
  const user = await requirePermission("ledger.post");
  const db = await tenantDb();
  const back = backTo(fd, "/accounting/journals/new");
  const settings = await getSettings();
  if (!settings.ledgerStartDate) go("/accounting/setup", "err", "Set up the books first.");
  const day = str(fd, "date");
  const memo = str(fd, "memo");
  const opening = str(fd, "kind") === "OPENING";
  if (!DAY.test(day)) go(back, "err", "Pick the journal date.");
  if (!memo) go(back, "err", "Say what the journal is for.");
  await assertOpen(day, back);
  const raw = parseJson<FormLine[]>(fd, "lines", []);
  const accounts = new Map((await db.ledgerAccount.findMany({ where: { active: true }, select: { id: true } })).map((a) => [a.id, true]));
  const lines: DraftLine[] = [];
  for (const l of Array.isArray(raw) ? raw.slice(0, 200) : []) {
    const debit = Math.max(0, toCents(l.debit ?? ""));
    const credit = Math.max(0, toCents(l.credit ?? ""));
    if (!debit && !credit) continue;
    if (!l.accountId || !accounts.has(l.accountId)) go(back, "err", "Every line with an amount needs an active account.");
    if (debit && credit) go(back, "err", "A line has either a debit or a credit, not both.");
    lines.push({ accountId: l.accountId!, debit, credit, description: String(l.description ?? "").slice(0, 300) });
  }
  if (lines.length < 2) go(back, "err", "A journal needs at least two lines.");
  const dr = lines.reduce((s, l) => s + l.debit, 0);
  const cr = lines.reduce((s, l) => s + l.credit, 0);
  if (dr !== cr) go(back, "err", `Debits and credits must be equal (difference ${((dr - cr) / 100).toFixed(2)}).`);
  let entryId = "";
  try {
    const e = await db.$transaction((tx) => postJournal(tx, { day, memo, source: opening ? "OPENING" : "MANUAL", createdBy: user.name || user.email, lines }));
    entryId = e.id;
  } catch (e) {
    go(back, "err", errText(e));
  }
  revalidatePath("/accounting");
  go(`/accounting/journals/${entryId}`, "msg", "Journal posted.");
}

/** Reverse a manual journal with an equal and opposite entry. Automatic ones follow their documents. */
export async function reverseJournal(fd: FormData) {
  const user = await requirePermission("ledger.post");
  const db = await tenantDb();
  const id = str(fd, "id");
  const back = `/accounting/journals/${id}`;
  const day = str(fd, "date");
  if (!DAY.test(day)) go(back, "err", "Pick the date of the reversal.");
  await assertOpen(day, back);
  const e = await db.journalEntry.findUnique({ where: { id }, include: { lines: { orderBy: { sortOrder: "asc" } }, reversedBy: true } });
  if (!e) go("/accounting/journals", "err", "Journal not found.");
  if (AUTO_SOURCES.includes(e!.source)) go(back, "err", "This journal comes from a document. Change or delete the invoice, payment or expense instead, and the books follow.");
  if (e!.source === "BANK") go(back, "err", "This journal was made from a bank statement line. Open Banking and undo the match on that line instead.");
  if (e!.reversedBy) go(back, "err", `Already reversed by ${e!.reversedBy.number}.`);
  if (e!.source === "REVERSAL") go(back, "err", "A reversal can't be reversed. Post a new journal instead.");
  let newId = "";
  try {
    const r = await db.$transaction((tx) =>
      postJournal(tx, {
        day,
        memo: `Reversal of ${e!.number}: ${e!.memo}`,
        source: "REVERSAL",
        reversesId: e!.id,
        sourceRef: e!.number,
        createdBy: user.name || user.email,
        lines: e!.lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit, description: l.description, customerId: l.customerId, supplierId: l.supplierId })),
      }),
    );
    newId = r.id;
  } catch (err) {
    go(back, "err", errText(err));
  }
  revalidatePath("/accounting");
  go(`/accounting/journals/${newId}`, "msg", `${e!.number} reversed.`);
}
