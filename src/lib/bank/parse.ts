// Bank statement files: OFX (all big SA banks offer it, often called "Money" or "Quicken/OFX"),
// QIF, and CSV in whatever layout the bank uses. Pure functions: runs in the browser for the
// preview and again on the server before saving.

export type StatementLine = { date: string; description: string; reference: string; amount: number; balance: number | null; fitId?: string };
export type ParseResult = { format: "OFX" | "QIF" | "CSV"; lines: StatementLine[]; columns?: CsvColumns; headers?: string[]; rows?: string[][]; warnings: string[] };
export type CsvColumns = { date: number; description: number; reference: number; amount: number; debit: number; credit: number; balance: number; dateOrder: "DMY" | "MDY" | "YMD" };

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n: number) => String(n).padStart(2, "0");
const valid = (y: number, m: number, d: number) => y > 1990 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31;

/** A date in any common bank layout as YYYY-MM-DD, or "" if it isn't one. */
export function parseDate(raw: string, order: "DMY" | "MDY" | "YMD" = "DMY"): string {
  const s = raw.trim().replace(/^"|"$/g, "");
  let m = s.match(/^(\d{4})(\d{2})(\d{2})/); // 20261223 or OFX 20261223120000[...]
  if (m && valid(+m[1], +m[2], +m[3])) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m && valid(+m[1], +m[2], +m[3])) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})[-/. ]([A-Za-z]{3})[A-Za-z]*[-/. ,]+(\d{2,4})/); // 23 Dec 2026, 23-Dec-26
  if (m && MONTHS[m[2].toLowerCase()]) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (valid(y, MONTHS[m[2].toLowerCase()], +m[1])) return `${y}-${pad(MONTHS[m[2].toLowerCase()])}-${pad(+m[1])}`;
  }
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const [d, mo] = order === "MDY" ? [+m[2], +m[1]] : [+m[1], +m[2]];
    if (valid(y, mo, d)) return `${y}-${pad(mo)}-${pad(d)}`;
  }
  return "";
}

/** An amount like "1 234.56", "-1,234.56", "1234,56", "R1 234.56", "123.45 Cr", "(50.00)" in cents, or null. */
export function parseAmount(raw: string): number | null {
  let s = raw.trim().replace(/^"|"$/g, "").replace(/\u00a0/g, " ").replace(/^([-+(]?)\s*R\s?/i, "$1");
  if (!s) return null;
  let sign = 1;
  if (/\bdr\b|-$/i.test(s)) sign = -1;
  s = s.replace(/\b(cr|dr)\b/gi, "").trim();
  if (/^\(.*\)$/.test(s)) {
    sign = -1;
    s = s.slice(1, -1);
  }
  if (s.endsWith("-")) s = s.slice(0, -1);
  if (s.startsWith("-")) {
    sign *= -1;
    s = s.slice(1);
  } else if (s.startsWith("+")) s = s.slice(1);
  s = s.replace(/\s/g, "");
  // Decide the decimal mark: the last of , or . followed by 1-2 digits.
  const dec = s.match(/[.,](\d{1,2})$/);
  if (dec) s = s.slice(0, -dec[0].length).replace(/[.,]/g, "") + "." + dec[1];
  else s = s.replace(/[.,]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return sign * Math.round(parseFloat(s) * 100);
}

// ---------- OFX ----------

function ofxTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}>([^<\\r\\n]*)`, "i"));
  return m ? m[1].trim().replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">") : "";
}

function parseOfx(text: string): ParseResult {
  const warnings: string[] = [];
  const lines: StatementLine[] = [];
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  for (const raw of blocks) {
    const b = raw.split(/<\/STMTTRN>/i)[0];
    const date = parseDate(ofxTag(b, "DTPOSTED"), "YMD");
    const amount = parseAmount(ofxTag(b, "TRNAMT"));
    if (!date || amount === null) {
      warnings.push("Skipped a transaction without a date or amount.");
      continue;
    }
    const name = ofxTag(b, "NAME");
    const memo = ofxTag(b, "MEMO");
    lines.push({ date, amount, description: [name, memo && memo !== name ? memo : ""].filter(Boolean).join(" – ") || ofxTag(b, "TRNTYPE"), reference: ofxTag(b, "CHECKNUM") || ofxTag(b, "REFNUM"), balance: null, fitId: ofxTag(b, "FITID") || undefined });
  }
  return { format: "OFX", lines, warnings };
}

// ---------- QIF ----------

function parseQif(text: string): ParseResult {
  const warnings: string[] = [];
  const lines: StatementLine[] = [];
  let cur: Record<string, string> = {};
  for (const row of text.split(/\r?\n/)) {
    if (!row || row.startsWith("!")) continue;
    if (row.startsWith("^")) {
      const date = parseDate(cur.D ?? "");
      const amount = parseAmount(cur.T ?? cur.U ?? "");
      if (date && amount !== null) lines.push({ date, amount, description: [cur.P, cur.M].filter(Boolean).join(" – "), reference: cur.N ?? "", balance: null });
      else if (Object.keys(cur).length) warnings.push("Skipped a transaction without a date or amount.");
      cur = {};
      continue;
    }
    cur[row[0]] = row.slice(1).trim();
  }
  return { format: "QIF", lines, warnings };
}

// ---------- CSV ----------

export function splitCsv(text: string): string[][] {
  const delim = (text.split(/\r?\n/).slice(0, 20).join("\n").match(/;/g)?.length ?? 0) > (text.split(/\r?\n/).slice(0, 20).join("\n").match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim || c === "\t") {
      row.push(cell.trim());
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some((x) => x)) rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell.trim());
  if (row.some((x) => x)) rows.push(row);
  return rows;
}

const find = (headers: string[], words: RegExp) => headers.findIndex((h) => words.test(h.toLowerCase()));

/** Guess which column is which from the header row. -1 = not there. */
export function guessColumns(headers: string[], sample: string[][]): CsvColumns {
  const cols: CsvColumns = {
    date: find(headers, /^(transaction |posting |value |trans\.? )?date$|^date|datum/),
    description: find(headers, /descr|narrat|details|particular|transaction$|payee|beskrywing/),
    reference: find(headers, /ref/),
    amount: find(headers, /^amount|bedrag|^value$/),
    debit: find(headers, /debit|withdraw|money out|paid out/),
    credit: find(headers, /credit|deposit|money in|paid in/),
    balance: find(headers, /balance|saldo/),
    dateOrder: "DMY",
  };
  if (cols.reference === cols.description) cols.reference = -1;
  // US-style dates if any value can only be month/day/year.
  if (cols.date >= 0 && sample.some((r) => /^(\d{1,2})[-/.](\d{1,2})/.test(r[cols.date] ?? "") && +(r[cols.date].match(/^\d{1,2}[-/.](\d{1,2})/)?.[1] ?? 0) > 12)) cols.dateOrder = "MDY";
  return cols;
}

/** Statement lines from CSV rows using a column choice. */
export function csvLines(rows: string[][], cols: CsvColumns): { lines: StatementLine[]; skipped: number } {
  const lines: StatementLine[] = [];
  let skipped = 0;
  for (const r of rows) {
    const date = cols.date >= 0 ? parseDate(r[cols.date] ?? "", cols.dateOrder) : "";
    let amount: number | null = null;
    if (cols.amount >= 0) amount = parseAmount(r[cols.amount] ?? "");
    else {
      const d = cols.debit >= 0 ? parseAmount(r[cols.debit] ?? "") : null;
      const c = cols.credit >= 0 ? parseAmount(r[cols.credit] ?? "") : null;
      if (d !== null || c !== null) amount = (c ? Math.abs(c) : 0) - (d ? Math.abs(d) : 0);
    }
    if (!date || amount === null) {
      skipped++;
      continue;
    }
    lines.push({
      date,
      amount,
      description: (cols.description >= 0 ? r[cols.description] : r.filter((_, i) => i !== cols.date && i !== cols.amount && i !== cols.balance).join(" ")).slice(0, 300) || "(no description)",
      reference: cols.reference >= 0 ? (r[cols.reference] ?? "").slice(0, 80) : "",
      balance: cols.balance >= 0 ? parseAmount(r[cols.balance] ?? "") : null,
    });
  }
  return { lines, skipped };
}

function parseCsv(text: string): ParseResult {
  const all = splitCsv(text);
  // Banks put account details above the table: the header is the first row that names a date column.
  let h = all.slice(0, 25).findIndex((r) => r.some((c) => /date|datum/i.test(c)) && r.length >= 3);
  if (h < 0) h = 0;
  const headers = all[h] ?? [];
  const rows = all.slice(h + 1).filter((r) => r.length >= 2);
  const columns = guessColumns(headers, rows.slice(0, 30));
  const { lines, skipped } = csvLines(rows, columns);
  const warnings = skipped ? [`${skipped} rows without a date or amount were left out (headings, totals, opening balance lines).`] : [];
  return { format: "CSV", lines, columns, headers, rows, warnings };
}

/** Read a statement file of any supported kind. */
export function parseStatement(text: string, fileName = ""): ParseResult {
  const t = text.replace(/^\uFEFF/, "");
  if (/<OFX>|<STMTTRN>/i.test(t) || /\.ofx$|\.qfx$/i.test(fileName)) return parseOfx(t);
  if (/^!Type:/im.test(t) || /\.qif$/i.test(fileName)) return parseQif(t);
  return parseCsv(t);
}

/** Fingerprint for duplicates: the bank's own id when it has one, else date + amount + text, numbered within the file. */
export function lineHashes(lines: StatementLine[]): string[] {
  const seen = new Map<string, number>();
  return lines.map((l) => {
    if (l.fitId) return `id:${l.fitId}`;
    const base = `${l.date}|${l.amount}|${l.description.toLowerCase().replace(/\s+/g, " ").trim()}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return `${base}|${n}`;
  });
}
