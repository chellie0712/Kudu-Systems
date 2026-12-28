export type LineItemInput = {
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number; // cents, excl. VAT
  discountPct?: number; // line discount, 0-100
  notes?: string; // comment printed under the line
  stockItemId?: string | null; // the inventory product or service it came from
};

type Priced = { quantity: number; unitPrice: number; discountPct?: number | null };

/** Quantity × price before the line discount. */
export function lineGross(item: Priced): number {
  return Math.round(item.quantity * item.unitPrice);
}

/** The line's amount after its own discount (excl. VAT). */
export function lineTotal(item: Priced): number {
  const pct = Math.min(100, Math.max(0, item.discountPct ?? 0));
  return Math.round(item.quantity * item.unitPrice * (1 - pct / 100));
}

/** The rand amount taken off by the line discount. */
export function lineDiscount(item: Priced): number {
  return lineGross(item) - lineTotal(item);
}

/** Line fields copied from one document to the next (quote → job card → invoice). */
export function copyLine(i: LineItemInput) {
  return {
    description: i.description,
    quantity: i.quantity,
    unit: i.unit,
    unitPrice: i.unitPrice,
    discountPct: i.discountPct ?? 0,
    notes: i.notes ?? "",
    stockItemId: i.stockItemId ?? null,
  };
}

/** subtotal is after line discounts and before the document discount; VAT is charged on (subtotal - discount). */
export function computeTotals(items: Priced[], vatRate: number, discount: number) {
  const subtotal = items.reduce((sum, i) => sum + lineTotal(i), 0);
  const net = Math.max(0, subtotal - discount);
  const vatAmount = Math.round((net * vatRate) / 100);
  return { subtotal, vatAmount, total: net + vatAmount };
}
