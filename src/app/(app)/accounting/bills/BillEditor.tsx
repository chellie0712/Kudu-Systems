import Link from "next/link";
import type { SupplierBill, SupplierBillLine } from "@prisma/client";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { addDays, dayKey, toDateInput } from "@/lib/format";
import { saveBill } from "@/app/actions/suppliers";
import { BillLines, type BillLineInit } from "@/components/BillForm";
import { Field } from "@/components/ui";

/** The capture form for a new or existing supplier bill / credit note. */
export async function BillEditor({ bill, supplierId, poId, credit }: { bill?: SupplierBill & { lines: SupplierBillLine[] }; supplierId?: string; poId?: string; credit?: boolean }) {
  const db = await tenantDb();
  const settings = await getSettings();
  const [accounts, suppliers, po] = await Promise.all([
    db.ledgerAccount.findMany({ where: { active: true, isBank: false }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, system: true } }),
    db.supplier.findMany({ where: { OR: [{ active: true }, { id: bill?.supplierId ?? supplierId ?? "" }] }, orderBy: { name: "asc" }, select: { id: true, name: true, termsDays: true, defaultAccountId: true } }),
    poId && !bill ? db.purchaseOrder.findUnique({ where: { id: poId }, include: { lines: { orderBy: { sortOrder: "asc" } } } }) : null,
  ]);
  const materials = accounts.find((a) => a.code === "5000")?.id ?? "";
  const poSupplier = po ? suppliers.find((s) => s.name.toLowerCase() === po.supplier.trim().toLowerCase()) : undefined;
  const initialSupplier = bill?.supplierId ?? supplierId ?? poSupplier?.id ?? "";
  const initial: BillLineInit[] = bill
    ? bill.lines.sort((a, b) => a.sortOrder - b.sortOrder).map((l) => ({ accountId: l.accountId, description: l.description, amount: l.amount, vatAmount: l.vatAmount }))
    : po
      ? po.lines.map((l) => ({ accountId: materials, description: `${l.description} × ${l.quantity}`, amount: Math.round(l.unitCost * l.quantity), vatAmount: po.vatRate ? 1 : 0 }))
      : [];
  const isCredit = bill?.isCredit ?? credit ?? false;
  const today = dayKey(new Date());
  const back = bill ? `/accounting/bills/${bill.id}/edit` : `/accounting/bills/new?${new URLSearchParams({ ...(supplierId ? { supplierId } : {}), ...(poId ? { po: poId } : {}), ...(credit ? { credit: "1" } : {}) })}`;

  return (
    <form action={saveBill} className="card p-5">
      {bill && <input type="hidden" name="id" value={bill.id} />}
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="isCredit" value={isCredit ? "1" : "0"} />
      {po && <input type="hidden" name="poId" value={po.id} />}
      {po && !poSupplier && <p className="mb-3 rounded bg-amber-50 p-3 text-sm text-amber-800">Purchase order {po.number} is for &ldquo;{po.supplier}&rdquo;, which isn&apos;t a supplier yet: pick &ldquo;New supplier…&rdquo; and type the name, or pick the right one.</p>}
      <BillLines accounts={accounts} suppliers={suppliers} initial={initial} initialSupplierId={initialSupplier} vatRate={po?.vatRate ?? settings.vatRate} />
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={`Supplier's ${isCredit ? "credit note" : "invoice"} number *`}><input name="number" required maxLength={60} className="input" defaultValue={bill?.number} /></Field>
        <Field label="Date on the document *"><input type="date" name="date" required className="input" defaultValue={bill ? toDateInput(bill.date) : today} /></Field>
        {!isCredit && <Field label="Due date"><input type="date" name="dueDate" className="input" defaultValue={bill ? toDateInput(bill.dueDate) : ""} placeholder={toDateInput(addDays(new Date(), 30))} /></Field>}
        <Field label="Our reference"><input name="reference" maxLength={80} className="input" defaultValue={bill?.reference ?? po?.number ?? ""} /></Field>
        <Field label="Notes" className="sm:col-span-2 lg:col-span-4"><textarea name="notes" rows={2} className="input" defaultValue={bill?.notes} /></Field>
      </div>
      {!isCredit && <p className="mt-1 text-xs text-charcoal-500">Leave the due date empty to use the supplier&apos;s payment terms.</p>}
      <div className="mt-4 flex gap-2">
        <button className="btn-primary">{bill ? "Save changes" : `Save ${isCredit ? "credit note" : "bill"}`}</button>
        <Link href={bill ? `/accounting/bills/${bill.id}` : "/accounting/bills"} className="btn-outline">Cancel</Link>
      </div>
      <p className="mt-2 text-xs text-charcoal-500">Saving posts it to the books. Changing it later posts the difference; the original posting stays on record.</p>
    </form>
  );
}
