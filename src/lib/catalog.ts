// Inventory products and services as a price list for quotation and invoice lines.
import type { TenantDb } from "@/lib/db";
import type { LineItemInput } from "@/lib/totals";

export type CatalogItem = { id: string; name: string; sku: string; unit: string; sellPrice: number; kind: string; lineNotes: string };

export async function catalogForPicker(db: TenantDb): Promise<CatalogItem[]> {
  return db.stockItem.findMany({
    where: { active: true },
    select: { id: true, name: true, sku: true, unit: true, sellPrice: true, kind: true, lineNotes: true },
    orderBy: { name: "asc" },
    take: 5000,
  });
}

/** Drops links to inventory items that no longer exist, so a deleted item can't break a save. */
export async function withKnownStockItems(db: TenantDb, items: LineItemInput[]): Promise<LineItemInput[]> {
  const ids = [...new Set(items.map((i) => i.stockItemId).filter(Boolean))] as string[];
  const known = ids.length ? new Set((await db.stockItem.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((i) => i.id)) : new Set<string>();
  return items.map((i) => ({ ...i, stockItemId: i.stockItemId && known.has(i.stockItemId) ? i.stockItemId : null }));
}
