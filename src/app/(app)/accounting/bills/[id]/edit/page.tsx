import { notFound } from "next/navigation";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { AccountingTabs } from "@/components/AccountingTabs";
import { Flash, PageHeader } from "@/components/ui";
import { BillEditor } from "../../BillEditor";

export const metadata = { title: "Edit bill" };

export default async function EditBillPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ err?: string }> }) {
  await requirePermission("bills.edit");
  const db = await tenantDb();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const bill = await db.supplierBill.findUnique({ where: { id }, include: { lines: true } });
  if (!bill) notFound();
  return (
    <div className="max-w-5xl">
      <PageHeader title={`Edit ${bill.isCredit ? "credit note" : "bill"} ${bill.number}`} back={{ href: `/accounting/bills/${id}`, label: bill.number }} />
      <AccountingTabs active="/accounting/bills" />
      <Flash message={sp.err} tone="error" />
      <BillEditor bill={bill} />
    </div>
  );
}
