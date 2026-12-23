"use client";

import { useEffect, useState } from "react";
import type { CatalogItem } from "@/lib/catalog";
import { quickAddStockItem } from "@/app/actions/inventory";

type Row = { description: string; quantity: string; unit: string; unitPrice: string; stockItemId: string | null };

const blank: Row = { description: "", quantity: "1", unit: "", unitPrice: "", stockItemId: null };
const MAX_MATCHES = 300;

/** Inventory items whose name or code contain every word typed. */
function matchesFor(catalog: CatalogItem[], text: string): CatalogItem[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length ? catalog.filter((c) => words.every((w) => `${c.name} ${c.sku}`.toLowerCase().includes(w))) : catalog;
  return hits.slice(0, MAX_MATCHES);
}

function cents(v: string) {
  const n = Number(v.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

function fmt(c: number, symbol: string) {
  return `${symbol} ${(c / 100).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * Editable line items with live totals. Submits JSON in the hidden "items" field. Typing in a
 * description offers matching inventory products and services; picking one fills the line and
 * links it. A typed line can be saved to the inventory from here.
 */
export function LineItemsEditor({
  initial,
  vatRate: initialVat,
  discount: initialDiscount,
  symbol = "R",
  catalog: initialCatalog = [],
  canAddToCatalog = false,
}: {
  initial: { description: string; quantity: number; unit: string; unitPrice: number; stockItemId?: string | null }[];
  vatRate: number;
  discount: number;
  symbol?: string;
  catalog?: CatalogItem[];
  canAddToCatalog?: boolean;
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
  const [adding, setAdding] = useState<{ row: number; name: string; kind: "PRODUCT" | "SERVICE"; sku: string; unit: string; sellPrice: string; costPrice: string; busy: boolean; error: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [rows, setRows] = useState<Row[]>(
    initial.length
      ? initial.map((i) => ({
          description: i.description,
          quantity: String(i.quantity),
          unit: i.unit,
          unitPrice: (i.unitPrice / 100).toFixed(2),
          stockItemId: i.stockItemId ?? null,
        }))
      : [{ ...blank }],
  );
  const [vatRate, setVatRate] = useState(String(initialVat));
  const [discount, setDiscount] = useState((initialDiscount / 100).toFixed(2));

  const update = (idx: number, key: keyof Row, value: string) =>
    setRows((r) => r.map((row, i) => (i === idx ? { ...row, [key]: value } : row)));
  const move = (idx: number, dir: -1 | 1) =>
    setRows((r) => {
      const j = idx + dir;
      if (j < 0 || j >= r.length) return r;
      const copy = [...r];
      [copy[idx], copy[j]] = [copy[j], copy[idx]];
      return copy;
    });

  const lineTotals = rows.map((r) => Math.round((Number(r.quantity.replace(",", ".")) || 0) * cents(r.unitPrice)));
  const subtotal = lineTotals.reduce((a, b) => a + b, 0);
  const net = Math.max(0, subtotal - cents(discount));
  const vat = Math.round((net * (Number(vatRate) || 0)) / 100);

  const payload = rows
    .filter((r) => r.description.trim())
    .map((r) => ({
      description: r.description.trim(),
      quantity: Number(r.quantity.replace(",", ".")) || 0,
      unit: r.unit.trim(),
      unitPrice: cents(r.unitPrice),
      stockItemId: r.stockItemId,
    }));

  const pick = (idx: number, c: CatalogItem) => {
    setRows((r) => r.map((row, i) => (i === idx ? { ...row, description: c.name, unit: c.unit, unitPrice: (c.sellPrice / 100).toFixed(2), stockItemId: c.id } : row)));
    setOpenRow(null);
  };
  const byId = new Map(catalog.map((c) => [c.id, c]));

  const saveToInventory = async () => {
    if (!adding) return;
    setAdding({ ...adding, busy: true, error: "" });
    try {
      const r = await quickAddStockItem({ name: adding.name, kind: adding.kind, sku: adding.sku, unit: adding.unit, sellPrice: cents(adding.sellPrice), costPrice: cents(adding.costPrice) });
      if (!r.ok) return setAdding({ ...adding, busy: false, error: r.error });
      if (!r.existing) setCatalog((c) => [...c, r.item].sort((a, b) => a.name.localeCompare(b.name)));
      setRows((rs) => rs.map((row, i) => (i === adding.row ? { ...row, description: row.description.trim() ? row.description : r.item.name, unit: row.unit || r.item.unit, unitPrice: row.unitPrice || (r.item.sellPrice / 100).toFixed(2), stockItemId: r.item.id } : row)));
      setNotice(r.existing ? `“${r.item.name}” is already in the inventory, so this line is now linked to it.` : `“${r.item.name}” was added to the inventory as a ${r.item.kind === "SERVICE" ? "service" : "product"}.`);
      setAdding(null);
    } catch {
      setAdding({ ...adding, busy: false, error: "Could not save. Check your connection and try again." });
    }
  };

  return (
    <div>
      <input type="hidden" name="items" value={JSON.stringify(payload)} />
      <div className="overflow-x-auto">
        <table className="table min-w-[900px]">
          <thead>
            <tr>
              <th className="w-[20%]">Item</th>
              <th className="w-[26%]">Description</th>
              <th className="w-20">Qty</th>
              <th className="w-24">Unit</th>
              <th className="w-32">Unit price (excl.)</th>
              <th className="w-32 text-right">Line total</th>
              <th className="w-24" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                <td className="align-top">
                  <button
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={openRow === i}
                    aria-label={`Line ${i + 1} item`}
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      const below = window.innerHeight - r.bottom;
                      setPanelAt(below < 360 && r.top > below ? { left: r.left, bottom: window.innerHeight - r.top + 4 } : { left: r.left, top: r.bottom + 4 });
                      setOpenRow(openRow === i ? null : i);
                      setQ("");
                      setHi(0);
                    }}
                    className={`input flex min-h-[38px] items-center justify-between gap-2 text-left ${row.stockItemId ? "" : "text-charcoal-400"}`}
                  >
                    <span className="truncate">{row.stockItemId ? (byId.get(row.stockItemId)?.name ?? "Linked item") : "Select item"}</span>
                    <span aria-hidden className="text-xs text-charcoal-500">▾</span>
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
                                onClick={() => { setOpenRow(null); setAdding({ row: i, name: (q || row.description).trim().split("\n")[0].slice(0, 200), kind: "SERVICE", sku: "", unit: row.unit, sellPrice: row.unitPrice, costPrice: "", busy: false, error: "" }); }}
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
                                  {c.name}
                                  <span className="ml-2 text-xs font-normal text-charcoal-400">{[c.kind === "SERVICE" ? "Service" : "Product", c.sku].filter(Boolean).join(" · ")}</span>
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
                <td className="align-top">
                  <textarea
                    className="input min-h-[38px]"
                    rows={1}
                    value={row.description}
                    placeholder="Description"
                    aria-label={`Line ${i + 1} description`}
                    onChange={(e) => update(i, "description", e.target.value)}
                  />
                </td>
                <td>
                  <input className="input" inputMode="decimal" value={row.quantity} onChange={(e) => update(i, "quantity", e.target.value)} />
                </td>
                <td>
                  <input className="input" value={row.unit} placeholder="ea, m², hr" onChange={(e) => update(i, "unit", e.target.value)} />
                </td>
                <td>
                  <input className="input" inputMode="decimal" value={row.unitPrice} placeholder="0.00" onChange={(e) => update(i, "unitPrice", e.target.value)} />
                </td>
                <td className="pt-4 text-right font-medium tabular-nums">{fmt(lineTotals[i], symbol)}</td>
                <td className="whitespace-nowrap pt-3 text-right">
                  <button type="button" className="px-1 text-charcoal-400 hover:text-charcoal-800" onClick={() => move(i, -1)} title="Move up">↑</button>
                  <button type="button" className="px-1 text-charcoal-400 hover:text-charcoal-800" onClick={() => move(i, 1)} title="Move down">↓</button>
                  <button
                    type="button"
                    className="px-1 text-kudu-600 hover:text-kudu-800"
                    onClick={() => setRows((r) => (r.length > 1 ? r.filter((_, j) => j !== i) : [{ ...blank }]))}
                    title="Remove line"
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn-outline mt-3" onClick={() => setRows((r) => [...r, { ...blank }])}>
        + Add line
      </button>
      {notice && <p role="status" className="mt-2 text-sm text-emerald-700">{notice}</p>}
      {adding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={() => !adding.busy && setAdding(null)}>
          <div role="dialog" aria-label="Save to inventory" className="w-full max-w-md space-y-3 rounded-xl bg-white p-5 text-sm shadow-2xl" onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); saveToInventory(); } }}>
            <h3 className="text-lg font-semibold">Save to inventory</h3>
            <p className="text-charcoal-600">It will be offered on every quotation and invoice from now on.</p>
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
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="btn-outline" disabled={adding.busy} onClick={() => setAdding(null)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={adding.busy || !adding.name.trim()} onClick={saveToInventory}>{adding.busy ? "Saving…" : "Save to inventory"}</button>
            </div>
          </div>
        </div>
      )}

      <div className="mt-4 ml-auto max-w-xs space-y-2 text-sm">
        <div className="flex justify-between"><span>Subtotal</span><span className="tabular-nums">{fmt(subtotal, symbol)}</span></div>
        <div className="flex items-center justify-between gap-2">
          <span>Discount</span>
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
      </div>
    </div>
  );
}
