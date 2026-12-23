"use client";

import { useMemo, useState } from "react";

type Account = { id: string; code: string; name: string };
type Line = { accountId: string; debit: string; credit: string; description: string };

const blank = (): Line => ({ accountId: "", debit: "", credit: "", description: "" });
const cents = (s: string) => {
  const n = Number(String(s).replace(/[\s,]/g, (c) => (c === "," ? "." : "")));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
const fmt = (c: number) => (c / 100).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Lines of a manual journal: account, debit or credit, description; shows whether it balances. */
export function JournalLines({ accounts }: { accounts: Account[] }) {
  const [lines, setLines] = useState<Line[]>([blank(), blank()]);
  const set = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const dr = useMemo(() => lines.reduce((s, l) => s + cents(l.debit), 0), [lines]);
  const cr = useMemo(() => lines.reduce((s, l) => s + cents(l.credit), 0), [lines]);
  const diff = dr - cr;

  return (
    <div>
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <div className="overflow-x-auto">
        <table className="table min-w-[720px]">
          <thead><tr><th className="w-[34%]">Account</th><th>Description</th><th className="w-32 text-right">Debit</th><th className="w-32 text-right">Credit</th><th className="w-8" /></tr></thead>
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
                <td><input aria-label={`Line ${i + 1} debit`} inputMode="decimal" className="input text-right" value={l.debit} placeholder="0.00" onChange={(e) => set(i, { debit: e.target.value, credit: e.target.value ? "" : l.credit })} /></td>
                <td><input aria-label={`Line ${i + 1} credit`} inputMode="decimal" className="input text-right" value={l.credit} placeholder="0.00" onChange={(e) => set(i, { credit: e.target.value, debit: e.target.value ? "" : l.debit })} /></td>
                <td>
                  {lines.length > 2 && (
                    <button type="button" aria-label={`Remove line ${i + 1}`} className="text-kudu-600" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>✕</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td colSpan={2}>
                <button type="button" className="btn-outline" onClick={() => setLines((ls) => [...ls, blank()])}>+ Add line</button>
              </td>
              <td className="text-right tabular-nums">{fmt(dr)}</td>
              <td className="text-right tabular-nums">{fmt(cr)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <p className={`mt-2 text-sm ${diff === 0 && dr > 0 ? "text-emerald-700" : "text-kudu-600"}`}>
        {dr === 0 ? "Enter the amounts." : diff === 0 ? "Debits equal credits." : `Out of balance by ${fmt(Math.abs(diff))} (${diff > 0 ? "more debits" : "more credits"}).`}
      </p>
      <button className="btn-primary mt-3" disabled={diff !== 0 || dr === 0}>Post journal</button>
    </div>
  );
}
