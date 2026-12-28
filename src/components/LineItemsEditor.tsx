"use client";

import { useEffect, useRef, useState } from "react";
import type { CatalogItem } from "@/lib/catalog";
import { quickAddStockItem } from "@/app/actions/inventory";
import { lastLinesFor, type LastLinesKind } from "@/app/actions/lines";

type Row = {
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  discountPct: string;
  notes: string;
  stockItemId: string | null;
};

type InitialLine = {
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discountPct?: number | null;
  notes?: string | null;
  stockItemId?: string | null;
};

const blank: Row = { description: "", quantity: "1", unit: "", unitPrice: "", discountPct: "", notes: "", stockItemId: null };
const MAX_MATCHES = 300;
const isBlank = (r: Row) => !r.description.trim() && !r.stockItemId && !r.notes.trim() && !r.unitPrice.trim();

/** Always keep one empty "Select item" line at the bottom, like Sage. */
const withTrailingBlank = (rows: Row[]) => (rows.length && isBlank(rows[rows.length - 1]) ? rows : [...rows, { ...blank }]);

/** Inventory items whose name or code contain every word typed. */
function matchesFor(catalog: CatalogItem[], text: string): CatalogItem[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length ? catalog.filter((c) => words.every((w) => `${c.name} ${c.sku}`.toLowerCase().includes(w))) : catalog;
  return hits.slice(0, MAX_MATCHES);
}

const numOf = (v: string) => {
  const n = Number(v.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const cents = (v: string) => Math.round(numOf(v) * 100);
const pctOf = (v: string) => Math.min(100, Math.max(0, numOf(v)));

function fmt(c: number, symbol: string) {
  return `${symbol} ${(c / 100).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function amounts(r: Row) {
  const gross = Math.round(numOf(r.quantity) * cents(r.unitPrice));
  const total = Math.round(numOf(r.quantity) * cents(r.unitPrice) * (1 - pctOf(r.discountPct) / 100));
  return { gross, total, discount: gross - total };
}

const toRow = (i: InitialLine): Row => ({
  description: i.description,
  quantity: String(i.quantity),
  unit: i.unit,
  unitPrice: (i.unitPrice / 100).toFixed(2),
  discountPct: i.discountPct ? String(Math.round(i.discountPct * 10000) / 10000) : "",
  notes: i.notes ?? "",
  stockItemId: i.stockItemId ?? null,
});

const LAST_LABEL: Record<LastLinesKind, string> = { quote: "Use last quote detail", jobcard: "Use last job card detail", invoice: "Use last invoice detail" };

/**
 * Sage-style line items: Type, Selection (searchable inventory drop-down), Description, Unit, Qty,
 * Price, Disc %, Discount and Total, with a comment box under each line. Picking an inventory item
 * fills the line and its comment from the item's notes. Submits JSON in the hidden "items" field.
 */
export function LineItemsEditor({
  initial,
  vatRate: initialVat = 0,
  discount: initialDiscount = 0,
  symbol = "R",
  catalog: initialCatalog = [],
  canAddToCatalog = false,
  kind = "quote",
  docId = "",
  showVat = true,
}: {
  initial: InitialLine[];
  vatRate?: number;
  discount?: number;
  symbol?: string;
  catalog?: CatalogItem[];
  canAddToCatalog?: boolean;
  /** Which earlier document "Use last … detail" copies from. */
  kind?: LastLinesKind;
  /** The document being edited, so "Use last … detail" skips it. */
  docId?: string;
  /** False on job cards: no VAT or document discount, only the line totals. */
  showVat?: boolean;
}) {
  const [catalog, setCatalog] = useState(initialCatalog);
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [hi, setHi] = useState(0);
  const [q, setQ] = useState("");
  // The list is placed on the page (not inside the scrolling table) so it is never cut off.
  const [panelAt, setPanelAt] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  useEffect(() => {
    if (openRow === null) return;
    const close = (e: Event) => {
      if (e.target instanceof Node && document.getElementById("item-picker-panel")?.contains(e.target)) return;
      setOpenRow(null);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [openRow]);
  const [adding, setAdding] = useState<{ row: number; name: string; kind: "PRODUCT" | "SERVICE"; sku: string; unit: string; sellPrice: string; costPrice: string; lineNotes: string; busy: boolean; error: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [rows, setRowsRaw] = useState<Row[]>(() => withTrailingBlank(initial.map(toRow)));
  const setRows = (f: (r: Row[]) => Row[]) => setRowsRaw((r) => withTrailingBlank(f(r)));
  const [vatRate, setVatRate] = useState(String(initialVat));
  const [discount, setDiscount] = useState((initialDiscount / 100).toFixed(2));
  // The rand discount being typed on a line; it is kept as a percentage.
  const [discEdit, setDiscEdit] = useState<{ row: number; text: string } | null>(null);
  const [last, setLast] = useState<{ busy: boolean; error: string; pending: { number: string; rows: Row[] } | null }>({ busy: false, error: "", pending: null });
  const rootRef = useRef<HTMLDivElement>(null);

  const update = (idx: number, key: keyof Row, value: string) => setRows((r) => r.map((row, i) => (i === idx ? { ...row, [key]: value } : row)));
  const move = (idx: number, dir: -1 | 1) =>
    setRows((r) => {
      const j = idx + dir;
      if (j < 0 || j >= r.length) return r;
      const copy = [...r];
      [copy[idx], copy[j]] = [copy[j], copy[idx]];
      return copy;
    });
  const insertBelow = (idx: number) => setRows((r) => [...r.slice(0, idx + 1), { ...blank }, ...r.slice(idx + 1)]);
  const remove = (idx: number) => setRows((r) => r.filter((_, j) => j !== idx));

  const byId = new Map(catalog.map((c) => [c.id, c]));
  const lines = rows.map(amounts);
  const subtotal = lines.reduce((a, l) => a + l.total, 0);
  const lineDiscounts = lines.reduce((a, l) => a + l.discount, 0);
  const net = Math.max(0, subtotal - (showVat ? cents(discount) : 0));
  const vat = Math.round((net * (numOf(vatRate) || 0)) / 100);

  const payload = rows
    .map((r) => ({ r, description: r.description.trim() || (r.stockItemId ? (byId.get(r.stockItemId)?.name ?? "") : "") }))
    .filter(({ description }) => description)
    .map(({ r, description }) => ({
      description,
      quantity: numOf(r.quantity),
      unit: r.unit.trim(),
      unitPrice: cents(r.unitPrice),
      discountPct: pctOf(r.discountPct),
      notes: r.notes.replace(/\s+$/, ""),
      stockItemId: r.stockItemId,
    }));

  const pick = (idx: number, c: CatalogItem) => {
    setRows((r) =>
      r.map((row, i) => {
        if (i !== idx) return row;
        // The new item's notes replace the old item's; a comment typed on a custom line is kept if the item has none.
        const prev = row.stockItemId ? byId.get(row.stockItemId) : undefined;
        const typedOwn = row.notes.trim() && (!prev || row.notes !== prev.lineNotes);
        const notes = c.lineNotes || (typedOwn ? row.notes : "");
        return { ...row, description: c.name, unit: c.unit, unitPrice: (c.sellPrice / 100).toFixed(2), notes, stockItemId: c.id };
      }),
    );
    setOpenRow(null);
  };

  const saveToInventory = async () => {
    if (!adding) return;
    setAdding({ ...adding, busy: true, error: "" });
    try {
      const r = await quickAddStockItem({ name: adding.name, kind: adding.kind, sku: adding.sku, unit: adding.unit, sellPrice: cents(adding.sellPrice), costPrice: cents(adding.costPrice), lineNotes: adding.lineNotes });
      if (!r.ok) return setAdding({ ...adding, busy: false, error: r.error });
      if (!r.existing) setCatalog((c) => [...c, r.item].sort((a, b) => a.name.localeCompare(b.name)));
      setRows((rs) =>
        rs.map((row, i) =>
          i === adding.row
            ? { ...row, description: row.description.trim() ? row.description : r.item.name, unit: row.unit || r.item.unit, unitPrice: row.unitPrice || (r.item.sellPrice / 100).toFixed(2), notes: row.notes.trim() ? row.notes : r.item.lineNotes, stockItemId: r.item.id }
            : row,
        ),
      );
      setNotice(r.existing ? `“${r.item.name}” is already in the inventory, so this line is now linked to it.` : `“${r.item.name}” was added to the inventory as a ${r.item.kind === "SERVICE" ? "service" : "product"}.`);
      setAdding(null);
    } catch {
      setAdding({ ...adding, busy: false, error: "Could not save. Check your connection and try again." });
    }
  };

  const useLast = async () => {
    const form = rootRef.current?.closest("form");
    const customerId = form ? String(new FormData(form).get("customerId") ?? "") : "";
    setLast({ busy: true, error: "", pending: null });
    try {
      const r = await lastLinesFor(kind, customerId, docId);
      if (!r.ok) return setLast({ busy: false, error: r.error, pending: null });
      const fresh = r.items.map(toRow);
      if (rows.every(isBlank)) {
        setRows(() => fresh);
        setLast({ busy: false, error: "", pending: null });
        setNotice(`Lines copied from ${r.number}.`);
      } else setLast({ busy: false, error: "", pending: { number: r.number, rows: fresh } });
    } catch {
      setLast({ busy: false, error: "Could not load the lines. Check your connection and try again.", pending: null });
    }
  };

  const cell = "w-full rounded border border-transparent bg-transparent px-1.5 py-1 text-sm text-charcoal-800 placeholder:text-charcoal-400 hover:border-charcoal-200 focus:border-kudu-600 focus:bg-white focus:outline-none";
  const num = `${cell} text-right tabular-nums`;

  return (
    <div ref={rootRef}>
      <input type="hidden" name="items" value={JSON.stringify(payload)} />
      <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
        <button type="button" className="font-semibold text-kudu-700 hover:underline disabled:opacity-50" disabled={last.busy} onClick={useLast}>
          {last.busy ? "Loading…" : LAST_LABEL[kind]}
        </button>
        {last.error && <span className="text-kudu-700">{last.error}</span>}
        {last.pending && (
          <span className="flex items-center gap-2 rounded-md bg-amber-50 px-2 py-1 text-amber-900">
            Replace the lines below with the {last.pending.rows.length} line{last.pending.rows.length === 1 ? "" : "s"} from {last.pending.number}?
            <button type="button" className="font-semibold underline" onClick={() => { const p = last.pending!; setRows(() => p.rows); setLast({ busy: false, error: "", pending: null }); setNotice(`Lines copied from ${p.number}.`); }}>Replace</button>
            <button type="button" className="underline" onClick={() => setLast({ busy: false, error: "", pending: null })}>Cancel</button>
          </span>
        )}
      </div>
      <div className="overflow-x-auto rounded-md border border-charcoal-200 bg-charcoal-50/40">
        <table className="w-full min-w-[1000px] table-fixed text-sm">
          <thead>
            <tr className="bg-charcoal-600 text-left text-[13px] font-semibold text-white">
              <th className="w-8 px-1 py-2.5" aria-label="Order" />
              <th className="w-[72px] px-2 py-2.5">Type</th>
              <th className="w-28 px-2 py-2.5">Selection</th>
              <th className="px-2 py-2.5">Description</th>
              <th className="w-16 px-2 py-2.5">Unit</th>
              <th className="w-16 px-2 py-2.5 text-right">Qty</th>
              <th className="w-24 px-2 py-2.5 text-right">Price</th>
              <th className="w-[72px] px-2 py-2.5 text-right">Disc %</th>
              <th className="w-24 px-2 py-2.5 text-right">Discount</th>
              <th className="w-28 px-2 py-2.5 text-right">Total</th>
              <th className="w-16 px-1 py-2.5" aria-label="Add or remove" />
            </tr>
          </thead>
          {rows.map((row, i) => {
            const linked = row.stockItemId ? byId.get(row.stockItemId) : undefined;
            const empty = isBlank(row);
            const lastRow = i === rows.length - 1;
            return (
              <tbody key={i} className={`border-b border-charcoal-200 ${i % 2 ? "bg-white" : "bg-charcoal-50/70"}`}>
                <tr>
                  <td className="px-1 py-1.5 text-center align-middle">
                    {!lastRow && (
                      <span className="flex flex-col leading-none">
                        <button type="button" className="text-xs text-charcoal-400 hover:text-charcoal-800" onClick={() => move(i, -1)} title="Move up" aria-label={`Move line ${i + 1} up`}>▲</button>
                        <button type="button" className="text-xs text-charcoal-400 hover:text-charcoal-800" onClick={() => move(i, 1)} title="Move down" aria-label={`Move line ${i + 1} down`} disabled={i >= rows.length - 2}>▼</button>
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-charcoal-700">{row.stockItemId ? (linked?.kind === "PRODUCT" ? "Product" : linked ? "Service" : "Item") : empty ? "Item" : "Custom"}</td>
                  <td className="px-1 py-1">
                    <button
                      type="button"
                      aria-haspopup="listbox"
                      aria-expanded={openRow === i}
                      aria-label={`Line ${i + 1} item`}
                      title={linked?.name}
                      onClick={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        const below = window.innerHeight - r.bottom;
                        setPanelAt(below < 360 && r.top > below ? { left: r.left, bottom: window.innerHeight - r.top + 4 } : { left: r.left, top: r.bottom + 4 });
                        setOpenRow(openRow === i ? null : i);
                        setQ("");
                        setHi(0);
                      }}
                      className="flex w-full items-center justify-between gap-1 rounded px-1.5 py-1 text-left hover:bg-white"
                    >
                      <span className={`truncate ${row.stockItemId ? "text-charcoal-800" : "italic text-kudu-700"}`}>
                        {row.stockItemId ? (linked ? linked.sku || linked.name : "Linked item") : "Select item"}
                      </span>
                      <span aria-hidden className="text-[10px] text-charcoal-400">▾</span>
                    </button>
                    {openRow === i && (
                      <>
                        <div className="fixed inset-0 z-10" onClick={() => setOpenRow(null)} />
                        <div id="item-picker-panel" className="fixed z-20 w-[min(28rem,calc(100vw-1rem))] rounded-md border border-charcoal-200 bg-white text-sm shadow-xl" style={{ left: Math.max(8, Math.min(panelAt?.left ?? 8, window.innerWidth - 456)), top: panelAt?.top, bottom: panelAt?.bottom }}>
                          <div className="border-b border-charcoal-100 p-2">
                            <input
                              autoFocus
                              className="input py-1.5"
                              placeholder="Search products and services…"
                              aria-label="Search items"
                              value={q}
                              onChange={(e) => { setQ(e.target.value); setHi(0); }}
                              onKeyDown={(e) => {
                                const list = matchesFor(catalog, q);
                                if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(list.length - 1, h + 1)); }
                                else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
                                else if (e.key === "Enter") { e.preventDefault(); if (list[hi]) pick(i, list[hi]); }
                                else if (e.key === "Escape") { e.preventDefault(); setOpenRow(null); }
                              }}
                            />
                          </div>
                          <ul role="listbox" aria-label="Products and services" className="max-h-72 overflow-y-auto py-1">
                            {canAddToCatalog && (
                              <li>
                                <button
                                  type="button"
                                  className="w-full px-3 py-1.5 text-left font-medium text-kudu-700 hover:bg-kudu-50"
                                  onClick={() => { setOpenRow(null); setAdding({ row: i, name: (q || row.description).trim().split("\n")[0].slice(0, 200), kind: "SERVICE", sku: "", unit: row.unit, sellPrice: row.unitPrice, costPrice: "", lineNotes: row.notes, busy: false, error: "" }); }}
                                >
                                  + Add a new item
                                </button>
                              </li>
                            )}
                            {row.stockItemId && (
                              <li>
                                <button type="button" className="w-full px-3 py-1.5 text-left text-charcoal-600 hover:bg-charcoal-50" onClick={() => { setRows((r) => r.map((x, j) => (j === i ? { ...x, stockItemId: null } : x))); setOpenRow(null); }}>
                                  No item (keep my own description)
                                </button>
                              </li>
                            )}
                            {matchesFor(catalog, q).map((c, k) => (
                              <li key={c.id} role="option" aria-selected={k === hi}>
                                <button
                                  type="button"
                                  onClick={() => pick(i, c)}
                                  onMouseEnter={() => setHi(k)}
                                  className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left ${k === hi ? "bg-kudu-50" : ""} ${c.id === row.stockItemId ? "font-semibold" : ""}`}
                                >
                                  <span className="min-w-0 truncate">
                                    {c.sku && <span className="mr-2 font-mono text-xs text-charcoal-500">{c.sku}</span>}
                                    {c.name}
                                    <span className="ml-2 text-xs font-normal text-charcoal-400">{c.kind === "SERVICE" ? "Service" : "Product"}</span>
                                  </span>
                                  <span className="shrink-0 text-xs tabular-nums text-charcoal-600">{fmt(c.sellPrice, symbol)}{c.unit && c.unit !== "each" ? ` / ${c.unit}` : ""}</span>
                                </button>
                              </li>
                            ))}
                            {matchesFor(catalog, q).length === 0 && (
                              <li className="px-3 py-2 text-charcoal-500">{catalog.length ? "No matching items." : "No products or services in the inventory yet."}</li>
                            )}
                          </ul>
                        </div>
                      </>
                    )}
                  </td>
                  <td className="px-1 py-1">
                    <input className={cell} value={row.description} placeholder={empty ? "" : "Description"} aria-label={`Line ${i + 1} description`} onChange={(e) => update(i, "description", e.target.value)} />
                  </td>
                  <td className="px-1 py-1">
                    <input className={cell} value={row.unit} aria-label={`Line ${i + 1} unit`} onChange={(e) => update(i, "unit", e.target.value)} />
                  </td>
                  <td className="px-1 py-1">
                    <input className={num} inputMode="decimal" value={empty ? "" : row.quantity} aria-label={`Line ${i + 1} quantity`} onChange={(e) => update(i, "quantity", e.target.value)} />
                  </td>
                  <td className="px-1 py-1">
                    <input className={num} inputMode="decimal" value={row.unitPrice} placeholder={empty ? "" : "0.00"} aria-label={`Line ${i + 1} price`} onChange={(e) => update(i, "unitPrice", e.target.value)} />
                  </td>
                  <td className="px-1 py-1">
                    <input className={num} inputMode="decimal" value={row.discountPct} placeholder="0.00%" aria-label={`Line ${i + 1} discount percent`} onChange={(e) => update(i, "discountPct", e.target.value)} />
                  </td>
                  <td className="px-1 py-1">
                    <input
                      className={num}
                      inputMode="decimal"
                      aria-label={`Line ${i + 1} discount amount`}
                      value={discEdit?.row === i ? discEdit.text : lines[i].discount ? (lines[i].discount / 100).toFixed(2) : ""}
                      placeholder={`${symbol} 0.00`}
                      onFocus={() => setDiscEdit({ row: i, text: lines[i].discount ? (lines[i].discount / 100).toFixed(2) : "" })}
                      onBlur={() => setDiscEdit(null)}
                      onChange={(e) => {
                        setDiscEdit({ row: i, text: e.target.value });
                        const gross = lines[i].gross;
                        const pct = gross > 0 ? Math.min(100, Math.max(0, (cents(e.target.value) / gross) * 100)) : 0;
                        update(i, "discountPct", pct ? String(Math.round(pct * 10000) / 10000) : "");
                      }}
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right font-medium tabular-nums">{fmt(lines[i].total, symbol)}</td>
                  <td className="whitespace-nowrap px-1 py-1.5 text-right">
                    <button type="button" onClick={() => insertBelow(i)} title="Add a line below" aria-label={`Add a line below line ${i + 1}`} className="mr-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-base leading-none font-bold text-white hover:bg-emerald-600">+</button>
                    <button type="button" onClick={() => remove(i)} disabled={lastRow} title="Remove line" aria-label={`Remove line ${i + 1}`} className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-kudu-500 text-base leading-none font-bold text-white hover:bg-kudu-700 disabled:opacity-40">−</button>
                  </td>
                </tr>
                {!empty && (
                  <tr>
                    <td />
                    <td colSpan={9} className="px-1 pb-2">
                      <textarea
                        className="input min-h-[64px] resize-y bg-white"
                        rows={Math.min(8, Math.max(3, row.notes.split("\n").length))}
                        value={row.notes}
                        placeholder="Comment for this line: printed under the description"
                        aria-label={`Line ${i + 1} comment`}
                        onChange={(e) => update(i, "notes", e.target.value)}
                      />
                    </td>
                    <td />
                  </tr>
                )}
              </tbody>
            );
          })}
        </table>
      </div>
      {notice && <p role="status" className="mt-2 text-sm text-emerald-700">{notice}</p>}
      {adding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => !adding.busy && setAdding(null)}>
          <div role="dialog" aria-label="Save to inventory" className="w-full max-w-md space-y-3 rounded-xl bg-white p-5 text-sm shadow-2xl" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); saveToInventory(); } }}>
            <h3 className="text-lg font-semibold">Save to inventory</h3>
            <p className="text-charcoal-600">It will be offered on every quotation, job card and invoice from now on.</p>
            {adding.error && <p className="rounded bg-red-50 px-3 py-2 text-red-700">{adding.error}</p>}
            <label className="block"><span className="label">Name</span><input autoFocus className="input" value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} /></label>
            <div className="flex gap-4" role="radiogroup" aria-label="Type">
              {(["SERVICE", "PRODUCT"] as const).map((k) => (
                <label key={k} className="flex items-center gap-2"><input type="radio" checked={adding.kind === k} onChange={() => setAdding({ ...adding, kind: k })} className="accent-kudu-600" />{k === "SERVICE" ? "Service (no stock kept)" : "Product (stock is counted)"}</label>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><span className="label">Code / SKU</span><input className="input" value={adding.sku} onChange={(e) => setAdding({ ...adding, sku: e.target.value })} /></label>
              <label className="block"><span className="label">Unit</span><input className="input" value={adding.unit} placeholder="each, hr, m², L" onChange={(e) => setAdding({ ...adding, unit: e.target.value })} /></label>
              <label className="block"><span className="label">Sell price (excl. VAT)</span><input className="input" inputMode="decimal" value={adding.sellPrice} onChange={(e) => setAdding({ ...adding, sellPrice: e.target.value })} /></label>
              <label className="block"><span className="label">Cost price (excl. VAT)</span><input className="input" inputMode="decimal" value={adding.costPrice} placeholder="optional" onChange={(e) => setAdding({ ...adding, costPrice: e.target.value })} /></label>
            </div>
            <label className="block">
              <span className="label">Notes on quotes, job cards &amp; invoices</span>
              <textarea className="input" rows={3} value={adding.lineNotes} placeholder="Filled in under the line each time this item is picked" onChange={(e) => setAdding({ ...adding, lineNotes: e.target.value })} />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="btn-outline" disabled={adding.busy} onClick={() => setAdding(null)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={adding.busy || !adding.name.trim()} onClick={saveToInventory}>{adding.busy ? "Saving…" : "Save to inventory"}</button>
            </div>
          </div>
        </div>
      )}

      <div className="mt-4 ml-auto max-w-xs space-y-2 text-sm">
        {lineDiscounts > 0 && (
          <div className="flex justify-between text-charcoal-600"><span>Total line discount</span><span className="tabular-nums">{fmt(lineDiscounts, symbol)}</span></div>
        )}
        <div className="flex justify-between"><span>Subtotal (excl. VAT)</span><span className="tabular-nums">{fmt(subtotal, symbol)}</span></div>
        {showVat && (
          <>
            <div className="flex items-center justify-between gap-2">
              <span>Extra discount ({symbol})</span>
              <input name="discount" className="input w-28 text-right" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>VAT %</span>
              <input name="vatRate" className="input w-28 text-right" inputMode="decimal" value={vatRate} onChange={(e) => setVatRate(e.target.value)} />
            </div>
            <div className="flex justify-between"><span>VAT</span><span className="tabular-nums">{fmt(vat, symbol)}</span></div>
            <div className="flex justify-between border-t border-charcoal-200 pt-2 text-base font-bold">
              <span>Total</span><span className="tabular-nums text-kudu-700">{fmt(net + vat, symbol)}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
