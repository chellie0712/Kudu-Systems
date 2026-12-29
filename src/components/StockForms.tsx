import type { StockItem, StockLocation } from "@prisma/client";
import { adjustStock, receiveStock, saveStockItem, transferStock } from "@/app/actions/inventory";
import { centsToInput } from "@/lib/format";

type Item = Pick<StockItem, "id" | "name" | "unit">;
type Loc = Pick<StockLocation, "id" | "name" | "type">;

function ItemSelect({ items, itemId }: { items: Item[]; itemId?: string }) {
  if (itemId) return <input type="hidden" name="itemId" value={itemId} />;
  return (
    <label className="block min-w-48 flex-1">
      <span className="label">Item</span>
      <select name="itemId" required className="input" defaultValue="">
        <option value="" disabled>Choose…</option>
        {items.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
      </select>
    </label>
  );
}

function LocSelect({ name, label, locations, defaultValue }: { name: string; label: string; locations: Loc[]; defaultValue?: string }) {
  return (
    <label className="block w-48">
      <span className="label">{label}</span>
      <select name={name} required className="input" defaultValue={defaultValue ?? ""}>
        <option value="" disabled>Choose…</option>
        {locations.map((l) => <option key={l.id} value={l.id}>{l.name}{l.type === "VAN" ? " (van)" : ""}</option>)}
      </select>
    </label>
  );
}

const Qty = ({ name = "quantity", label = "Quantity" }: { name?: string; label?: string }) => (
  <label className="block w-28">
    <span className="label">{label}</span>
    <input name={name} type="number" step="0.001" min={name === "counted" ? "0" : "0.001"} required className="input" />
  </label>
);

const Note = ({ placeholder }: { placeholder: string }) => (
  <label className="block min-w-40 flex-1">
    <span className="label">Note</span>
    <input name="note" className="input" placeholder={placeholder} />
  </label>
);

/** Receive, transfer and count forms. With `itemId` they work on one item (the item page). */
export function StockMovementForms({ items, locations, itemId, returnTo }: { items: Item[]; locations: Loc[]; itemId?: string; returnTo: string }) {
  const warehouse = locations.find((l) => l.type === "WAREHOUSE")?.id;
  return (
    <div className="space-y-3">
      <form action={receiveStock} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="returnTo" value={returnTo} />
        <span className="w-24 pb-1.5 text-[13px] font-semibold text-charcoal-700">Receive</span>
        <ItemSelect items={items} itemId={itemId} />
        <LocSelect name="locationId" label="Into" locations={locations} defaultValue={warehouse} />
        <Qty />
        <label className="block w-32">
          <span className="label">New cost / unit</span>
          <input name="costPrice" inputMode="decimal" className="input" placeholder="unchanged" />
        </label>
        <Note placeholder="Supplier, invoice no." />
        <button className="btn-primary">Receive</button>
      </form>
      <form action={transferStock} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="returnTo" value={returnTo} />
        <span className="w-24 pb-1.5 text-[13px] font-semibold text-charcoal-700">Transfer</span>
        <ItemSelect items={items} itemId={itemId} />
        <LocSelect name="fromLocationId" label="From" locations={locations} defaultValue={warehouse} />
        <LocSelect name="toLocationId" label="To" locations={locations} />
        <Qty />
        <Note placeholder="Optional" />
        <button className="btn-dark">Transfer</button>
      </form>
      <form action={adjustStock} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="returnTo" value={returnTo} />
        <span className="w-24 pb-1.5 text-[13px] font-semibold text-charcoal-700">Stock count</span>
        <ItemSelect items={items} itemId={itemId} />
        <LocSelect name="locationId" label="At" locations={locations} />
        <Qty name="counted" label="Counted" />
        <Note placeholder="Stock count" />
        <button className="btn-outline">Save count</button>
      </form>
      <p className="text-xs text-charcoal-500">
        A stock count sets the quantity at that location to what you counted and records the difference in the history.
      </p>
    </div>
  );
}

const KIND_OPTIONS = [
  { value: "PRODUCT", title: "Product", text: "Physical stock. Quantities are counted in the warehouse and vans." },
  { value: "SERVICE", title: "Service", text: "Labour or work done. Sold on quotes, job cards and invoices; no stock is counted anywhere." },
] as const;

/** Add or edit a stock item. */
export function StockItemForm({ item, kind }: { item?: StockItem; kind?: "PRODUCT" | "SERVICE" }) {
  return (
    <form action={saveStockItem} className="group/item grid gap-3 sm:grid-cols-6">
      {item && <input type="hidden" name="id" value={item.id} />}
      {!item && <input type="hidden" name="returnTo" value="/inventory/new" />}
      <fieldset className="sm:col-span-6">
        <legend className="label">Type</legend>
        <div className="inline-flex rounded-md border border-charcoal-200 bg-charcoal-50 p-0.5">
          {KIND_OPTIONS.map((o) => (
            <label
              key={o.value}
              title={o.text}
              className="cursor-pointer rounded px-4 py-1 text-[13px] font-medium text-charcoal-600 hover:text-charcoal-900 has-[:checked]:bg-white has-[:checked]:text-kudu-700 has-[:checked]:shadow-sm"
            >
              <input type="radio" name="kind" value={o.value} defaultChecked={(kind ?? item?.kind ?? "PRODUCT") === o.value} className="sr-only" />
              {o.title}
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-charcoal-500 group-has-[input[name=kind][value=SERVICE]:checked]/item:hidden">{KIND_OPTIONS[0].text}</p>
        <p className="mt-1 hidden text-xs text-charcoal-500 group-has-[input[name=kind][value=SERVICE]:checked]/item:block">{KIND_OPTIONS[1].text}</p>
      </fieldset>
      <label className="block sm:col-span-3">
        <span className="label">Name</span>
        <input name="name" required defaultValue={item?.name} className="input" placeholder="e.g. Cypermethrin 200 EC" />
      </label>
      <label className="block sm:col-span-2">
        <span className="label">Code / SKU</span>
        <input name="sku" defaultValue={item?.sku} className="input" />
      </label>
      <label className="block">
        <span className="label">Unit</span>
        <input name="unit" defaultValue={item?.unit ?? "each"} list="stock-units" className="input" />
        <datalist id="stock-units">
          {["each", "ml", "L", "g", "kg", "box", "bait station", "m"].map((u) => <option key={u} value={u} />)}
        </datalist>
      </label>
      <label className="block sm:col-span-2">
        <span className="label">Cost price / unit (excl. VAT)</span>
        <input name="costPrice" inputMode="decimal" defaultValue={item ? centsToInput(item.costPrice) : ""} className="input" />
      </label>
      <label className="block sm:col-span-2">
        <span className="label">Sell price / unit (excl. VAT)</span>
        <input name="sellPrice" inputMode="decimal" defaultValue={item ? centsToInput(item.sellPrice) : ""} className="input" />
      </label>
      {/* Hidden while "Service" is ticked: a service keeps no stock, so there is nothing to reorder. */}
      <label className="block sm:col-span-2 group-has-[input[name=kind][value=SERVICE]:checked]/item:hidden">
        <span className="label">Warn when total is at or below</span>
        <input name="reorderLevel" type="number" step="0.001" min="0" defaultValue={item?.reorderLevel || ""} className="input" placeholder="0 = no warning" />
      </label>
      <label className="block sm:col-span-6">
        <span className="label">Notes on quotes, job cards &amp; invoices</span>
        <textarea name="lineNotes" rows={2} defaultValue={item?.lineNotes} className="input" placeholder="Filled in as the comment under the line each time this item is picked. You can still change it on the document." />
      </label>
      <label className="block sm:col-span-6">
        <span className="label">Internal notes (never printed)</span>
        <input name="notes" defaultValue={item?.notes} className="input" placeholder="Registration no., dilution, supplier…" />
      </label>
      <div className="flex items-center gap-4 sm:col-span-6">
        {item && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="active" defaultChecked={item.active} className="accent-kudu-600" /> Active (untick to hide it from lists)
          </label>
        )}
        <button className="btn-primary ml-auto">{item ? "Save item" : "+ Add item"}</button>
      </div>
    </form>
  );
}
