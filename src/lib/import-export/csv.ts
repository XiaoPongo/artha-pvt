/**
 * Small CSV reader and writer for bank statements and exports. Handles quoted
 * fields, doubled quotes, CR/LF line endings and comma, tab or semicolon
 * delimiters. Dates are read day-first, as Indian bank statements write them.
 */
import { isValidDateKey } from "@/lib/utils/date";

export type CsvRow = string[];
export type CsvDelimiter = "," | "\t" | ";";

/** Picks the delimiter that appears most often outside quotes in the first lines. */
export function detectDelimiter(text: string): CsvDelimiter {
  const sample = text.slice(0, 4000);
  const counts: Record<CsvDelimiter, number> = { ",": 0, "\t": 0, ";": 0 };
  let quoted = false;
  let lines = 0;
  for (let i = 0; i < sample.length && lines < 5; i += 1) {
    const ch = sample[i]!;
    if (ch === '"') {
      if (quoted && sample[i + 1] === '"') i += 1;
      else quoted = !quoted;
    } else if (!quoted) {
      if (ch in counts) counts[ch as CsvDelimiter] += 1;
      else if (ch === "\n") lines += 1;
    }
  }
  if (counts["\t"] > counts[","] && counts["\t"] >= counts[";"]) return "\t";
  if (counts[";"] > counts[","] && counts[";"] > counts["\t"]) return ";";
  return ",";
}

/** Parses CSV text into rows. Blank lines are dropped. */
export function parseCsv(text: string, delimiter: CsvDelimiter = detectDelimiter(text)): CsvRow[] {
  const source = text.replace(/^\uFEFF/, "");
  const rows: CsvRow[] = [];
  let row: CsvRow = [];
  let field = "";
  let quoted = false;
  const pushField = () => {
    row.push(field);
    field = "";
  };
  const pushRow = () => {
    pushField();
    if (row.some((cell) => cell.trim() !== "")) rows.push(row);
    row = [];
  };
  for (let i = 0; i < source.length; ) {
    const ch = source[i]!;
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    // A quote only opens a quoted field at the field's start; elsewhere it is text.
    if (ch === '"' && field === "") {
      quoted = true;
      i += 1;
      continue;
    }
    if (ch === delimiter) {
      pushField();
      i += 1;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && source[i + 1] === "\n") i += 1;
      pushRow();
      i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  if (field !== "" || row.length > 0) pushRow();
  return rows;
}

function escapeCell(value: string, delimiter: CsvDelimiter): string {
  return /[",;\n\r\t]/.test(value) || value.includes(delimiter) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Serialises rows with CRLF line endings, as spreadsheets expect. */
export function toCsv(rows: CsvRow[], delimiter: CsvDelimiter = ","): string {
  return rows.map((row) => row.map((cell) => escapeCell(cell, delimiter)).join(delimiter)).join("\r\n") + "\r\n";
}

/**
 * Reads a money amount as minor units. Accepts "1,234.50", "₹1,234.50",
 * "(1,234.50)" and "1,234.50 DR" as negative, and "500 CR" as positive.
 * Statements are assumed to use two decimal places.
 */
export function parseAmountToMinor(text: string): number | null {
  let value = text.trim();
  if (!value) return null;
  let negative = false;
  if (/^\(.*\)$/.test(value)) {
    negative = true;
    value = value.slice(1, -1);
  }
  if (/\bdr\.?\s*$/i.test(value)) {
    negative = true;
    value = value.replace(/\bdr\.?\s*$/i, "");
  }
  value = value.replace(/\bcr\.?\s*$/i, "");
  value = value.replace(/[₹$€£\s]/g, "").replace(/,(?=\d{3}\b)/g, "");
  const match = /^(-?)(\d+)(?:\.(\d*))?$/.exec(value);
  if (!match) return null;
  const fraction = (match[3] ?? "").padEnd(2, "0").slice(0, 2);
  const minor = Number(match[2]) * 100 + Number(fraction);
  if (!Number.isSafeInteger(minor)) return null;
  return negative || match[1] === "-" ? -minor : minor;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12
};

function buildDateKey(year: string, month: string, day: string): string | null {
  const fullYear = year.length === 2 ? Number(year) + (Number(year) <= 68 ? 2000 : 1900) : Number(year);
  const key = `${String(fullYear).padStart(4, "0")}-${String(Number(month)).padStart(2, "0")}-${String(Number(day)).padStart(2, "0")}`;
  return isValidDateKey(key) ? key : null;
}

/**
 * Reads a statement date as `YYYY-MM-DD`. Supports 02/03/2026, 2-3-2026,
 * 02-Mar-2026, 5 March 2026, Mar 5, 2026 and 2026-03-02. A trailing time is
 * ignored. Day comes first, since that is how Indian statements are written.
 */
export function parseStatementDate(text: string): string | null {
  const value = text.trim();
  if (!value) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(value);
  if (m) return buildDateKey(m[1]!, m[2]!, m[3]!);
  m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\b/.exec(value);
  if (m) return buildDateKey(m[3]!, m[2]!, m[1]!);
  m = /^(\d{1,2})[\-\s]+([A-Za-z]{3,9})[\-\s,]*(\d{2,4})\b/.exec(value);
  if (m) {
    const month = MONTHS[m[2]!.slice(0, 4).toLowerCase()] ?? MONTHS[m[2]!.slice(0, 3).toLowerCase()];
    return month ? buildDateKey(m[3]!, String(month), m[1]!) : null;
  }
  m = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{2,4})\b/.exec(value);
  if (m) {
    const month = MONTHS[m[1]!.slice(0, 4).toLowerCase()] ?? MONTHS[m[1]!.slice(0, 3).toLowerCase()];
    return month ? buildDateKey(m[3]!, String(month), m[2]!) : null;
  }
  return null;
}

/** Reads a time such as "14:31:11" as `HH:mm`. */
export function parseStatementTime(text: string): string | null {
  const m = /^\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(?:[AaPp][Mm])?\b/.exec(text);
  if (!m) return null;
  let hour = Number(m[1]);
  const meridiem = /[Pp][Mm]/.exec(text)?.[0];
  if (meridiem && hour < 12) hour += 12;
  if (hour > 23 || Number(m[2]) > 59) return null;
  return `${String(hour).padStart(2, "0")}:${m[2]}`;
}
