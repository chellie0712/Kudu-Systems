import { requirePermission } from "@/auth";
import { can } from "@/lib/permissions";
import { tenantDb } from "@/lib/db";
import { catalogForPicker } from "@/lib/catalog";
import { getSettings } from "@/lib/settings";
import { customersForPicker } from "@/lib/contacts";
import { PageHeader } from "@/components/ui";
import { InvoiceForm } from "@/components/InvoiceForm";

export const metadata = { title: "New invoice" };

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ customerId?: string }> }) {
  const db = await tenantDb();
  const user = await requirePermission("invoices.edit");
  const { customerId } = await searchParams;
  const [customers, jobCards, settings] = await Promise.all([
    customersForPicker(db, { archived: false }),
    db.jobCard.findMany({
      where: customerId ? { customerId } : {},
      select: { id: true, number: true, customerId: true },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    getSettings(),
  ]);
  return (
    <div>
      <PageHeader
        title="New invoice"
        back={customerId ? { href: `/customers/${customerId}?tab=invoices`, label: "Customer" } : { href: "/invoices", label: "Invoices" }}
      />
      <InvoiceForm canAddCustomer={can(user, "customers.edit")} catalog={await catalogForPicker(db)} canAddToCatalog={can(user, "inventory.manage")} customers={customers} jobCards={jobCards} settings={settings} customerId={customerId} />
    </div>
  );
}
