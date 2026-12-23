import { notFound } from "next/navigation";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { fmtDate, fmtDateTime, fromLocalInput, money } from "@/lib/format";
import type { ReconItem } from "@/lib/bank/match";
import { PrintButton } from "@/components/ConfirmButton";
import { Flash, PageHeader } from "@/components/ui";

export const metadata = { title: "Bank reconciliation report" };

export default async function ReconReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string }> }) {
  await requirePermission("ledger.view");
  const db = await tenantDb();
  const [{ id }, sp, settings] = await Promise.all([params, searchParams, getSettings()]);
  const r = await db.bankReconciliation.findUnique({ where: { id }, include: { account: true } });
  if (!r) notFound();
  const m = (c: number) => money(c, settings.currencySymbol);
  const items = (Array.isArray(r.items) ? r.items : []) as ReconItem[];
  const ledger = items.filter((i) => i.kind === "LEDGER");
  const statement = items.filter((i) => i.kind === "STATEMENT");
  const sum = (l: ReconItem[]) => l.reduce((s, i) => s + i.amount, 0);
  const Section = ({ title, list, sign }: { title: string; list: ReconItem[]; sign: 1 | -1 }) =>
    list.length ? (
      <>
        <tr><td colSpan={3} className="pt-4 font-semibold">{title}</td></tr>
        {list.map((i, n) => <tr key={n}><td className="whitespace-nowrap pl-4">{fmtDate(fromLocalInput(i.date))}</td><td>{i.text}</td><td className="text-right tabular-nums">{m(sign * i.amount)}</td></tr>)}
      </>
    ) : null;

  return (
    <div className="max-w-4xl">
      <PageHeader title="Bank reconciliation" back={{ href: `/accounting/banking/${r.accountId}/reconcile`, label: "Reconcile" }} actions={<PrintButton />} />
      <Flash message={sp.msg} />
      <div className="card p-6">
        <h2 className="text-xl font-bold text-charcoal-800">{settings.companyName}</h2>
        <p className="text-sm text-charcoal-600">Bank reconciliation · {r.account.code} {r.account.name} · at {fmtDate(r.statementDate)}</p>
        <table className="table mt-4">
          <tbody>
            <tr className="font-semibold"><td colSpan={2}>Balance in the books</td><td className="text-right tabular-nums">{m(r.ledgerBalance)}</td></tr>
            <Section title="Take out: in the books, not yet on the statement" list={ledger} sign={-1} />
            {ledger.length > 0 && <tr><td colSpan={2} className="pl-4 text-charcoal-500">Total</td><td className="text-right tabular-nums">{m(-sum(ledger))}</td></tr>}
            <Section title="Add: on the statement, not yet in the books" list={statement} sign={1} />
            {statement.length > 0 && <tr><td colSpan={2} className="pl-4 text-charcoal-500">Total</td><td className="text-right tabular-nums">{m(sum(statement))}</td></tr>}
            <tr className="font-semibold"><td colSpan={2} className="pt-4">Balance per bank statement</td><td className="pt-4 text-right tabular-nums">{m(r.statementBalance)}</td></tr>
            <tr><td colSpan={2}>Difference</td><td className="text-right tabular-nums">{m(r.difference)}</td></tr>
          </tbody>
        </table>
        {r.notes && <p className="mt-4 text-sm">Notes: {r.notes}</p>}
        <p className="mt-6 text-xs text-charcoal-500">Prepared by {r.createdBy} on {fmtDateTime(r.createdAt)}.</p>
      </div>
    </div>
  );
}
