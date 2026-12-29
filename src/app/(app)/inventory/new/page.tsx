import { requirePermission } from "@/auth";
import { Flash, PageHeader } from "@/components/ui";
import { StockItemForm } from "@/components/StockForms";

export const metadata = { title: "New item" };

export default async function NewStockItemPage({ searchParams }: { searchParams: Promise<{ err?: string; kind?: string }> }) {
  await requirePermission("inventory.manage");
  const { err, kind } = await searchParams;
  return (
    <div className="max-w-4xl">
      <PageHeader back={{ href: "/inventory", label: "Inventory" }} title="New item" subtitle="A product is counted in the warehouse and vans; a service is only sold." />
      <Flash message={err} tone="error" />
      <div className="card p-4">
        <StockItemForm kind={kind === "SERVICE" ? "SERVICE" : undefined} />
      </div>
    </div>
  );
}
