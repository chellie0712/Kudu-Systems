import type { LedgerType, PrismaClient } from "@prisma/client";
import { DEBIT_NORMAL } from "./chart";

export type AccountBalance = { id: string; code: string; name: string; type: LedgerType; system: string | null; isBank: boolean; active: boolean; debit: number; credit: number; balance: number };

/**
 * Every account with its total debits and credits for journals dated in [from, to).
 * `balance` is in the account's normal direction (positive = a normal debit balance for
 * assets and expenses, a normal credit balance for the rest).
 */
export async function accountBalances(db: PrismaClient, range: { from?: Date; to?: Date } = {}): Promise<AccountBalance[]> {
  const [accounts, sums] = await Promise.all([
    db.ledgerAccount.findMany({ orderBy: { code: "asc" } }),
    db.journalLine.groupBy({
      by: ["accountId"],
      where: { entry: { date: { ...(range.from ? { gte: range.from } : {}), ...(range.to ? { lt: range.to } : {}) } } },
      _sum: { debit: true, credit: true },
    }),
  ]);
  const byId = new Map(sums.map((s) => [s.accountId, s._sum]));
  return accounts.map((a) => {
    const s = byId.get(a.id);
    const debit = s?.debit ?? 0;
    const credit = s?.credit ?? 0;
    return { id: a.id, code: a.code, name: a.name, type: a.type, system: a.system, isBank: a.isBank, active: a.active, debit, credit, balance: DEBIT_NORMAL[a.type] ? debit - credit : credit - debit };
  });
}

/** Trial balance at a date: each account's net balance in the debit or credit column. */
export async function trialBalance(db: PrismaClient, to: Date) {
  const rows = (await accountBalances(db, { to })).filter((r) => r.debit !== r.credit);
  const lines = rows.map((r) => {
    const net = r.debit - r.credit;
    return { ...r, dr: net > 0 ? net : 0, cr: net < 0 ? -net : 0 };
  });
  return { lines, totalDr: lines.reduce((s, l) => s + l.dr, 0), totalCr: lines.reduce((s, l) => s + l.cr, 0) };
}

/** The financial year containing `day` (YYYY-MM-DD), for a year ending on the last day of `yearEndMonth`. */
export function financialYear(day: string, yearEndMonth: number) {
  const [y, m] = day.split("-").map(Number);
  const endYear = m > yearEndMonth ? y + 1 : y;
  const startMonth = (yearEndMonth % 12) + 1;
  const startYear = startMonth === 1 ? endYear : endYear - 1;
  const pad = (n: number) => String(n).padStart(2, "0");
  const nextStart = `${startMonth === 1 ? endYear + 1 : endYear}-${pad(startMonth)}-01`; // day after the year end
  return { from: `${startYear}-${pad(startMonth)}-01`, toExclusive: nextStart, label: `FY ${startYear === endYear ? endYear : `${startYear}/${String(endYear).slice(2)}`}` };
}
