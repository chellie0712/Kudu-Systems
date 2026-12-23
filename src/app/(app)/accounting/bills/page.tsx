import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { can } from "@/lib/permissions";
import { fmtDate, money } from "@/lib/format";
import { AGE_BUCKETS } from "@/lib/reports";
import { agedCreditors, openBills } from "@/lib/ledger/suppliers";
import { AccountingTabs } from "@/components/AccountingTabs";
import { Empty, Flash, PageHeader, SectionTitle } from "@/components/ui";

export const metadata = { title: "Supplier bills" };

export default async function BillsPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string; msg?: string; err?: string }> }) {
  const user = await requirePermission("bills.view");
  const db = await tenantDb();
  const sp = await searchParams;
  const settings = await getSettings();
  const m = (c: number) => money(c, settings.currencySymbol);
  const view = sp.view === "all" ? "all" : "unpaid";
  const open = await openBills(db);
  const aged = agedCreditors(open);
  const where: Prisma.SupplierBillWhereInput = {
    ...(view === "unpaid" ? { id: { in: open.map((b) => b.id) } } : {}),
    ...(sp.q ? { OR: [{ number: { contains: sp.q, mode: "insensitive" } }, { reference: { contains: sp.q, mode: "insensitive" } }, { supplier: { name: { contains: sp.q, mode: "insensitive" } } }] } : {}),
  };
  const bills = await db.supplierBill.findMany({ where, orderBy: [{ date: "desc" }], take: 300, include: { supplier: { select: { name: true } } } });
  const now = new Date();

  return (
    <div className="max-w-6xl">
      <PageHeader
        title="Accounting"
        subtitle="Supplier bills and credit notes, and what is owed (creditors)."
        actions={can(user, "bills.edit") ? <><Link href="/accounting/bills/new" className="btn-primary">+ Bill</Link><Link href="/accounting/bills/new?credit=1" className="btn-outline">+ Credit note</Link></> : null}
      />
      <AccountingTabs active="/accounting/bills" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />

      <div className="card mb-6 overflow-x-auto p-5">
        <SectionTitle>Aged creditors</SectionTitle>
        {aged.rows.length === 0 ? (
          <Empty>Nothing owed to suppliers.</Empty>
        ) : (
          <table className="table">
            <thead><tr><th>Supplier</th>{AGE_BUCKETS.map((b) => <th key={b} className="text-right">{b === "1–30 days" ? "1–30 days overdue" : b}</th>)}<th className="text-right">Total</th></tr></thead>
            <tbody>
              {aged.rows.map((r) => (
                <tr key={r.supplierId}>
                  <td><Link href={`/accounting/suppliers/${r.supplierId}`} className="hover:text-kudu-600 hover:underline">{r.name}</Link></td>
                  {r.buckets.map((v, i) => <td key={i} className={`text-right tabular-nums ${i >= 2 && v ? "text-kudu-600" : ""}`}>{v ? m(v) : ""}</td>)}
                  <td className="text-right font-semibold tabular-nums">{m(r.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="font-semibold"><td>Total</td>{aged.totals.map((v, i) => <td key={i} className="text-right tabular-nums">{v ? m(v) : ""}</td>)}<td className="text-right tabular-nums">{m(aged.total)}</td></tr></tfoot>
          </table>
        )}
        <p className="mt-2 text-xs text-charcoal-500">By bill due date. Payments made on account and credit notes are not spread over bills here; the supplier&apos;s balance includes them.</p>
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-2">
        {(["unpaid", "all"] as const).map((v) => (
          <Link key={v} href={`/accounting/bills?view=${v}`} className={`rounded-full px-3 py-1 text-sm font-medium ${view === v ? "bg-charcoal-800 text-white" : "bg-white text-charcoal-600 ring-1 ring-charcoal-200"}`}>{v === "unpaid" ? "Unpaid" : "All"}</Link>
        ))}
        <form className="ml-auto flex gap-2">
          <input type="hidden" name="view" value={view} />
          <input name="q" defaultValue={sp.q} className="input w-56 py-1.5" placeholder="Number, supplier, reference" />
          <button className="btn-dark py-1.5">Search</button>
        </form>
      </div>
      <div className="card overflow-x-auto p-5">
        {bills.length === 0 ? (
          <Empty>{view === "unpaid" ? "No unpaid bills." : "No bills yet."}</Empty>
        ) : (
          <table className="table">
            <thead><tr><th>Date</th><th>Supplier</th><th>Number</th><th>Due</th><th className="text-right">Total</th><th className="text-right">Owed</th></tr></thead>
            <tbody>
              {bills.map((b) => {
                const owed = b.isCredit ? 0 : b.total - b.amountPaid;
                return (
                  <tr key={b.id}>
                    <td className="whitespace-nowrap">{fmtDate(b.date)}</td>
                    <td>{b.supplier.name}</td>
                    <td><Link href={`/accounting/bills/${b.id}`} className="text-kudu-600 hover:underline">{b.number}</Link>{b.isCredit && <span className="ml-2 text-xs text-charcoal-500">credit note</span>}</td>
                    <td className={`whitespace-nowrap ${owed > 0 && b.dueDate < now ? "text-kudu-600" : ""}`}>{b.isCredit ? "" : fmtDate(b.dueDate)}</td>
                    <td className="text-right tabular-nums">{b.isCredit ? `−${m(b.total)}` : m(b.total)}</td>
                    <td className="text-right tabular-nums">{owed > 0 ? m(owed) : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
