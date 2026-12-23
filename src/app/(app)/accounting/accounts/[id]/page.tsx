import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { addDays, dayKey, fmtDate, fromLocalInput, money } from "@/lib/format";
import { DEBIT_NORMAL, TYPE_LABELS } from "@/lib/ledger/chart";
import { financialYear } from "@/lib/ledger/reports";
import { AccountingTabs } from "@/components/AccountingTabs";
import { Empty, PageHeader } from "@/components/ui";

export const metadata = { title: "Account transactions" };

const MAX_LINES = 3000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export default async function AccountPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  await requirePermission("ledger.view");
  const db = await tenantDb();
  const [{ id }, sp, settings] = await Promise.all([params, searchParams, getSettings()]);
  const account = await db.ledgerAccount.findUnique({ where: { id } });
  if (!account) notFound();
  const m = (c: number) => money(c, settings.currencySymbol);

  const today = dayKey(new Date());
  const toDay = sp.to && DAY.test(sp.to) ? sp.to : today;
  const fromDay = sp.from && DAY.test(sp.from) && sp.from <= toDay ? sp.from : financialYear(toDay, settings.ledgerYearEndMonth).from;
  const from = fromLocalInput(fromDay)!;
  const to = addDays(fromLocalInput(toDay)!, 1);
  const sign = DEBIT_NORMAL[account.type] ? 1 : -1;

  const [before, lines] = await Promise.all([
    db.journalLine.aggregate({ where: { accountId: id, entry: { date: { lt: from } } }, _sum: { debit: true, credit: true } }),
    db.journalLine.findMany({
      where: { accountId: id, entry: { date: { gte: from, lt: to } } },
      include: { entry: { select: { id: true, number: true, date: true, memo: true, source: true } } },
      orderBy: [{ entry: { date: "asc" } }, { entry: { number: "asc" } }, { sortOrder: "asc" }],
      take: MAX_LINES,
    }),
  ]);
  const opening = sign * ((before._sum.debit ?? 0) - (before._sum.credit ?? 0));
  let running = opening;
  const rows = lines.map((l) => {
    running += sign * (l.debit - l.credit);
    return { ...l, running };
  });
  const totalDr = lines.reduce((s, l) => s + l.debit, 0);
  const totalCr = lines.reduce((s, l) => s + l.credit, 0);

  return (
    <div className="max-w-6xl">
      <PageHeader
        title={`${account.code} ${account.name}`}
        subtitle={`${TYPE_LABELS[account.type]}${account.description ? ` · ${account.description}` : ""}`}
        back={{ href: "/accounting/accounts", label: "Chart of accounts" }}
      />
      <AccountingTabs active="/accounting/accounts" />
      <form className="no-print mb-4 flex flex-wrap items-end gap-2">
        <label className="block"><span className="label">From</span><input type="date" name="from" defaultValue={fromDay} className="input w-40 py-1.5" /></label>
        <label className="block"><span className="label">To</span><input type="date" name="to" defaultValue={toDay} className="input w-40 py-1.5" /></label>
        <button className="btn-dark py-1.5">Show</button>
      </form>

      <div className="card overflow-x-auto p-5">
        {lines.length === 0 && opening === 0 ? (
          <Empty>No transactions in this period.</Empty>
        ) : (
          <table className="table">
            <thead><tr><th>Date</th><th>Journal</th><th>Description</th><th className="text-right">Debit</th><th className="text-right">Credit</th><th className="text-right">Balance</th></tr></thead>
            <tbody>
              <tr className="text-charcoal-500">
                <td className="whitespace-nowrap">{fmtDate(from)}</td>
                <td />
                <td>Opening balance</td>
                <td /><td />
                <td className="text-right tabular-nums">{m(opening)}</td>
              </tr>
              {rows.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap">{fmtDate(l.entry.date)}</td>
                  <td className="whitespace-nowrap"><Link href={`/accounting/journals/${l.entry.id}`} className="text-kudu-600 hover:underline">{l.entry.number}</Link></td>
                  <td>{l.description || l.entry.memo}</td>
                  <td className="text-right tabular-nums">{l.debit ? m(l.debit) : ""}</td>
                  <td className="text-right tabular-nums">{l.credit ? m(l.credit) : ""}</td>
                  <td className="text-right tabular-nums">{m(l.running)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={3}>Closing balance {fmtDate(fromLocalInput(toDay))}</td>
                <td className="text-right tabular-nums">{m(totalDr)}</td>
                <td className="text-right tabular-nums">{m(totalCr)}</td>
                <td className="text-right tabular-nums">{m(running)}</td>
              </tr>
            </tfoot>
          </table>
        )}
        {lines.length === MAX_LINES && <p className="mt-3 text-sm text-kudu-600">Only the first {MAX_LINES} lines are shown. Pick a shorter period.</p>}
      </div>
    </div>
  );
}
