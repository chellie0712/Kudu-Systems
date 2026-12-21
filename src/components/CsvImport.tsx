"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { parseCsv, toCsvLine } from "@/lib/import/csv";
import { IMPORT_KINDS, MAX_ROWS, guessMapping, type ImportKind, type ImportProblem, type ImportResult } from "@/lib/import/defs";

const CHUNK = 250;
type Kind = ImportKind["key"];

/** Builds one record per data row from the column matching; columns mapped to the same field are joined. */
function buildRows(kind: ImportKind, data: string[][], mapping: string[]): Record<string, string>[] {
  return data.map((cells) => {
    const r: Record<string, string> = {};
    mapping.forEach((key, i) => {
      const v = (cells[i] ?? "").trim();
      if (!key || !v) return;
      r[key] = r[key] ? `${r[key]} ${v}` : v;
    });
    return r;
  });
}

function downloadTemplate(kind: ImportKind) {
  const text = [toCsvLine(kind.fields.map((f) => f.label)), toCsvLine(kind.fields.map((f) => f.example))].join("\r\n") + "\r\n";
  const url = URL.createObjectURL(new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `kudu-${kind.key}-template.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Reads a file as UTF-8, falling back to Windows-1252 (older Excel "CSV" saves) when it is not valid UTF-8. */
async function readText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
}

export function CsvImport({ allowed, initialKind }: { allowed: Kind[]; initialKind?: Kind }) {
  const router = useRouter();
  const kinds = IMPORT_KINDS.filter((k) => allowed.includes(k.key));
  const [kindKey, setKindKey] = useState<Kind>(initialKind && allowed.includes(initialKind) ? initialKind : kinds[0]?.key);
  const kind = kinds.find((k) => k.key === kindKey) ?? kinds[0];
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [data, setData] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<string[]>([]);
  const [mode, setMode] = useState<"skip" | "update">("skip");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const rows = useMemo(() => (kind ? buildRows(kind, data, mapping) : []), [kind, data, mapping]);
  const missing = kind ? kind.fields.filter((f) => f.required && !mapping.includes(f.key) && !(kind.key === "customers" && f.key === "name" && mapping.includes("contactPerson"))) : [];
  const busy = progress !== null && !result;

  if (!kind) return <p className="text-sm text-charcoal-500">You don&apos;t have permission to add any of the records that can be imported.</p>;

  function reset() {
    setFileName("");
    setHeaders([]);
    setData([]);
    setMapping([]);
    setResult(null);
    setProgress(null);
    setError("");
  }

  async function onFile(file: File | undefined) {
    reset();
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) return setError("That file is bigger than 20 MB. Split it into smaller files.");
    if (/\.(xlsx?|ods|numbers)$/i.test(file.name)) return setError("That is a spreadsheet file, not a CSV. In Excel choose File → Save As → \u201cCSV UTF-8 (Comma delimited)\u201d, then choose that file here.");
    const all = parseCsv(await readText(file));
    if (all.length < 2) return setError("The file needs a heading row and at least one row of data.");
    const [head, ...body] = all;
    if (body.length > MAX_ROWS) return setError(`The file has ${body.length.toLocaleString("en-ZA")} rows; at most ${MAX_ROWS.toLocaleString("en-ZA")} can be imported at once. Split it into smaller files.`);
    setFileName(file.name);
    setHeaders(head);
    setData(body);
    setMapping(guessMapping(kind, head));
  }

  function changeKind(k: Kind) {
    setKindKey(k);
    setResult(null);
    setProgress(null);
    const next = kinds.find((x) => x.key === k);
    if (next && headers.length) setMapping(guessMapping(next, headers));
  }

  async function runImport() {
    setError("");
    setResult(null);
    const total: ImportResult = { created: 0, updated: 0, skipped: 0, failed: 0, problems: [] };
    setProgress({ done: 0, total: rows.length });
    try {
      for (let start = 0; start < rows.length; start += CHUNK) {
        const res = await fetch("/api/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: kind.key, mode, fileName, batchId: total.batchId, firstRow: start + 2, totalRows: rows.length, rows: rows.slice(start, start + CHUNK) }),
        });
        const j = (await res.json().catch(() => null)) as (ImportResult & { error?: string }) | null;
        if (!res.ok || !j) throw new Error(j?.error ?? `The import stopped at row ${start + 2}. Rows before it were imported.`);
        total.batchId = j.batchId;
        total.created += j.created;
        total.updated += j.updated;
        total.skipped += j.skipped;
        total.failed += j.failed;
        total.problems.push(...j.problems);
        setProgress({ done: Math.min(start + CHUNK, rows.length), total: rows.length });
      }
      setResult(total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The import stopped. Rows before it were imported; see the import history below.");
      setResult(total);
    }
    router.refresh();
  }

  const problemsCsv = (problems: ImportProblem[]) => {
    const text = [toCsvLine(["Row", "Problem", ...headers]), ...problems.map((p) => toCsvLine([String(p.row), (p.warning ? "Warning: " : "") + p.message, ...(data[p.row - 2] ?? [])]))].join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fileName.replace(/\.csv$/i, "")}-problems.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const previewFields = kind.fields.filter((f) => mapping.includes(f.key));

  return (
    <div className="space-y-6">
      {/* Step 1: what and which file */}
      <div className="card p-6">
        <h2 className="mb-3 text-lg font-semibold text-charcoal-800">1. What are you importing?</h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {kinds.map((k) => (
            <label key={k.key} className={`cursor-pointer rounded-md border p-3 text-sm ${k.key === kind.key ? "border-kudu-600 bg-kudu-50" : "border-charcoal-200 hover:border-charcoal-400"}`}>
              <input type="radio" name="kind" className="sr-only" checked={k.key === kind.key} onChange={() => changeKind(k.key)} disabled={busy} />
              <div className="font-semibold text-charcoal-800">{k.label}</div>
              <div className="text-xs text-charcoal-500">{k.description}</div>
            </label>
          ))}
        </div>
        <p className="mt-3 text-xs text-charcoal-500">
          Not sure how to lay out the file?{" "}
          <button type="button" className="font-medium text-kudu-700 underline" onClick={() => downloadTemplate(kind)}>
            Download a {kind.label.toLowerCase()} template
          </button>{" "}
          and fill it in. Your own column headings work too: you match them up in the next step.
        </p>

        <h2 className="mt-6 mb-2 text-lg font-semibold text-charcoal-800">2. Choose the CSV file</h2>
        {fileName && <p className="mb-2 text-sm">Chosen: <strong>{fileName}</strong></p>}
        <input type="file" accept=".csv,text/csv,.txt" aria-label="CSV file" className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-charcoal-800 file:px-3 file:py-2 file:text-white" disabled={busy} onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = ""; // so choosing the same file again (after fixing it) is read again
            onFile(f);
          }} />
        <p className="mt-1 text-xs text-charcoal-500">From Excel: File → Save As → &ldquo;CSV UTF-8 (Comma delimited)&rdquo;. From Google Sheets: File → Download → Comma-separated values. Comma, semicolon and tab separated files all work.</p>
        {error && <p className="mt-3 rounded-md bg-kudu-50 p-3 text-sm text-kudu-700" role="alert">{error}</p>}
      </div>

      {headers.length > 0 && !result && (
        <>
          {/* Step 3: match columns */}
          <div className="card p-6">
            <h2 className="mb-1 text-lg font-semibold text-charcoal-800">3. Match your columns</h2>
            <p className="mb-4 text-sm text-charcoal-500">
              <strong>{fileName}</strong>: {data.length.toLocaleString("en-ZA")} row{data.length === 1 ? "" : "s"}. Kudu has guessed what each column is; change any that are wrong, or choose &ldquo;Don&apos;t import&rdquo;. Two columns matched to the same thing are joined (e.g. First name + Surname).
            </p>
            <div className="divide-y divide-charcoal-100 rounded-md border border-charcoal-100">
              {headers.map((h, i) => (
                <div key={i} className="grid gap-2 p-3 text-sm sm:grid-cols-[1fr_1fr_16rem] sm:items-center">
                  <div className="font-medium text-charcoal-800">{h || <em className="text-charcoal-400">Column {i + 1} (no heading)</em>}</div>
                  <div className="truncate text-xs text-charcoal-500" title={data.slice(0, 3).map((r) => r[i] ?? "").join(" · ")}>
                    e.g. {data.slice(0, 3).map((r) => r[i]).filter(Boolean).join(" · ") || "(empty)"}
                  </div>
                  <select aria-label={`Kudu field for column ${h || i + 1}`} className="input" value={mapping[i] ?? ""} disabled={busy} onChange={(e) => setMapping((m) => m.map((v, j) => (j === i ? e.target.value : v)))}>
                    <option value="">Don&apos;t import</option>
                    {kind.fields.map((f) => (
                      <option key={f.key} value={f.key}>
                        {f.label}
                        {f.required ? " *" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            {missing.length > 0 && (
              <p className="mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-900">
                Match a column to <strong>{missing.map((f) => f.label).join(", ")}</strong> before importing.
              </p>
            )}
            <details className="mt-3 text-xs text-charcoal-500">
              <summary className="cursor-pointer">What each field means</summary>
              <ul className="mt-2 space-y-1">
                {kind.fields.map((f) => (
                  <li key={f.key}>
                    <strong>{f.label}</strong>
                    {f.required ? " (required)" : ""}
                    {f.hint ? `: ${f.hint}` : ""}
                  </li>
                ))}
              </ul>
            </details>
          </div>

          {/* Step 4: preview and import */}
          <div className="card p-6">
            <h2 className="mb-1 text-lg font-semibold text-charcoal-800">4. Check and import</h2>
            <p className="mb-3 text-sm text-charcoal-500">The first rows as Kudu will read them:</p>
            {previewFields.length > 0 && (
              <div className="mb-4 overflow-x-auto rounded-md border border-charcoal-100">
                <table className="min-w-full text-left text-xs">
                  <thead className="bg-charcoal-50">
                    <tr>
                      <th className="px-2 py-1.5 font-semibold">Row</th>
                      {previewFields.map((f) => (
                        <th key={f.key} className="px-2 py-1.5 font-semibold whitespace-nowrap">{f.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 5).map((r, i) => (
                      <tr key={i} className="border-t border-charcoal-100">
                        <td className="px-2 py-1.5 text-charcoal-400">{i + 2}</td>
                        {previewFields.map((f) => (
                          <td key={f.key} className="max-w-[16rem] truncate px-2 py-1.5">{r[f.key] ?? ""}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <fieldset className="mb-4 text-sm">
              <legend className="mb-1 font-medium text-charcoal-800">When a row is already in Kudu</legend>
              <p className="mb-2 text-xs text-charcoal-500">{kind.matching}</p>
              <label className="mr-5 inline-flex items-center gap-2">
                <input type="radio" name="mode" checked={mode === "skip"} onChange={() => setMode("skip")} disabled={busy} /> Skip it (leave Kudu as it is)
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="radio" name="mode" checked={mode === "update"} onChange={() => setMode("update")} disabled={busy} /> Update it with the file&apos;s values (blank cells change nothing)
              </label>
            </fieldset>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn-primary" disabled={busy || missing.length > 0 || rows.length === 0} onClick={runImport}>
                {busy ? "Importing…" : `Import ${rows.length.toLocaleString("en-ZA")} row${rows.length === 1 ? "" : "s"}`}
              </button>
              {progress && (
                <div className="flex min-w-[12rem] flex-1 items-center gap-2 text-xs text-charcoal-500" role="status">
                  <div className="h-2 flex-1 overflow-hidden rounded bg-charcoal-100">
                    <div className="h-full bg-kudu-600 transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
                  </div>
                  {progress.done.toLocaleString("en-ZA")} / {progress.total.toLocaleString("en-ZA")}
                </div>
              )}
            </div>
            {kind.key === "customers" && <p className="mt-3 text-xs text-charcoal-500">Workflows are not started for imported customers, so nobody gets a welcome email or task because of an import. Email marketing consent is left as &ldquo;unknown&rdquo;.</p>}
          </div>
        </>
      )}

      {result && (
        <div className="card p-6" role="status">
          <h2 className="mb-2 text-lg font-semibold text-charcoal-800">{error ? "Import stopped" : "Import finished"}</h2>
          <div className="mb-3 flex flex-wrap gap-2 text-sm">
            <span className="rounded bg-emerald-100 px-2 py-1 font-medium text-emerald-900">{result.created} added</span>
            <span className="rounded bg-sky-100 px-2 py-1 font-medium text-sky-900">{result.updated} updated</span>
            <span className="rounded bg-charcoal-100 px-2 py-1 font-medium">{result.skipped} skipped (already in Kudu)</span>
            <span className={`rounded px-2 py-1 font-medium ${result.failed ? "bg-kudu-100 text-kudu-700" : "bg-charcoal-100"}`}>{result.failed} not imported</span>
          </div>
          {result.problems.length > 0 && (
            <>
              <div className="max-h-72 overflow-y-auto rounded-md border border-charcoal-100 text-sm">
                {result.problems.slice(0, 200).map((p, i) => (
                  <div key={i} className="flex gap-3 border-b border-charcoal-100 px-3 py-1.5 last:border-0">
                    <span className="w-16 shrink-0 text-charcoal-400">Row {p.row}</span>
                    <span className={p.warning ? "text-amber-800" : "text-kudu-700"}>{p.message}</span>
                  </div>
                ))}
              </div>
              <button type="button" className="mt-2 text-xs font-medium text-kudu-700 underline" onClick={() => problemsCsv(result.problems)}>
                Download these rows as a CSV to fix and import again
              </button>
            </>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn-outline" onClick={reset}>Import another file</button>
            {kind.key === "customers" || kind.key === "contacts" ? <Link href="/customers" className="btn-outline">Go to customers</Link> : null}
            {kind.key === "stock" ? <Link href="/inventory" className="btn-outline">Go to inventory</Link> : null}
          </div>
        </div>
      )}
    </div>
  );
}
