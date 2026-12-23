"use client";

import { useMemo, useState } from "react";
import { csvLines, parseStatement, type CsvColumns, type ParseResult } from "@/lib/bank/parse";

const MAX_BYTES = 3_000_000;
const fmt = (c: number) => (c / 100).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const COLS: { key: keyof Omit<CsvColumns, "dateOrder">; label: string }[] = [
  { key: "date", label: "Date" },
  { key: "description", label: "Description" },
  { key: "reference", label: "Reference" },
  { key: "amount", label: "Amount (+ in, − out)" },
  { key: "debit", label: "Money out (debit)" },
  { key: "credit", label: "Money in (credit)" },
  { key: "balance", label: "Balance" },
];

/** Pick a statement file, check what was read (and the CSV columns), then send it. */
export function StatementImport({ accountId, action }: { accountId: string; action: (fd: FormData) => void }) {
  const [file, setFile] = useState("");
  const [result, setResult] = useState<ParseResult | null>(null);
  const [cols, setCols] = useState<CsvColumns | null>(null);
  const [error, setError] = useState("");

  const lines = useMemo(() => {
    if (!result) return [];
    if (result.format === "CSV" && cols && result.rows) return csvLines(result.rows, cols).lines;
    return result.lines;
  }, [result, cols]);
  const totalIn = lines.filter((l) => l.amount > 0).reduce((s, l) => s + l.amount, 0);
  const totalOut = lines.filter((l) => l.amount < 0).reduce((s, l) => s + l.amount, 0);

  async function onFile(f: File | undefined) {
    setError("");
    setResult(null);
    if (!f) return;
    if (f.size > MAX_BYTES) return setError("That file is larger than 3 MB. Download a shorter period.");
    const text = await f.text();
    const r = parseStatement(text, f.name);
    setFile(f.name);
    setResult(r);
    setCols(r.columns ?? null);
    if (!r.lines.length && r.format !== "CSV") setError("No transactions found in this file.");
  }

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="accountId" value={accountId} />
      <input type="hidden" name="fileName" value={file} />
      <input type="hidden" name="format" value={result?.format ?? ""} />
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <label className="block">
        <span className="label">Statement file (OFX, QFX, CSV or QIF)</span>
        <input type="file" aria-label="Statement file" accept=".ofx,.qfx,.csv,.qif,.txt" className="input" onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      {error && <p className="text-sm text-kudu-600">{error}</p>}
      {result?.format === "CSV" && cols && result.headers && (
        <div className="rounded border border-charcoal-200 p-3">
          <p className="mb-2 text-sm text-charcoal-600">Check which column is which. Use either Amount, or Money in and Money out.</p>
          <div className="grid gap-2 sm:grid-cols-4">
            {COLS.map((c) => (
              <label key={c.key} className="block text-sm">
                <span className="label">{c.label}</span>
                <select aria-label={`Column ${c.label}`} className="input py-1" value={cols[c.key]} onChange={(e) => setCols({ ...cols, [c.key]: Number(e.target.value) })}>
                  <option value={-1}>—</option>
                  {result.headers!.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                </select>
              </label>
            ))}
            <label className="block text-sm">
              <span className="label">Dates are</span>
              <select className="input py-1" value={cols.dateOrder} onChange={(e) => setCols({ ...cols, dateOrder: e.target.value as CsvColumns["dateOrder"] })}>
                <option value="DMY">day/month/year</option>
                <option value="MDY">month/day/year</option>
                <option value="YMD">year/month/day</option>
              </select>
            </label>
          </div>
        </div>
      )}
      {result && (
        <>
          {result.warnings.map((w) => <p key={w} className="text-xs text-charcoal-500">{w}</p>)}
          <p className="text-sm" data-testid="import-summary">
            <strong>{lines.length}</strong> transactions{lines.length ? ` from ${lines[0].date} to ${lines[lines.length - 1].date}` : ""} · in {fmt(totalIn)} · out {fmt(-totalOut)}
          </p>
          {lines.length > 0 && (
            <div className="max-h-80 overflow-auto rounded border border-charcoal-200">
              <table className="table text-sm">
                <thead><tr><th>Date</th><th>Description</th><th className="text-right">Amount</th><th className="text-right">Balance</th></tr></thead>
                <tbody>
                  {lines.slice(0, 200).map((l, i) => (
                    <tr key={i}><td className="whitespace-nowrap">{l.date}</td><td>{l.description}</td><td className="text-right tabular-nums">{fmt(l.amount)}</td><td className="text-right tabular-nums">{l.balance === null ? "" : fmt(l.balance)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <button className="btn-primary" disabled={!lines.length}>Import {lines.length} transactions</button>
          <p className="text-xs text-charcoal-500">Lines imported before are skipped, so overlapping statements are fine.</p>
        </>
      )}
    </form>
  );
}
