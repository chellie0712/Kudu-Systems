// Reading CSV files as Excel, Google Sheets and other systems save them: comma, semicolon
// (Excel in South Africa often uses ;) or tab separated, quoted fields with commas and line
// breaks inside, doubled quotes, Windows line endings and a byte-order mark. Used in the browser.

/** Picks the separator that splits the header line into the most columns, outside quotes. */
export function detectDelimiter(text: string): string {
  const firstLine = firstRecord(text);
  let best = ",";
  let bestCount = 0;
  for (const d of [",", ";", "\t", "|"]) {
    let n = 0;
    let quoted = false;
    for (const ch of firstLine) {
      if (ch === '"') quoted = !quoted;
      else if (ch === d && !quoted) n++;
    }
    if (n > bestCount) {
      best = d;
      bestCount = n;
    }
  }
  return best;
}

function firstRecord(text: string): string {
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    else if ((ch === "\n" || ch === "\r") && !quoted) return text.slice(0, i);
  }
  return text;
}

/** Splits CSV text into rows of cells. Blank lines are dropped; cells are trimmed. */
export function parseCsv(input: string, delimiter = detectDelimiter(input.replace(/^\uFEFF/, ""))): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell.trim());
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c !== "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (ch === delimiter) endCell();
    else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      endRow();
    } else if (ch === "\n") endRow();
    else cell += ch;
  }
  if (cell !== "" || row.length) endRow();
  return rows;
}

/** One CSV line, quoting cells that need it. */
export function toCsvLine(cells: string[]): string {
  return cells.map((c) => (/[",\r\n;]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",");
}

/** A header or alias reduced to letters and digits, for matching "E-mail address" to "email address". */
export const normaliseHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");
