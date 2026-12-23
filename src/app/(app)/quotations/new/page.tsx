import { requirePermission } from "@/auth";
import { can } from "@/lib/permissions";
import { tenantDb } from "@/lib/db";
import { catalogForPicker } from "@/lib/catalog";
import { getSettings } from "@/lib/settings";
import { customersForPicker } from "@/lib/contacts";
import { PageHeader } from "@/components/ui";
import { QuotationForm } from "@/components/QuotationForm";

export const metadata = { title: "New quotation" };

export default async function NewQuotationPage({ searchParams }: { searchParams: Promise<{ customerId?: string }> }) {
  const db = await tenantDb();
  const user = await requirePermission("quotations.edit");
  const { customerId } = await searchParams;
  const [customers, settings] = await Promise.all([
    customersForPicker(db, { archived: false }),
    getSettings(),
  ]);
  return (
    <div>
      <PageHeader
        title="New quotation"
        back={customerId ? { href: `/customers/${customerId}?tab=quotations`, label: "Customer" } : { href: "/quotations", label: "Quotations" }}
      />
      <QuotationForm canAddCustomer={can(user, "customers.edit")} catalog={await catalogForPicker(db)} canAddToCatalog={can(user, "inventory.manage")} customers={customers} settings={settings} customerId={customerId} />
    </div>
  );
}
