"use client";

import { useMemo, useState } from "react";

type Account = { id: string; code: string; name: string };
type SupplierOpt = { id: string; name: string; termsDays: number; defaultAccountId: string | null };
export type BillLineInit = { accountId: string; description: string; amount: number; vatAmount: number };
type Line = { accountId: string; description: string; amount: string; vat: "standard" | "none" };

const toCents = (s: string) => {
  const n = Number(String(s).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const fmt = (c: number) => (c / 100).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Lines of a supplier bill: account, description, amount and VAT, with totals. Amounts may be typed incl. or excl. VAT. */
export function BillLines({ accounts, suppliers, initial, initialSupplierId, vatRate }: { accounts: Account[]; suppliers: SupplierOpt[]; initial: BillLineInit[]; initialSupplierId: string; vatRate: number }) {
  const [supplierId, setSupplierId] = useState(initialSupplierId);
  const defaultAccount = suppliers.find((s) => s.id === supplierId)?.defaultAccountId ?? "";
  const [inclusive, setInclusive] = useState(false);
  const [lines, setLines] = useState<Line[]>(
    initial.length
      ? initial.map((l) => ({ accountId: l.accountId, description: l.description, amount: (l.amount / 100).toFixed(2), vat: l.vatAmount ? "standard" : "none" }))
      : [{ accountId: defaultAccount, description: "", amount: "", vat: "standard" }],
  );
  const set = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  // Every line as cents excl. VAT plus VAT, the way the server stores it.
  const computed = useMemo(
    () =>
      lines.map((l) => {
        const entered = toCents(l.amount);
        if (l.vat === "none") return { ...l, excl: entered, vatAmount: 0 };
        if (inclusive) {
          const excl = Math.round((entered * 100) / (100 + vatRate));
          return { ...l, excl, vatAmount: entered - excl };
        }
        return { ...l, excl: entered, vatAmount: Math.round((entered * vatRate) / 100) };
      }),
    [lines, inclusive, vatRate],
  );
  const subtotal = computed.reduce((s, l) => s + l.excl, 0);
  const vat = computed.reduce((s, l) => s + l.vatAmount, 0);
  const payload = JSON.stringify(computed.map((l) => ({ accountId: l.accountId, description: l.description, amount: (l.excl / 100).toFixed(2), vatAmount: (l.vatAmount / 100).toFixed(2) })));

  return (
    <div>
      <input type="hidden" name="lines" value={payload} />
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Supplier *</span>
          <select
            name="supplierId"
            aria-label="Supplier"
            className="input"
            value={supplierId}
            onChange={(e) => {
              setSupplierId(e.target.value);
              const acc = suppliers.find((s) => s.id === e.target.value)?.defaultAccountId;
              if (acc) setLines((ls) => ls.map((l) => (l.accountId ? l : { ...l, accountId: acc })));
            }}
          >
            <option value="">New supplier…</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        {!supplierId && (
          <label className="block">
            <span className="label">New supplier&apos;s name *</span>
            <input name="newSupplier" aria-label="New supplier name" className="input" maxLength={160} />
          </label>
        )}
      </div>
      <label className="mb-2 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={inclusive} onChange={(e) => setInclusive(e.target.checked)} /> Amounts I type include VAT
      </label>
      <div className="overflow-x-auto">
        <table className="table min-w-[760px]">
          <thead><tr><th className="w-[30%]">Account</th><th>Description</th><th className="w-32 text-right">Amount {inclusive ? "incl." : "excl."}</th><th className="w-36">VAT</th><th className="w-8" /></tr></thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td>
                  <select aria-label={`Line ${i + 1} account`} className="input" value={l.accountId} onChange={(e) => set(i, { accountId: e.target.value })}>
                    <option value="">Pick an account…</option>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                  </select>
                </td>
                <td><input aria-label={`Line ${i + 1} description`} className="input" value={l.description} onChange={(e) => set(i, { description: e.target.value })} /></td>
                <td><input aria-label={`Line ${i + 1} amount`} inputMode="decimal" className="input text-right" value={l.amount} placeholder="0.00" onChange={(e) => set(i, { amount: e.target.value })} /></td>
                <td>
                  <select aria-label={`Line ${i + 1} VAT`} className="input" value={l.vat} onChange={(e) => set(i, { vat: e.target.value as Line["vat"] })}>
                    <option value="standard">{vatRate}% VAT</option>
                    <option value="none">No VAT / exempt</option>
                  </select>
                  <div className="mt-1 text-right text-xs tabular-nums text-charcoal-500">{fmt(computed[i].vatAmount)}</div>
                </td>
                <td>{lines.length > 1 && <button type="button" aria-label={`Remove line ${i + 1}`} className="text-kudu-600" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>✕</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn-outline mt-2" onClick={() => setLines((ls) => [...ls, { accountId: defaultAccount, description: "", amount: "", vat: "standard" }])}>+ Add line</button>
      <dl className="ml-auto mt-4 w-64 space-y-1 text-sm">
        <div className="flex justify-between"><dt>Excl. VAT</dt><dd className="tabular-nums">{fmt(subtotal)}</dd></div>
        <div className="flex justify-between"><dt>VAT</dt><dd className="tabular-nums">{fmt(vat)}</dd></div>
        <div className="flex justify-between border-t pt-1 font-semibold"><dt>Total</dt><dd className="tabular-nums" data-testid="bill-total">{fmt(subtotal + vat)}</dd></div>
      </dl>
    </div>
  );
}
