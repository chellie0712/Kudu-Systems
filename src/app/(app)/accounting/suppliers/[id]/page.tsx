import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { can } from "@/lib/permissions";
import { fmtDate, money } from "@/lib/format";
import { openBills, supplierBalances } from "@/lib/ledger/suppliers";
import { deleteSupplier, deleteSupplierPayment, saveSupplier } from "@/app/actions/suppliers";
import { AccountingTabs } from "@/components/AccountingTabs";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Flash, PageHeader, SectionTitle } from "@/components/ui";
import { SupplierPaymentForm } from "../../bills/SupplierPaymentForm";
import { SupplierFields } from "../SupplierFields";

export const metadata = { title: "Supplier" };

export default async function SupplierPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string; msg?: string; err?: string }> }) {
  const user = await requirePermission("bills.view");
  const db = await tenantDb();
  const [{ id }, sp, settings] = await Promise.all([params, searchParams, getSettings()]);
  const s = await db.supplier.findUnique({ where: { id } });
  if (!s) notFound();
  const edit = can(user, "bills.edit");
  const [bills, payments, balances, open, banks, accounts] = await Promise.all([
    db.supplierBill.findMany({ where: { supplierId: id }, orderBy: { date: "asc" } }),
    db.supplierPayment.findMany({ where: { supplierId: id }, orderBy: { date: "asc" }, include: { bill: { select: { number: true } } } }),
    supplierBalances(db),
    openBills(db, id),
    db.ledgerAccount.findMany({ where: { isBank: true, active: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
    db.ledgerAccount.findMany({ where: { active: true, isBank: false, type: { in: ["EXPENSE", "ASSET"] } }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
  ]);
  const m = (c: number) => money(c, settings.currencySymbol);
  // Statement: bills, credit notes and payments in date order with a running balance.
  const rows = [
    ...bills.map((b) => ({ key: b.id, date: b.date, text: `${b.isCredit ? "Credit note" : "Bill"} ${b.number}`, href: `/accounting/bills/${b.id}`, amount: b.isCredit ? -b.total : b.total, paymentId: "" })),
    ...payments.map((p) => ({ key: p.id, date: p.date, text: `Payment ${p.method}${p.bill ? ` for ${p.bill.number}` : " on account"}${p.reference ? ` (${p.reference})` : ""}`, href: "", amount: -p.amount, paymentId: p.id })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime());
  let running = 0;
  const back = `/accounting/suppliers/${id}`;

  return (
    <div className="max-w-5xl">
      <PageHeader
        title={s.name}
        subtitle={`${[s.contactPerson, s.phone, s.email, s.vatNumber && `VAT ${s.vatNumber}`].filter(Boolean).join(" · ") || "Supplier"} · We owe them ${m(balances.get(id) ?? 0)}`}
        back={{ href: "/accounting/suppliers", label: "Suppliers" }}
        actions={
          edit ? (
            <>
              <Link href={`/accounting/bills/new?supplierId=${id}`} className="btn-primary">+ Bill</Link>
              <Link href={`/accounting/bills/new?supplierId=${id}&credit=1`} className="btn-outline">+ Credit note</Link>
              <Link href={`${back}?edit=1#edit`} className="btn-outline">Edit</Link>
            </>
          ) : null
        }
      />
      <AccountingTabs active="/accounting/suppliers" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />

      {sp.edit && edit && (
        <form id="edit" action={saveSupplier} className="card mb-6 p-5">
          <SectionTitle>Edit supplier</SectionTitle>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="back" value={`${back}?edit=1#edit`} />
          <SupplierFields s={s} accounts={accounts} />
          <div className="mt-3 flex gap-2">
            <button className="btn-primary">Save</button>
            <Link href={back} className="btn-outline">Cancel</Link>
          </div>
        </form>
      )}
      {sp.edit && edit && bills.length === 0 && payments.length === 0 && (
        <form action={deleteSupplier} className="-mt-4 mb-6 text-right">
          <input type="hidden" name="id" value={id} />
          <ConfirmButton message={`Delete ${s.name}?`} className="text-sm text-charcoal-400 hover:text-kudu-600">Delete supplier</ConfirmButton>
        </form>
      )}

      {edit && banks.length > 0 && (
        <div className="card mb-6 p-5">
          <SectionTitle>Pay this supplier</SectionTitle>
          <SupplierPaymentForm supplierId={id} bills={open.map((b) => ({ id: b.id, number: b.number, outstanding: b.outstanding }))} banks={banks} back={back} amount={open[0]?.outstanding} />
        </div>
      )}

      <div className="card overflow-x-auto p-5">
        <SectionTitle>Statement</SectionTitle>
        {rows.length === 0 ? (
          <p className="text-sm text-charcoal-500">No bills or payments yet.</p>
        ) : (
          <table className="table">
            <thead><tr><th>Date</th><th>Transaction</th><th className="text-right">Amount</th><th className="text-right">Balance</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => {
                running += r.amount;
                return (
                  <tr key={r.key}>
                    <td className="whitespace-nowrap">{fmtDate(r.date)}</td>
                    <td>{r.href ? <Link href={r.href} className="text-kudu-600 hover:underline">{r.text}</Link> : r.text}</td>
                    <td className="text-right tabular-nums">{m(r.amount)}</td>
                    <td className="text-right tabular-nums">{m(running)}</td>
                    <td className="text-right">
                      {edit && r.paymentId && (
                        <form action={deleteSupplierPayment}>
                          <input type="hidden" name="id" value={r.paymentId} />
                          <input type="hidden" name="back" value={back} />
                          <ConfirmButton message="Delete this payment? A reversal is posted to the books." className="text-sm text-charcoal-400 hover:text-kudu-600">Delete</ConfirmButton>
                        </form>
                      )}
                    </td>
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
