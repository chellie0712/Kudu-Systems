import { notFound } from "next/navigation";
import { requirePermission } from "@/auth";
import { can } from "@/lib/permissions";
import { tenantDb } from "@/lib/db";
import { catalogForPicker } from "@/lib/catalog";
import { getSettings } from "@/lib/settings";
import { customersForPicker } from "@/lib/contacts";
import { PageHeader } from "@/components/ui";
import { QuotationForm } from "@/components/QuotationForm";

export default async function EditQuotationPage({ params }: { params: Promise<{ id: string }> }) {
  const db = await tenantDb();
  const user = await requirePermission("quotations.edit");
  const { id } = await params;
  const [quotation, settings] = await Promise.all([
    db.quotation.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } } } }),
    getSettings(),
  ]);
  if (!quotation) notFound();
  const customers = await customersForPicker(db, {}, quotation.contactId);
  return (
    <div>
      <PageHeader title={`Edit ${quotation.number}`} back={{ href: `/quotations/${id}`, label: quotation.number }} />
      <QuotationForm canAddCustomer={can(user, "customers.edit")} catalog={await catalogForPicker(db)} canAddToCatalog={can(user, "inventory.manage")} quotation={quotation} customers={customers} settings={settings} />
    </div>
  );
}
