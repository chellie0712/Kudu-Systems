import Link from "next/link";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { can } from "@/lib/permissions";
import { fmtDate, money } from "@/lib/format";
import { AccountingTabs } from "@/components/AccountingTabs";
import { Empty, Flash, PageHeader } from "@/components/ui";

export const metadata = { title: "Banking" };

export default async function BankingPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string }> }) {
  const user = await requirePermission("ledger.view");
  const db = await tenantDb();
  const sp = await searchParams;
  const settings = await getSettings();
  const m = (c: number) => money(c, settings.currencySymbol);
  const accounts = await db.ledgerAccount.findMany({ where: { isBank: true, active: true }, orderBy: { code: "asc" } });
  const ids = accounts.map((a) => a.id);
  const [sums, todo, lastLine, lastRecon] = await Promise.all([
    db.journalLine.groupBy({ by: ["accountId"], where: { accountId: { in: ids } }, _sum: { debit: true, credit: true } }),
    db.bankStatementLine.groupBy({ by: ["accountId"], where: { accountId: { in: ids }, status: "NEW" }, _count: true }),
    Promise.all(ids.map((id) => db.bankStatementLine.findFirst({ where: { accountId: id }, orderBy: { date: "desc" }, select: { date: true, balance: true } }))),
    Promise.all(ids.map((id) => db.bankReconciliation.findFirst({ where: { accountId: id }, orderBy: { statementDate: "desc" }, select: { id: true, statementDate: true } }))),
  ]);
  const manage = can(user, "banking.manage");

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Accounting"
        subtitle="Banking: import statements from internet banking, match them to the books, and reconcile."
        actions={manage ? <Link href="/accounting/banking/rules" className="btn-outline">Bank rules</Link> : null}
      />
      <AccountingTabs active="/accounting/banking" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />
      {accounts.length === 0 ? (
        <Empty>No bank accounts yet. Set up the books, then add your bank accounts in the chart of accounts (tick &ldquo;Bank or cash account&rdquo;).</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {accounts.map((a, i) => {
            const s = sums.find((x) => x.accountId === a.id)?._sum;
            const ledger = (s?.debit ?? 0) - (s?.credit ?? 0);
            const open = todo.find((t) => t.accountId === a.id)?._count ?? 0;
            return (
              <div key={a.id} className="card p-5">
                <div className="flex items-baseline justify-between gap-2">
                  <Link href={`/accounting/banking/${a.id}`} className="text-lg font-semibold text-charcoal-800 hover:text-kudu-600">{a.code} {a.name}</Link>
                  {open > 0 && <span className="rounded-full bg-kudu-600 px-2 text-xs font-semibold text-white">{open} to do</span>}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  <dt className="text-charcoal-500">Balance in the books</dt><dd className="text-right font-semibold tabular-nums">{m(ledger)}</dd>
                  <dt className="text-charcoal-500">Statement up to</dt><dd className="text-right">{lastLine[i] ? `${fmtDate(lastLine[i]!.date)}${lastLine[i]!.balance !== null ? ` · ${m(lastLine[i]!.balance!)}` : ""}` : "nothing imported"}</dd>
                  <dt className="text-charcoal-500">Last reconciled</dt><dd className="text-right">{lastRecon[i] ? <Link href={`/accounting/banking/reconciliations/${lastRecon[i]!.id}`} className="text-kudu-600 hover:underline">{fmtDate(lastRecon[i]!.statementDate)}</Link> : "never"}</dd>
                </dl>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Link href={`/accounting/banking/${a.id}`} className="btn-dark">Statement lines</Link>
                  {manage && <Link href={`/accounting/banking/${a.id}/import`} className="btn-outline">Import statement</Link>}
                  {manage && <Link href={`/accounting/banking/${a.id}/reconcile`} className="btn-outline">Reconcile</Link>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="mt-6 text-sm text-charcoal-500">
        Live bank feeds need a contract with a bank-feed provider and are not connected yet. Download your statement from internet banking as OFX (also called &ldquo;Money&rdquo; or &ldquo;Quicken&rdquo;), CSV or QIF and import it here.
      </p>
    </div>
  );
}
