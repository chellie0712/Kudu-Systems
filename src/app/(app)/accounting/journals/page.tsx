import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { can } from "@/lib/permissions";
import { fmtDate, money } from "@/lib/format";
import { periodFrom } from "@/lib/reports";
import { SOURCE_LABELS } from "@/lib/ledger/chart";
import { AccountingTabs } from "@/components/AccountingTabs";
import { PeriodPicker } from "@/components/PeriodPicker";
import { Empty, Flash, PageHeader } from "@/components/ui";

export const metadata = { title: "Journals" };

const PAGE = 100;

export default async function JournalsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; preset?: string; source?: string; q?: string; page?: string; msg?: string; err?: string }> }) {
  const user = await requirePermission("ledger.view");
  const db = await tenantDb();
  const sp = await searchParams;
  const settings = await getSettings();
  const p = periodFrom({ ...sp, preset: sp.preset ?? (sp.from ? undefined : "month") });
  const page = Math.max(1, Number(sp.page) || 1);
  const where: Prisma.JournalEntryWhereInput = {
    date: { gte: p.from, lt: p.to },
    ...(sp.source && sp.source in SOURCE_LABELS ? { source: sp.source } : {}),
    ...(sp.q ? { OR: [{ memo: { contains: sp.q, mode: "insensitive" } }, { number: { contains: sp.q, mode: "insensitive" } }, { sourceRef: { contains: sp.q, mode: "insensitive" } }] } : {}),
  };
  const [count, entries] = await Promise.all([
    db.journalEntry.count({ where }),
    db.journalEntry.findMany({
      where,
      orderBy: [{ date: "desc" }, { number: "desc" }],
      skip: (page - 1) * PAGE,
      take: PAGE,
      include: { lines: { select: { debit: true } }, reversedBy: { select: { number: true } } },
    }),
  ]);
  const m = (c: number) => money(c, settings.currencySymbol);
  const qs = (extra: Record<string, string>) => new URLSearchParams({ from: p.fromInput, to: p.toInput, ...(sp.source ? { source: sp.source } : {}), ...(sp.q ? { q: sp.q } : {}), ...extra }).toString();

  return (
    <div className="max-w-6xl">
      <PageHeader title="Accounting" subtitle="Every posted journal. Posted journals can't be changed; manual ones can be reversed." actions={can(user, "ledger.post") ? <Link href="/accounting/journals/new" className="btn-primary">+ Journal</Link> : null} />
      <AccountingTabs active="/accounting/journals" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />
      <PeriodPicker path="/accounting/journals" p={p} />
      <form className="mb-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="from" value={p.fromInput} />
        <input type="hidden" name="to" value={p.toInput} />
        <label className="block"><span className="label">Type</span>
          <select name="source" defaultValue={sp.source ?? ""} className="input w-48 py-1.5">
            <option value="">All</option>
            {Object.entries(SOURCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label className="block"><span className="label">Search</span><input name="q" defaultValue={sp.q} className="input w-56 py-1.5" placeholder="Number, invoice, words" /></label>
        <button className="btn-dark py-1.5">Filter</button>
      </form>
      <div className="card overflow-x-auto p-5">
        {entries.length === 0 ? (
          <Empty>No journals in this period.</Empty>
        ) : (
          <table className="table">
            <thead><tr><th>Date</th><th>Number</th><th>Type</th><th>Description</th><th className="text-right">Amount</th></tr></thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap">{fmtDate(e.date)}</td>
                  <td className="whitespace-nowrap"><Link href={`/accounting/journals/${e.id}`} className="text-kudu-600 hover:underline">{e.number}</Link></td>
                  <td className="whitespace-nowrap text-sm">{SOURCE_LABELS[e.source] ?? e.source}</td>
                  <td>
                    {e.memo}
                    {e.reversedBy && <span className="ml-2 text-xs text-charcoal-500">(reversed by {e.reversedBy.number})</span>}
                  </td>
                  <td className="text-right tabular-nums">{m(e.lines.reduce((s, l) => s + l.debit, 0))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {count > PAGE && (
          <div className="mt-4 flex items-center justify-between text-sm">
            <span className="text-charcoal-500">{(page - 1) * PAGE + 1}–{Math.min(count, page * PAGE)} of {count}</span>
            <span className="flex gap-2">
              {page > 1 && <Link className="btn-outline" href={`/accounting/journals?${qs({ page: String(page - 1) })}`}>Newer</Link>}
              {page * PAGE < count && <Link className="btn-outline" href={`/accounting/journals?${qs({ page: String(page + 1) })}`}>Older</Link>}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
