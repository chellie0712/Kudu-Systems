import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { can } from "@/lib/permissions";
import { dayKey, fmtDate, fmtDateTime, money } from "@/lib/format";
import { SOURCE_LABELS } from "@/lib/ledger/chart";
import { reverseJournal } from "@/app/actions/ledger";
import { AccountingTabs } from "@/components/AccountingTabs";
import { Flash, PageHeader } from "@/components/ui";

export const metadata = { title: "Journal" };

const SOURCE_LINK: Record<string, (id: string) => string> = {
  INVOICE: (id) => `/invoices/${id}`,
  EXPENSE: () => "/expenses",
  CLAIM_PAID: () => "/claims?view=all",
  BILL: (id) => `/accounting/bills/${id}`,
};

export default async function JournalPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; err?: string }> }) {
  const user = await requirePermission("ledger.view");
  const db = await tenantDb();
  const [{ id }, sp, settings] = await Promise.all([params, searchParams, getSettings()]);
  const e = await db.journalEntry.findUnique({
    where: { id },
    include: { lines: { orderBy: { sortOrder: "asc" }, include: { account: { select: { id: true, code: true, name: true } } } }, reverses: { select: { id: true, number: true } }, reversedBy: { select: { id: true, number: true } } },
  });
  if (!e) notFound();
  const m = (c: number) => money(c, settings.currencySymbol);
  const customerIds = [...new Set(e.lines.map((l) => l.customerId).filter((x): x is string => !!x))];
  const customers = new Map((await db.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  let sourceHref = "";
  if (e.sourceId && SOURCE_LINK[e.source]) sourceHref = SOURCE_LINK[e.source](e.sourceId);
  if (e.source === "PAYMENT" && e.sourceId) {
    const p = await db.payment.findUnique({ where: { id: e.sourceId }, select: { invoiceId: true } });
    if (p) sourceHref = `/invoices/${p.invoiceId}`;
  }
  if (e.source === "SUPPLIER_PAYMENT" && e.sourceId) {
    const p = await db.supplierPayment.findUnique({ where: { id: e.sourceId }, select: { supplierId: true } });
    if (p) sourceHref = `/accounting/suppliers/${p.supplierId}`;
  }
  if (sourceHref.startsWith("/accounting/bills/") && !(await db.supplierBill.findUnique({ where: { id: sourceHref.slice(18) }, select: { id: true } }))) sourceHref = "";
  const supplierIds = [...new Set(e.lines.map((l) => l.supplierId).filter((x): x is string => !!x))];
  const suppliers = new Map((await db.supplier.findMany({ where: { id: { in: supplierIds } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
  if (sourceHref.startsWith("/invoices/") && !(await db.invoice.findUnique({ where: { id: sourceHref.slice(10) }, select: { id: true } }))) sourceHref = "";
  const manual = ["MANUAL", "OPENING"].includes(e.source);
  const totalDr = e.lines.reduce((s, l) => s + l.debit, 0);
  const totalCr = e.lines.reduce((s, l) => s + l.credit, 0);

  return (
    <div className="max-w-5xl">
      <PageHeader title={`Journal ${e.number}`} subtitle={`${SOURCE_LABELS[e.source] ?? e.source} · ${fmtDate(e.date)}`} back={{ href: "/accounting/journals", label: "Journals" }} />
      <AccountingTabs active="/accounting/journals" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />
      <div className="card mb-4 p-5">
        <p className="font-medium text-charcoal-800">{e.memo}</p>
        <dl className="mt-2 grid gap-1 text-sm text-charcoal-600 sm:grid-cols-2">
          <div>Posted {fmtDateTime(e.createdAt)} by {e.createdBy || "—"}</div>
          {e.sourceRef && <div>Reference: {sourceHref ? <Link href={sourceHref} className="text-kudu-600 hover:underline">{e.sourceRef}</Link> : e.sourceRef}</div>}
          {e.reverses && <div>Reverses <Link href={`/accounting/journals/${e.reverses.id}`} className="text-kudu-600 hover:underline">{e.reverses.number}</Link></div>}
          {e.reversedBy && <div>Reversed by <Link href={`/accounting/journals/${e.reversedBy.id}`} className="text-kudu-600 hover:underline">{e.reversedBy.number}</Link></div>}
        </dl>
      </div>
      <div className="card overflow-x-auto p-5">
        <table className="table">
          <thead><tr><th>Account</th><th>Description</th><th className="text-right">Debit</th><th className="text-right">Credit</th></tr></thead>
          <tbody>
            {e.lines.map((l) => (
              <tr key={l.id}>
                <td className="whitespace-nowrap"><Link href={`/accounting/accounts/${l.account.id}`} className="hover:text-kudu-600 hover:underline">{l.account.code} {l.account.name}</Link></td>
                <td>
                  {l.description}
                  {l.customerId && <div className="text-xs text-charcoal-500">Customer: {customers.get(l.customerId) ?? "deleted"}</div>}
                  {l.supplierId && <div className="text-xs text-charcoal-500">Supplier: {suppliers.get(l.supplierId) ?? "deleted"}</div>}
                </td>
                <td className="text-right tabular-nums">{l.debit ? m(l.debit) : ""}</td>
                <td className="text-right tabular-nums">{l.credit ? m(l.credit) : ""}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="font-semibold"><td colSpan={2}>Total</td><td className="text-right tabular-nums">{m(totalDr)}</td><td className="text-right tabular-nums">{m(totalCr)}</td></tr></tfoot>
        </table>
      </div>
      {manual && !e.reversedBy && can(user, "ledger.post") && (
        <form action={reverseJournal} className="card mt-4 flex flex-wrap items-end gap-3 p-5">
          <input type="hidden" name="id" value={e.id} />
          <div className="mr-auto max-w-md text-sm text-charcoal-600">Posted journals can&apos;t be edited. To correct this one, reverse it (an equal and opposite journal) and post a new one.</div>
          <label className="block"><span className="label">Reversal date</span><input type="date" name="date" required defaultValue={dayKey(new Date())} className="input w-40" /></label>
          <button className="btn-dark">Reverse journal</button>
        </form>
      )}
      {!manual && e.source !== "REVERSAL" && (
        <p className="mt-4 text-sm text-charcoal-500">This journal was posted automatically from a document. To correct it, change or delete the document; the books post the difference.</p>
      )}
    </div>
  );
}
