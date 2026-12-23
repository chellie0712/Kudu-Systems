import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { dayKey, fmtDate, fromLocalInput, money, toCents } from "@/lib/format";
import { reconciliation } from "@/lib/bank/match";
import { saveReconciliation } from "@/app/actions/banking";
import { AccountingTabs } from "@/components/AccountingTabs";
import { Field, Flash, PageHeader, SectionTitle } from "@/components/ui";

export const metadata = { title: "Bank reconciliation" };

export default async function ReconcilePage({ params, searchParams }: { params: Promise<{ accountId: string }>; searchParams: Promise<{ date?: string; balance?: string; msg?: string; err?: string }> }) {
  await requirePermission("banking.manage");
  const db = await tenantDb();
  const [{ accountId }, sp, settings] = await Promise.all([params, searchParams, getSettings()]);
  const account = await db.ledgerAccount.findFirst({ where: { id: accountId, isBank: true } });
  if (!account) notFound();
  const m = (c: number) => money(c, settings.currencySymbol);
  const last = await db.bankStatementLine.findFirst({ where: { accountId }, orderBy: { date: "desc" }, select: { date: true } });
  const day = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : last ? dayKey(last.date) : dayKey(new Date());
  const typed = sp.balance ? toCents(sp.balance) : null;
  const r = await reconciliation(db, accountId, day, typed);
  const past = await db.bankReconciliation.findMany({ where: { accountId }, orderBy: { statementDate: "desc" }, take: 24 });
  const ledgerItems = r.items.filter((i) => i.kind === "LEDGER");
  const statementItems = r.items.filter((i) => i.kind === "STATEMENT");

  return (
    <div className="max-w-5xl">
      <PageHeader title={`Reconcile · ${account.name}`} back={{ href: `/accounting/banking/${accountId}`, label: account.name }} />
      <AccountingTabs active="/accounting/banking" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />

      <form className="card mb-6 flex flex-wrap items-end gap-3 p-5">
        <Field label="Statement date"><input type="date" name="date" defaultValue={day} className="input" /></Field>
        <Field label="Closing balance on the bank statement"><input name="balance" inputMode="decimal" defaultValue={sp.balance ?? (r.statementBalance !== null ? (r.statementBalance / 100).toFixed(2) : "")} className="input" placeholder="0.00" /></Field>
        <button className="btn-dark">Work it out</button>
      </form>

      <div className="card mb-6 p-5">
        <SectionTitle>Reconciliation at {fmtDate(fromLocalInput(day))}</SectionTitle>
        <table className="table max-w-xl">
          <tbody>
            <tr><td>Balance in the books</td><td className="text-right tabular-nums">{m(r.ledgerBalance)}</td></tr>
            <tr><td>Take out: in the books, not yet on the statement ({ledgerItems.length})</td><td className="text-right tabular-nums">{m(-r.notOnStatement)}</td></tr>
            <tr><td>Add: on the statement, not yet in the books ({statementItems.length})</td><td className="text-right tabular-nums">{m(r.notInLedger)}</td></tr>
            <tr className="font-semibold"><td>Statement balance should be</td><td className="text-right tabular-nums">{m(r.expected)}</td></tr>
            <tr><td>Statement balance{typed === null && r.statementBalance !== null ? " (from the imported file)" : ""}</td><td className="text-right tabular-nums">{r.statementBalance === null ? "enter it above" : m(r.statementBalance)}</td></tr>
            {r.difference !== null && (
              <tr className={`font-semibold ${r.difference === 0 ? "text-emerald-700" : "text-kudu-600"}`}><td>Difference</td><td className="text-right tabular-nums" data-testid="recon-difference">{m(r.difference)}</td></tr>
            )}
          </tbody>
        </table>
        {r.startDate && <p className="mt-2 text-xs text-charcoal-500">Book entries before the first imported statement line ({fmtDate(r.startDate)}) count as already cleared.</p>}
        {r.difference === 0 ? (
          <form action={saveReconciliation} className="mt-4 flex flex-wrap items-end gap-3">
            <input type="hidden" name="accountId" value={accountId} />
            <input type="hidden" name="date" value={day} />
            <input type="hidden" name="balance" value={((r.statementBalance ?? 0) / 100).toFixed(2)} />
            <Field label="Notes"><input name="notes" className="input w-80" /></Field>
            <button className="btn-primary">Save reconciliation</button>
          </form>
        ) : r.difference !== null ? (
          <p className="mt-4 text-sm text-charcoal-600">
            To clear the difference, match or post the open statement lines on the <Link href={`/accounting/banking/${accountId}`} className="text-kudu-600 hover:underline">statement lines page</Link>, and check that the statement balance and date are right.
          </p>
        ) : null}
      </div>

      {r.items.length > 0 && (
        <div className="card mb-6 overflow-x-auto p-5">
          <SectionTitle>Open items</SectionTitle>
          <table className="table text-sm">
            <thead><tr><th>Date</th><th>Where</th><th>Description</th><th className="text-right">Amount</th></tr></thead>
            <tbody>
              {r.items.map((i, n) => (
                <tr key={n}><td className="whitespace-nowrap">{fmtDate(fromLocalInput(i.date))}</td><td>{i.kind === "LEDGER" ? "Books only" : "Statement only"}</td><td>{i.text}</td><td className="text-right tabular-nums">{m(i.amount)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {past.length > 0 && (
        <div className="card p-5">
          <SectionTitle>Saved reconciliations</SectionTitle>
          <ul className="space-y-1 text-sm">
            {past.map((p) => (
              <li key={p.id}><Link href={`/accounting/banking/reconciliations/${p.id}`} className="text-kudu-600 hover:underline">{fmtDate(p.statementDate)}</Link> · statement {m(p.statementBalance)} · by {p.createdBy}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
