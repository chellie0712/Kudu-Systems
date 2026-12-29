import Link from "next/link";
import { requirePermission } from "@/auth";
import { tenantDb } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { money } from "@/lib/format";
import { can } from "@/lib/permissions";
import { fmtQty, roundQty, stockOverview } from "@/lib/inventory";
import { deleteStockItems, saveStockLocation } from "@/app/actions/inventory";
import { INVENTORY_BULK_FORM_ID, InventoryBulkDeleteBar, InventorySelectAll } from "@/components/InventoryBulkDelete";
import { Empty, Flash, PageHeader, SectionTitle } from "@/components/ui";
import { StockMovementForms } from "@/components/StockForms";
import { MovementTable } from "@/components/MovementTable";

export const metadata = { title: "Inventory" };

const TABS = [
  { key: "items", label: "Items" },
  { key: "stock", label: "Move stock" },
  { key: "locations", label: "Warehouse & vans" },
] as const;

const TYPES = [
  { value: "", label: "Products & services" },
  { value: "PRODUCT", label: "Products" },
  { value: "SERVICE", label: "Services" },
  { value: "low", label: "Low stock" },
  { value: "inactive", label: "Inactive items" },
];

export default async function InventoryPage({ searchParams }: { searchParams: Promise<{ msg?: string; err?: string; show?: string; tab?: string; type?: string; q?: string }> }) {
  const user = await requirePermission("inventory.view");
  const db = await tenantDb();
  const sp = await searchParams;
  const { msg, err, q = "" } = sp;
  const tab = TABS.some((t) => t.key === sp.tab) ? sp.tab! : "items";
  const type = sp.show === "low" ? "low" : TYPES.some((t) => t.value === sp.type) ? sp.type! : "";
  const manage = can(user, "inventory.manage");
  const canDelete = can(user, "inventory.delete");
  const [products, services, allLocations, settings, people, recent, inactive] = await Promise.all([
    stockOverview(db),
    db.stockItem.findMany({ where: { active: true, kind: "SERVICE" }, orderBy: { name: "asc" } }),
    db.stockLocation.findMany({ include: { user: { select: { name: true, email: true } } }, orderBy: [{ type: "asc" }, { name: "asc" }] }),
    getSettings(),
    db.user.findMany({ where: { disabled: false }, select: { id: true, name: true, email: true }, orderBy: { name: "asc" } }),
    tab === "stock"
      ? db.stockMovement.findMany({
          include: { item: { select: { id: true, name: true, unit: true } }, fromLocation: { select: { name: true } }, toLocation: { select: { name: true } }, jobCard: { select: { id: true, number: true } } },
          orderBy: { createdAt: "desc" },
          take: 25,
        })
      : Promise.resolve([]),
    db.stockItem.count({ where: { active: false } }),
  ]);
  const inactiveRows =
    type === "inactive"
      ? (await db.stockItem.findMany({ where: { active: false }, include: { levels: { select: { locationId: true, quantity: true } } }, orderBy: { name: "asc" } })).map((i) => ({
          ...i,
          total: roundQty(i.levels.reduce((s, l) => s + l.quantity, 0)),
          low: false,
          service: i.kind === "SERVICE",
        }))
      : [];
  const locations = allLocations.filter((l) => l.active);
  const sym = settings.currencySymbol;
  const low = products.filter((i) => i.low);
  const value = products.reduce((s, i) => s + Math.max(0, i.total) * i.costPrice, 0);

  // One list of products and services, filtered by type and search.
  const needle = q.trim().toLowerCase();
  const rows = [
    ...(type === "" || type === "PRODUCT" || type === "low" ? products.filter((i) => type !== "low" || i.low).map((i) => ({ ...i, service: false })) : []),
    ...(type === "" || type === "SERVICE" ? services.map((s) => ({ ...s, levels: [] as { locationId: string; quantity: number }[], total: 0, low: false, service: true })) : []),
    ...inactiveRows,
  ]
    .filter((i) => !needle || i.name.toLowerCase().includes(needle) || i.sku.toLowerCase().includes(needle))
    .sort((a, b) => a.name.localeCompare(b.name));
  const showLocations = locations.length > 0 && locations.length <= 4 && type !== "SERVICE";

  return (
    <div>
      <PageHeader
        title="Inventory"
        subtitle={`${products.length} product${products.length === 1 ? "" : "s"} · ${services.length} service${services.length === 1 ? "" : "s"} · stock value at cost ${money(Math.round(value), sym)} excl. VAT`}
        actions={
          <>
            {manage && can(user, "data.import") && <Link href="/settings/import?kind=stock" className="btn-outline">Import from CSV</Link>}
            {can(user, "purchases.view") && <Link href="/purchase-orders" className="btn-outline">Purchase orders</Link>}
            {manage && <Link href="/inventory/new" className="btn-primary">+ New item</Link>}
          </>
        }
      />
      <Flash message={msg} />
      <Flash message={err} tone="error" />

      <div className="mb-4 flex gap-1 overflow-x-auto border-b border-charcoal-200">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "items" ? "/inventory" : `/inventory?tab=${t.key}`}
            className={`-mb-px shrink-0 border-b-2 px-3 py-1.5 text-[13px] font-medium ${tab === t.key ? "border-kudu-600 text-kudu-700" : "border-transparent text-charcoal-500 hover:text-charcoal-800"}`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {tab === "items" && (
        <>
          {low.length > 0 && type !== "low" && (
            <Link href="/inventory?type=low" className="mb-3 flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-[13px] font-medium text-amber-900 hover:bg-amber-100">
              {low.length} product{low.length === 1 ? " is" : "s are"} at or below the reorder level · show them →
            </Link>
          )}
          <form className="mb-4 flex flex-wrap items-center gap-2">
            <input name="q" defaultValue={q} placeholder="Search name or code" className="input max-w-xs" />
            <select name="type" defaultValue={type} className="input w-auto">
              {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
            <button className="btn-dark">Filter</button>
            {(type || q) && <Link href="/inventory" className="text-[13px] text-charcoal-500 hover:text-kudu-600">Clear</Link>}
          </form>
          {canDelete && (
            <form id={INVENTORY_BULK_FORM_ID} action={deleteStockItems}>
              <input type="hidden" name="returnTo" value={`/inventory?${new URLSearchParams({ ...(type ? { type } : {}), ...(q ? { q } : {}) })}`} />
            </form>
          )}
          {canDelete && rows.length > 0 && <InventoryBulkDeleteBar total={rows.length} />}
          <div className="card overflow-x-auto">
            {rows.length === 0 ? (
              <Empty>{products.length + services.length === 0 ? "No items yet. Use “+ New item” to add your products and services." : "Nothing matches."}</Empty>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    {canDelete && <th className="w-8"><InventorySelectAll /></th>}
                    <th>Item</th>
                    <th>Type</th>
                    <th>Code</th>
                    <th>Unit</th>
                    <th className="text-right">On hand</th>
                    {showLocations && locations.map((l) => <th key={l.id} className="text-right">{l.name}</th>)}
                    <th className="text-right">Cost</th>
                    <th className="text-right">Sell</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((i) => (
                    <tr key={i.id}>
                      {canDelete && (
                        <td>
                          <input type="checkbox" form={INVENTORY_BULK_FORM_ID} name="ids" value={i.id} aria-label={`Select ${i.name}`} className="block accent-kudu-600" />
                        </td>
                      )}
                      <td><Link href={`/inventory/${i.id}`} className="font-semibold text-kudu-600 hover:underline">{i.name}</Link></td>
                      <td><KindBadge service={i.service} /></td>
                      <td className="text-charcoal-600">{i.sku}</td>
                      <td className="text-charcoal-600">{i.unit}</td>
                      {i.service ? (
                        <td className="text-right text-charcoal-300">n/a</td>
                      ) : (
                        <td className={`text-right font-semibold tabular-nums whitespace-nowrap ${i.low || i.total < 0 ? "text-kudu-600" : ""}`}>
                          {fmtQty(i.total)}
                          {i.low && can(user, "purchases.edit") && <Link href={`/purchase-orders/new?itemId=${i.id}`} className="ml-2 text-[11px] font-medium text-kudu-600 hover:underline">Order more</Link>}
                        </td>
                      )}
                      {showLocations &&
                        locations.map((l) => {
                          if (i.service) return <td key={l.id} className="text-right text-charcoal-300">n/a</td>;
                          const qty = i.levels.find((x) => x.locationId === l.id)?.quantity ?? 0;
                          return <td key={l.id} className={`text-right tabular-nums ${qty < 0 ? "text-kudu-600" : qty === 0 ? "text-charcoal-300" : ""}`}>{fmtQty(qty)}</td>;
                        })}
                      <td className="text-right tabular-nums">{money(i.costPrice, sym)}</td>
                      <td className="text-right tabular-nums">{money(i.sellPrice, sym)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {inactive > 0 && type !== "inactive" && <p className="mt-2 text-xs text-charcoal-500">{inactive} inactive item{inactive === 1 ? "" : "s"} hidden. <Link href="/inventory?type=inactive" className="text-kudu-600 hover:underline">Show them</Link></p>}
        </>
      )}

      {tab === "stock" && (
        <>
          {manage && (
            <div className="card mb-4 p-4">
              <SectionTitle>Receive, transfer or count stock</SectionTitle>
              {products.length === 0 || locations.length === 0 ? (
                <p className="text-[13px] text-charcoal-600">Add a product and a warehouse or van first. Services keep no stock, so they are not listed here.</p>
              ) : (
                <StockMovementForms items={products} locations={locations} returnTo="/inventory?tab=stock" />
              )}
            </div>
          )}
          <div className="card overflow-x-auto">
            <div className="px-4 pt-4"><SectionTitle>Recent stock movements</SectionTitle></div>
            {recent.length === 0 ? <Empty>Nothing moved yet.</Empty> : <MovementTable rows={recent} showItem />}
          </div>
        </>
      )}

      {tab === "locations" && (
        <div className="card p-4">
          <SectionTitle>Warehouses and vans</SectionTitle>
          <p className="mb-3 text-[13px] text-charcoal-600">Give each van its driver. Technicians see their own van under “My van” and can only book stock out of it.</p>
          <div className="space-y-2">
            {allLocations.map((l) =>
              manage ? (
                <form key={l.id} action={saveStockLocation} className="flex flex-wrap items-center gap-2">
                  <input type="hidden" name="id" value={l.id} />
                  <input name="name" defaultValue={l.name} required className="input w-48" aria-label="Location name" />
                  <select name="type" defaultValue={l.type} className="input w-32" aria-label="Type">
                    <option value="WAREHOUSE">Warehouse</option>
                    <option value="VAN">Van</option>
                  </select>
                  <select name="userId" defaultValue={l.userId ?? ""} className="input w-48" aria-label="Driver">
                    <option value="">No driver</option>
                    {people.map((p) => <option key={p.id} value={p.id}>{p.name || p.email}</option>)}
                  </select>
                  <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="active" defaultChecked={l.active} className="accent-kudu-600" /> Active</label>
                  <button className="btn-outline">Save</button>
                </form>
              ) : (
                <div key={l.id} className="text-[13px]">
                  <b>{l.name}</b> · {l.type === "VAN" ? `Van${l.user ? `, ${l.user.name || l.user.email}` : ""}` : "Warehouse"}
                  {!l.active && " (inactive)"}
                </div>
              ),
            )}
            {allLocations.length === 0 && <p className="text-[13px] text-charcoal-500">No locations yet.</p>}
          </div>
          {manage && (
            <form action={saveStockLocation} className="mt-3 flex flex-wrap items-center gap-2 border-t border-charcoal-100 pt-3">
              <input name="name" required className="input w-48" placeholder="e.g. Van 2 (CA 123-456)" aria-label="New location name" />
              <select name="type" defaultValue="VAN" className="input w-32" aria-label="New location type">
                <option value="WAREHOUSE">Warehouse</option>
                <option value="VAN">Van</option>
              </select>
              <select name="userId" defaultValue="" className="input w-48" aria-label="New location driver">
                <option value="">No driver</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name || p.email}</option>)}
              </select>
              <button className="btn-primary">+ Add location</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function KindBadge({ service }: { service: boolean }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-px text-[11px] font-medium ring-1 ring-inset ${service ? "bg-sky-50 text-sky-700 ring-sky-200" : "bg-charcoal-50 text-charcoal-600 ring-charcoal-200"}`}>
      {service ? "Service" : "Product"}
    </span>
  );
}
