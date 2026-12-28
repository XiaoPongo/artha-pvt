/**
 * Bank-statement CSV import. Header columns are mapped to ARTHA's fields with
 * a best guess the user can change, every row becomes a preview entry the user
 * can review, and importing writes each row once: a fingerprint of the row
 * blocks importing the same statement (or an overlapping one) twice.
 */
import type { CurrencyCode, ImportBatch, Transaction } from "@/types/finance";
import { getDb } from "@/lib/db/schema";
import { fingerprint, now, uid } from "@/lib/utils/misc";
import { recordAudit, toTransaction } from "@/lib/transactions/service";
import { transactionInputSchema } from "@/lib/validation/schemas";
import { parseAmountToMinor, parseStatementDate, parseStatementTime, type CsvRow } from "./csv";

/** Column index for each field ARTHA can read; `null` means the file has no such column. */
export interface CsvMapping {
  date: number | null;
  time: number | null;
  description: number | null;
  /** One signed or unsigned amount column. */
  amount: number | null;
  debit: number | null;
  credit: number | null;
  category: number | null;
  merchant: number | null;
  reference: number | null;
}

export const EMPTY_MAPPING: CsvMapping = { date: null, time: null, description: null, amount: null, debit: null, credit: null, category: null, merchant: null, reference: null };

const HEADER_HINTS: Array<[keyof CsvMapping, string[]]> = [
  ["date", ["date", "txn date", "transaction date", "value date", "posted date", "post date", "txndate", "trandate", "dt"]],
  ["time", ["time", "txn time", "transaction time"]],
  ["description", ["description", "narration", "details", "transaction details", "particulars", "particular", "memo", "remarks", "transaction remarks"]],
  ["debit", ["debit", "debit amount", "withdrawal", "withdrawal amt", "withdrawal amount", "withdrawn", "paid out", "paid", "dr", "debit amt"]],
  ["credit", ["credit", "credit amount", "deposit", "deposited", "received", "cr", "credit amt"]],
  ["amount", ["amount", "amt", "transaction amount", "txn amount", "amount inr", "value", "total", "amount(rs)"]],
  ["category", ["category", "spend category", "category name", "txn category"]],
  ["merchant", ["merchant", "payee", "biller", "beneficiary"]],
  ["reference", ["reference", "reference no", "ref", "ref no", "ref number", "utr", "upi ref no", "upi reference no", "cheque no", "instrument no", "serial no", "s no"]]
];

function normaliseHeader(cell: string): string {
  return cell.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Columns that describe a running balance or another date, never an amount to import. */
const NOT_AN_AMOUNT = /balance|available|limit|closing|opening|date|time/;

/** Guesses the mapping from the header row. Later hints only apply to columns still free. */
export function detectCsvColumns(header: string[]): CsvMapping {
  const cells = header.map(normaliseHeader);
  const mapping: CsvMapping = { ...EMPTY_MAPPING };
  const used = new Set<number>();
  for (const [key, hints] of HEADER_HINTS) {
    const candidates = cells.map((cell, index) => ({ cell, index })).filter(({ cell, index }) => !used.has(index) && !(key === "amount" && NOT_AN_AMOUNT.test(cell)));
    const exact = candidates.find(({ cell }) => hints.includes(cell));
    const partial = exact ?? candidates.find(({ cell }) => hints.some((hint) => hint.length > 2 && (cell.startsWith(`${hint} `) || cell.endsWith(` ${hint}`) || cell === hint)));
    if (partial) {
      mapping[key] = partial.index;
      used.add(partial.index);
    }
  }
  return mapping;
}

export interface ImportCandidate {
  /** 1-based line number in the file, counting the header as line 1. */
  line: number;
  date: string | null;
  time: string | null;
  amountMinor: number;
  type: "expense" | "income";
  description: string;
  merchant: string | null;
  reference: string | null;
  /** Empty when the row can be imported. */
  issues: string[];
}

export interface CandidateOptions {
  /** True when a single amount column is signed (negative = money out). */
  signedAmount: boolean;
  /** Used when the amount column is unsigned. */
  defaultType: "expense" | "income";
}

const cell = (row: CsvRow, index: number | null): string => (index === null ? "" : (row[index] ?? "").trim());

/**
 * Turns statement rows (without the header) into preview entries. Rows with
 * an unreadable date or no amount are kept with an explanation so the user
 * can see why they will be skipped.
 */
export function buildImportCandidates(rows: CsvRow[], mapping: CsvMapping, opts: CandidateOptions): ImportCandidate[] {
  return rows.map((row, index) => {
    const issues: string[] = [];
    const date = parseStatementDate(cell(row, mapping.date));
    if (!date) issues.push("No readable date");
    const time = mapping.time === null ? null : parseStatementTime(cell(row, mapping.time));

    const debit = mapping.debit === null ? null : parseAmountToMinor(cell(row, mapping.debit));
    const credit = mapping.credit === null ? null : parseAmountToMinor(cell(row, mapping.credit));
    const single = mapping.amount === null ? null : parseAmountToMinor(cell(row, mapping.amount));

    let amountMinor: number | null = null;
    let type: ImportCandidate["type"] = opts.defaultType;
    if (debit !== null && credit !== null) {
      if (debit !== 0) {
        amountMinor = Math.abs(debit);
        type = "expense";
      } else if (credit !== 0) {
        amountMinor = Math.abs(credit);
        type = "income";
      }
    } else if (debit !== null && debit !== 0) {
      amountMinor = Math.abs(debit);
      type = "expense";
    } else if (credit !== null && credit !== 0) {
      amountMinor = Math.abs(credit);
      type = "income";
    } else if (single !== null && single !== 0) {
      amountMinor = Math.abs(single);
      type = opts.signedAmount ? (single < 0 ? "expense" : "income") : opts.defaultType;
    } else if (single === 0 || debit === 0 || credit === 0) {
      issues.push("Amount is zero");
    }
    if (amountMinor === null && !issues.includes("Amount is zero")) issues.push("No readable amount");

    const description = cell(row, mapping.description) || cell(row, mapping.merchant) || cell(row, mapping.reference) || "";
    if (!description) issues.push("No description");

    return {
      line: index + 2,
      date,
      time,
      amountMinor: amountMinor ?? 0,
      type,
      description: description.slice(0, 200),
      merchant: cell(row, mapping.merchant) || null,
      reference: cell(row, mapping.reference) || null,
      issues
    };
  });
}

export interface ImportOutcome {
  ok: boolean;
  error?: string;
  batchId: string | null;
  created: number;
  /** Rows that failed validation and were not written. */
  skipped: number;
  /** Rows already in the ledger from an earlier import or entry. */
  duplicates: number;
}

function dedupeKeyOf(candidate: Pick<ImportCandidate, "date" | "type" | "amountMinor" | "description">): string {
  const description = candidate.description.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return `import|${fingerprint([candidate.date, candidate.type, candidate.amountMinor, description].join("|"))}`;
}

/**
 * Writes every valid candidate to the ledger as part of one import batch.
 * Rows whose fingerprint is already in the ledger are skipped. The whole
 * batch (rows + batch record + audit) is one transaction: a failed import
 * writes nothing, and the duplicate scan runs inside it so concurrent
 * imports cannot write the same row twice.
 */
export async function importCandidates(candidates: ImportCandidate[], opts: { fileName: string; accountId: string; currency: CurrencyCode }): Promise<ImportOutcome> {
  const db = getDb();
  const account = await db.accounts.get(opts.accountId);
  if (!account || account.archived) return { ok: false, error: "Pick an active account", batchId: null, created: 0, skipped: 0, duplicates: 0 };
  // The imported rows carry one currency; the account must use the same one
  // or the ledger would mix paise with cents.
  if (account.currency !== opts.currency) return { ok: false, error: `This account is in ${account.currency}; the file was read as ${opts.currency}`, batchId: null, created: 0, skipped: 0, duplicates: 0 };

  const stamp = now();
  const batchId = uid("imp");
  let skipped = 0;
  let duplicates = 0;
  let created = 0;

  await db.transaction("rw", [db.transactions, db.importBatches, db.accounts, db.goals, db.bills, db.recurringSeries, db.audit], async () => {
    // Rebuilt inside the transaction: rows added by a concurrent import
    // that committed before this one are seen here.
    const existing = new Set((await db.transactions.toArray()).map((tx) => tx.dedupeKey).filter((key): key is string => key !== null));
    const rows: Transaction[] = [];
    for (const candidate of candidates) {
      if (candidate.issues.length > 0) {
        skipped += 1;
        continue;
      }
      const dedupeKey = dedupeKeyOf(candidate);
      if (existing.has(dedupeKey)) {
        duplicates += 1;
        continue;
      }
      const parsed = transactionInputSchema.safeParse({
        amountMinor: candidate.amountMinor,
        currency: opts.currency,
        type: candidate.type,
        categoryId: null,
        description: candidate.description,
        date: candidate.date,
        time: candidate.time,
        accountId: opts.accountId,
        note: candidate.reference ? `Ref: ${candidate.reference}` : null,
        merchant: candidate.merchant,
        source: "import",
        importId: batchId,
        dedupeKey
      });
      if (!parsed.success) {
        skipped += 1;
        continue;
      }
      rows.push(toTransaction(parsed.data, uid("tx"), stamp));
      existing.add(dedupeKey);
    }
    if (rows.length === 0) return;

    const batch: ImportBatch = { id: batchId, fileName: opts.fileName, source: "csv", importedAt: stamp, count: rows.length };
    await db.transactions.bulkAdd(rows);
    await db.importBatches.add(batch);
    await recordAudit("create", "import_batch", batchId, null, { ...batch, skipped, duplicates }, "import");
    created = rows.length;
  });
  return { ok: true, batchId: created > 0 ? batchId : null, created, skipped, duplicates };
}

export async function listImportBatches(): Promise<ImportBatch[]> {
  return getDb()
    .importBatches.orderBy("importedAt")
    .reverse()
    .toArray();
}

/** Removes an import and every transaction it created (including splits and
 * any payment records that point at those rows), all in one transaction. */
export async function removeImportBatch(batchId: string): Promise<number> {
  const db = getDb();
  const batch = await db.importBatches.get(batchId);
  if (!batch) return 0;
  let removed = 0;
  await db.transaction("rw", [db.transactions, db.billPayments, db.importBatches, db.audit], async () => {
    const imported = await db.transactions.where("importId").equals(batchId).primaryKeys();
    const children = await db.transactions.where("parentId").anyOf(imported).primaryKeys();
    const ids = [...imported, ...children];
    await db.transactions.bulkDelete(ids);
    await db.billPayments.where("transactionId").anyOf(ids).delete();
    await db.importBatches.delete(batchId);
    removed = ids.length;
    await recordAudit("delete", "import_batch", batchId, batch, { removed }, "system");
  });
  return removed;
}
