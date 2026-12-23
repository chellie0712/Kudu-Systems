import type { BankStatementLine, Prisma, PrismaClient } from "@prisma/client";
import { addDays, dayKey, fromLocalInput } from "@/lib/format";
import { postJournal, systemAccounts } from "@/lib/ledger/sync";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

const WINDOW_DAYS = 14; // how far apart a statement line and a ledger line may be dated to be offered as a match
const AUTO_DAYS = 5; // ... and to be matched automatically when there is only one

export type Candidate = { lineId: string; entryId: string; number: string; date: Date; memo: string; amount: number };

/** Unmatched ledger lines on the same bank account with the same amount, nearest date first. */
export async function candidatesFor(db: Db, line: Pick<BankStatementLine, "accountId" | "amount" | "date">, days = WINDOW_DAYS): Promise<Candidate[]> {
  const rows = await db.journalLine.findMany({
    where: {
      accountId: line.accountId,
      statementLine: null,
      ...(line.amount >= 0 ? { debit: line.amount, credit: 0 } : { credit: -line.amount, debit: 0 }),
      entry: { date: { gte: addDays(line.date, -days), lte: addDays(line.date, days) }, reversedBy: null, source: { not: "REVERSAL" } },
    },
    include: { entry: { select: { id: true, number: true, date: true, memo: true } } },
    take: 20,
  });
  return rows
    .map((r) => ({ lineId: r.id, entryId: r.entry.id, number: r.entry.number, date: r.entry.date, memo: r.description || r.entry.memo, amount: r.debit - r.credit }))
    .sort((a, b) => Math.abs(a.date.getTime() - line.date.getTime()) - Math.abs(b.date.getTime() - line.date.getTime()));
}

export async function matchLine(db: Db, statementLineId: string, journalLineId: string, by: string) {
  await db.bankStatementLine.update({ where: { id: statementLineId }, data: { status: "MATCHED", matchedLineId: journalLineId, matchedBy: by, matchedAt: new Date() } });
}

/** VAT inside a VAT-inclusive amount. */
export const vatInside = (gross: number, rate: number) => Math.round((gross * rate) / (100 + rate));

/**
 * Post a statement line straight to an account (bank charges, interest, a transfer, owner's
 * drawings...) and match it to the bank side of that journal.
 */
export async function postStatementLine(tx: Tx, line: BankStatementLine, accountId: string, opts: { withVat: boolean; vatRate: number; description?: string; by: string }) {
  const sys = await systemAccounts(tx);
  const abs = Math.abs(line.amount);
  const vat = opts.withVat ? vatInside(abs, opts.vatRate) : 0;
  const text = (opts.description || line.description).slice(0, 300);
  const moneyIn = line.amount > 0;
  const vatAccount = moneyIn ? sys.VAT_OUTPUT : sys.VAT_INPUT;
  if (vat && !vatAccount) throw new Error("The chart of accounts has no VAT account.");
  const lines = [
    { accountId: line.accountId, debit: moneyIn ? abs : 0, credit: moneyIn ? 0 : abs, description: text },
    { accountId, debit: moneyIn ? 0 : abs - vat, credit: moneyIn ? abs - vat : 0, description: text },
    ...(vat ? [{ accountId: vatAccount!, debit: moneyIn ? 0 : vat, credit: moneyIn ? vat : 0, description: `VAT: ${text}` }] : []),
  ];
  const entry = await postJournal(tx, { day: dayKey(line.date), memo: `Bank: ${text}`, source: "BANK", sourceId: line.id, sourceRef: line.reference, createdBy: opts.by, lines });
  const bankLine = await tx.journalLine.findFirst({ where: { entryId: entry.id, accountId: line.accountId }, orderBy: { sortOrder: "asc" } });
  await matchLine(tx, line.id, bankLine!.id, opts.by);
  return entry;
}

type Rule = { id: string; contains: string; direction: string; accountId: string; withVat: boolean };

export function ruleFor(rules: Rule[], line: Pick<BankStatementLine, "description" | "reference" | "amount">): Rule | undefined {
  const text = `${line.description} ${line.reference}`.toLowerCase();
  return rules.find((r) => r.contains && text.includes(r.contains.toLowerCase()) && (r.direction === "ANY" || (r.direction === "IN") === line.amount > 0));
}

/**
 * After an import: match lines that have exactly one obvious ledger partner, then apply bank
 * rules to the rest. Lines in a locked period are left for the user.
 */
export async function autoProcess(db: PrismaClient, accountId: string, ids: string[], by: string) {
  const settings = await db.settings.findUnique({ where: { id: 1 }, select: { vatRate: true, ledgerLockedUntil: true } });
  const locked = settings?.ledgerLockedUntil ? dayKey(settings.ledgerLockedUntil) : "";
  const rules = await db.bankRule.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  let matched = 0;
  let ruled = 0;
  const taken = new Set<string>();
  const lines = await db.bankStatementLine.findMany({ where: { id: { in: ids }, accountId, status: "NEW" }, orderBy: { date: "asc" } });
  for (const line of lines) {
    const near = (await candidatesFor(db, line, AUTO_DAYS)).filter((c) => !taken.has(c.lineId));
    if (near.length === 1) {
      await matchLine(db, line.id, near[0].lineId, `${by} (automatic)`);
      taken.add(near[0].lineId);
      matched++;
      continue;
    }
    const rule = ruleFor(rules, line);
    if (rule && !(locked && dayKey(line.date) <= locked)) {
      await db.$transaction((tx) => postStatementLine(tx, line, rule.accountId, { withVat: rule.withVat, vatRate: settings?.vatRate ?? 15, by: `${by} (rule)` }));
      ruled++;
    }
  }
  return { matched, ruled };
}

// ---------- Reconciliation ----------

export type ReconItem = { kind: "LEDGER" | "STATEMENT"; date: string; text: string; amount: number };

/**
 * Bank reconciliation at the end of `day`:
 *   statement balance = ledger balance − ledger items not yet on the statement + statement items not yet in the ledger.
 * Ledger lines dated before the first imported statement line count as cleared (the starting point).
 */
export async function reconciliation(db: Db, accountId: string, day: string, statementBalance: number | null) {
  const end = addDays(fromLocalInput(day)!, 1);
  const [sum, first, ledgerOpen, statementOpen, lastWithBalance] = await Promise.all([
    db.journalLine.aggregate({ where: { accountId, entry: { date: { lt: end } } }, _sum: { debit: true, credit: true } }),
    db.bankStatementLine.findFirst({ where: { accountId }, orderBy: { date: "asc" }, select: { date: true } }),
    db.journalLine.findMany({
      where: { accountId, statementLine: null, entry: { date: { lt: end } } },
      include: { entry: { select: { number: true, date: true, memo: true } } },
      orderBy: { entry: { date: "asc" } },
    }),
    db.bankStatementLine.findMany({ where: { accountId, status: "NEW", date: { lt: end } }, orderBy: { date: "asc" } }),
    db.bankStatementLine.findFirst({ where: { accountId, date: { lt: end }, balance: { not: null } }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], select: { balance: true, date: true } }),
  ]);
  const ledgerBalance = (sum._sum.debit ?? 0) - (sum._sum.credit ?? 0);
  const start = first?.date;
  const items: ReconItem[] = [
    ...ledgerOpen
      .filter((l) => start && l.entry.date >= start)
      .map((l) => ({ kind: "LEDGER" as const, date: dayKey(l.entry.date), text: `${l.entry.number} ${l.description || l.entry.memo}`, amount: l.debit - l.credit })),
    ...statementOpen.map((s) => ({ kind: "STATEMENT" as const, date: dayKey(s.date), text: s.description, amount: s.amount })),
  ];
  const notOnStatement = items.filter((i) => i.kind === "LEDGER").reduce((s, i) => s + i.amount, 0);
  const notInLedger = items.filter((i) => i.kind === "STATEMENT").reduce((s, i) => s + i.amount, 0);
  const expected = ledgerBalance - notOnStatement + notInLedger;
  const balance = statementBalance ?? lastWithBalance?.balance ?? null;
  return { ledgerBalance, notOnStatement, notInLedger, expected, statementBalance: balance, difference: balance === null ? null : balance - expected, items, startDate: start ?? null };
}
