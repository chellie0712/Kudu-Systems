import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { can } from "@/lib/permissions";
import { fmtDate, money } from "@/lib/format";
import { deleteBill, deleteSupplierPayment } from "@/app/actions/suppliers";
import { AccountingTabs } from "@/components/AccountingTabs";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Flash, PageHeader, SectionTitle } from "@/components/ui";
import { SupplierPaymentForm } from "../SupplierPaymentForm";

export const metadata = { title: "Supplier bill" };

export default async function BillPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string; err?: string }> }) {
  const user = await requirePermission("bills.view");
  const db = await tenantDb();
  const [{ id }, sp, settings] = await Promise.all([params, searchParams, getSettings()]);
  const bill = await db.supplierBill.findUnique({
    where: { id },
    include: { supplier: true, lines: { orderBy: { sortOrder: "asc" }, include: { account: { select: { code: true, name: true } } } }, payments: { orderBy: { date: "asc" }, include: { paidFrom: { select: { name: true } } } } },
  });
  if (!bill) notFound();
  const [journals, banks] = await Promise.all([
    db.journalEntry.findMany({ where: { source: "BILL", sourceId: id }, orderBy: { number: "asc" }, select: { id: true, number: true, memo: true } }),
    db.ledgerAccount.findMany({ where: { isBank: true, active: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
  ]);
  const m = (c: number) => money(c, settings.currencySymbol);
  const edit = can(user, "bills.edit");
  const owed = bill.total - bill.amountPaid;
  const kind = bill.isCredit ? "Credit note" : "Bill";

  return (
    <div className="max-w-5xl">
      <PageHeader
        title={`${kind} ${bill.number}`}
        subtitle={<><Link href={`/accounting/suppliers/${bill.supplierId}`} className="text-kudu-600 hover:underline">{bill.supplier.name}</Link> · {fmtDate(bill.date)}{bill.isCredit ? "" : ` · due ${fmtDate(bill.dueDate)}`}</>}
        back={{ href: "/accounting/bills", label: "Bills" }}
        actions={
          edit ? (
            <>
              <Link href={`/accounting/bills/${id}/edit`} className="btn-outline">Edit</Link>
              {bill.payments.length === 0 && (
                <form action={deleteBill}>
                  <input type="hidden" name="id" value={id} />
                  <ConfirmButton message={`Delete ${kind.toLowerCase()} ${bill.number}? A reversal is posted to the books.`} className="btn-outline">Delete</ConfirmButton>
                </form>
              )}
            </>
          ) : null
        }
      />
      <AccountingTabs active="/accounting/bills" />
      <Flash message={sp.msg} />
      <Flash message={sp.err} tone="error" />

      <div className="card mb-4 overflow-x-auto p-5">
        <table className="table">
          <thead><tr><th>Account</th><th>Description</th><th className="text-right">Excl. VAT</th><th className="text-right">VAT</th></tr></thead>
          <tbody>
            {bill.lines.map((l) => (
              <tr key={l.id}><td className="whitespace-nowrap">{l.account.code} {l.account.name}</td><td>{l.description}</td><td className="text-right tabular-nums">{m(l.amount)}</td><td className="text-right tabular-nums">{m(l.vatAmount)}</td></tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={2}>Excl. VAT / VAT</td><td className="text-right tabular-nums">{m(bill.subtotal)}</td><td className="text-right tabular-nums">{m(bill.vatAmount)}</td></tr>
            <tr className="font-semibold"><td colSpan={3}>Total</td><td className="text-right tabular-nums">{m(bill.total)}</td></tr>
            {!bill.isCredit && <tr className="font-semibold"><td colSpan={3}>Still owed</td><td className={`text-right tabular-nums ${owed > 0 ? "text-kudu-600" : "text-emerald-700"}`}>{m(owed)}</td></tr>}
          </tfoot>
        </table>
        {(bill.reference || bill.notes) && <p className="mt-3 text-sm text-charcoal-600">{bill.reference && <>Our reference: {bill.reference}. </>}{bill.notes}</p>}
        {journals.length > 0 && (
          <p className="mt-3 text-xs text-charcoal-500">
            Posted in {journals.map((j, i) => <span key={j.id}>{i ? ", " : ""}<Link href={`/accounting/journals/${j.id}`} className="text-kudu-600 hover:underline">{j.number}</Link></span>)}
          </p>
        )}
      </div>

      {!bill.isCredit && (
        <div className="card p-5">
          <SectionTitle>Payments</SectionTitle>
          {bill.payments.length > 0 && (
            <table className="table mb-4">
              <thead><tr><th>Date</th><th>From</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th><th /></tr></thead>
              <tbody>
                {bill.payments.map((p) => (
                  <tr key={p.id}>
                    <td>{fmtDate(p.date)}</td><td>{p.paidFrom.name}</td><td>{p.method}</td><td>{p.reference}</td><td className="text-right tabular-nums">{m(p.amount)}</td>
                    <td className="text-right">
                      {edit && (
                        <form action={deleteSupplierPayment}>
                          <input type="hidden" name="id" value={p.id} />
                          <input type="hidden" name="back" value={`/accounting/bills/${id}`} />
                          <ConfirmButton message={`Delete this payment of ${m(p.amount)}?`} className="text-sm text-charcoal-400 hover:text-kudu-600">Delete</ConfirmButton>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {edit && owed > 0 && <SupplierPaymentForm supplierId={bill.supplierId} bills={[{ id, number: bill.number, outstanding: owed }]} billId={id} amount={owed} banks={banks} back={`/accounting/bills/${id}`} />}
          {owed <= 0 && <p className="text-sm text-emerald-700">Paid in full.</p>}
        </div>
      )}
    </div>
  );
}
