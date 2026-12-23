import { notFound } from "next/navigation";
import { requirePermission } from "@/auth";
import { can } from "@/lib/permissions";
import { tenantDb } from "@/lib/db";
import { catalogForPicker } from "@/lib/catalog";
import { getSettings } from "@/lib/settings";
import { customersForPicker } from "@/lib/contacts";
import { Flash, PageHeader } from "@/components/ui";
import { InvoiceForm } from "@/components/InvoiceForm";

export default async function EditInvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string }>;
}) {
  const user = await requirePermission("invoices.edit");
  const db = await tenantDb();
  const { id } = await params;
  const { msg } = await searchParams;
  const invoice = await db.invoice.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  if (!invoice) notFound();
  const [customers, jobCards, settings] = await Promise.all([
    customersForPicker(db, {}, invoice.contactId),
    db.jobCard.findMany({ where: { customerId: invoice.customerId }, select: { id: true, number: true, customerId: true }, orderBy: { createdAt: "desc" } }),
    getSettings(),
  ]);
  return (
    <div>
      <PageHeader title={`Edit ${invoice.number}`} back={{ href: `/invoices/${id}`, label: invoice.number }} />
      <Flash message={msg} />
      <InvoiceForm canAddCustomer={can(user, "customers.edit")} catalog={await catalogForPicker(db)} canAddToCatalog={can(user, "inventory.manage")} invoice={invoice} customers={customers} jobCards={jobCards} settings={settings} />
    </div>
  );
}
