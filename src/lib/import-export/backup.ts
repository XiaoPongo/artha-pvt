/**
 * Backups and exports.
 *
 * A backup is one JSON file with every table that stores the user's financial
 * data plus the preferences needed to read it. It never contains the app-lock
 * credentials, the conversation history or the AI model. A file is validated
 * in full before anything is written, so a damaged or foreign file cannot put
 * partial or malformed rows into the ledger.
 */
import type { Account, BillPayment, CurrencyCode, Transaction, ValuationEntry } from "@/types/finance";
import { z } from "zod";
import { getDb } from "@/lib/db/schema";
import { getSettings, updateSettings } from "@/lib/db/settings";
import { categoryById, subcategoryById } from "@/config/categories";
import { currencyInfo } from "@/config/currencies";
import { toTransaction, recordAudit } from "@/lib/transactions/service";
import { normaliseAccount, normaliseBill, normaliseBudget, normaliseGoal, normaliseRecurring } from "@/lib/finance/repos";
import { uid, now } from "@/lib/utils/misc";
import { isValidDateKey } from "@/lib/utils/date";
import { BACKUP_FORMAT, BACKUP_VERSION, backupFileSchema, billInputSchema, budgetInputSchema, goalInputSchema, recurringInputSchema, accountInputSchema, transactionInputSchema, settingsPatchSchema, minorNonNegativeSchema, minorSchema, type BackupFile, type SettingsPatch } from "@/lib/validation/schemas";
import { toCsv } from "./csv";

export interface BackupCounts {
  accounts: number;
  valuations: number;
  transactions: number;
  recurringSeries: number;
  budgets: number;
  goals: number;
  bills: number;
  billPayments: number;
}

const EMPTY_COUNTS: BackupCounts = { accounts: 0, valuations: 0, transactions: 0, recurringSeries: 0, budgets: 0, goals: 0, bills: 0, billPayments: 0 };

const valuationRowSchema = z.object({
  id: z.string().min(1),
  accountId: z.string().min(1),
  date: z.string().refine(isValidDateKey, "Invalid date"),
  valueMinor: minorNonNegativeSchema,
  note: z.string().nullable().optional(),
  createdAt: z.number().optional()
});

const billPaymentRowSchema = z.object({
  id: z.string().min(1),
  billId: z.string().min(1),
  transactionId: z.string().min(1),
  dueDate: z.string().refine(isValidDateKey, "Invalid date"),
  paidOn: z.string().refine(isValidDateKey, "Invalid date"),
  amountMinor: minorSchema
});

/** Preferences that travel with a backup. Lock credentials and device state stay on the device. */
const PORTABLE_SETTINGS = ["country", "baseCurrency", "locale", "fyStartMonth", "paydayDay", "monthlyIncomeMinor"] as const satisfies ReadonlyArray<keyof SettingsPatch>;

export function publicSettings(settings: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of PORTABLE_SETTINGS) if (settings[key] !== undefined) out[key] = settings[key];
  return out;
}

export async function buildBackup(): Promise<BackupFile> {
  const db = getDb();
  const [settings, accounts, valuations, transactions, recurringSeries, budgets, goals, bills, billPayments] = await Promise.all([
    getSettings(),
    db.accounts.toArray(),
    db.valuations.toArray(),
    db.transactions.toArray(),
    db.recurringSeries.toArray(),
    db.budgets.toArray(),
    db.goals.toArray(),
    db.bills.toArray(),
    db.billPayments.toArray()
  ]);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: publicSettings({ ...settings }),
    data: {
      accounts: accounts as unknown as Record<string, unknown>[],
      valuations: valuations as unknown as Record<string, unknown>[],
      transactions: transactions as unknown as Record<string, unknown>[],
      recurringSeries: recurringSeries as unknown as Record<string, unknown>[],
      budgets: budgets as unknown as Record<string, unknown>[],
      goals: goals as unknown as Record<string, unknown>[],
      bills: bills as unknown as Record<string, unknown>[],
      billPayments: billPayments as unknown as Record<string, unknown>[]
    }
  };
}

export interface BackupValidation {
  ok: boolean;
  exportedAt: string | null;
  counts: BackupCounts;
  /** Human-readable reasons the file was rejected (capped at 25). */
  issues: string[];
}

const MAX_ISSUES = 25;

function validRows<T>(name: string, rows: unknown[], schema: z.ZodType<T>, issues: string[]): Array<{ row: Record<string, unknown>; data: T }> {
  const out: Array<{ row: Record<string, unknown>; data: T }> = [];
  rows.forEach((row, index) => {
    const parsed = schema.safeParse(row);
    if (parsed.success && typeof (row as { id?: unknown }).id === "string" && (row as { id: string }).id.length > 0) {
      out.push({ row: row as Record<string, unknown>, data: parsed.data });
    } else if (issues.length < MAX_ISSUES) {
      const reason = parsed.success ? "missing id" : parsed.error.issues.map((issue) => issue.message).join("; ");
      issues.push(`${name} row ${index + 1}: ${reason}`);
    }
  });
  return out;
}

/** Checks the file's shape, every row and the references between rows. Nothing is written. */
export function validateBackup(input: unknown): BackupValidation {
  const issues: string[] = [];
  const shape = backupFileSchema.safeParse(input);
  if (!shape.success) return { ok: false, exportedAt: null, counts: { ...EMPTY_COUNTS }, issues: ["Not an ARTHA backup file"] };
  const file = shape.data;

  const accounts = validRows("Account", file.data.accounts, accountInputSchema, issues);
  const transactions = validRows("Transaction", file.data.transactions, transactionInputSchema, issues);
  const valuations = validRows("Valuation", file.data.valuations, valuationRowSchema, issues);
  const budgets = validRows("Budget", file.data.budgets, budgetInputSchema, issues);
  const goals = validRows("Goal", file.data.goals, goalInputSchema, issues);
  const bills = validRows("Bill", file.data.bills, billInputSchema, issues);
  const recurring = validRows("Recurring", file.data.recurringSeries, recurringInputSchema, issues);
  const payments = validRows("Bill payment", file.data.billPayments, billPaymentRowSchema, issues);

  const accountIds = new Set(accounts.map((a) => a.row.id));
  const accountCurrency = new Map(accounts.map((a) => [a.row.id as string, a.data.currency]));
  const transactionIds = new Set(transactions.map((t) => t.row.id));
  const billIds = new Set(bills.map((b) => b.row.id));
  const goalIds = new Set(goals.map((g) => g.row.id));
  const seriesIds = new Set(recurring.map((r) => r.row.id));
  const note = (message: string) => {
    if (issues.length < MAX_ISSUES) issues.push(message);
  };
  transactions.forEach((t, index) => {
    if (!accountIds.has(t.data.accountId)) note(`Transaction row ${index + 1}: account does not exist in the backup`);
    else if (accountCurrency.get(t.data.accountId) !== t.data.currency) note(`Transaction row ${index + 1}: account uses a different currency than the entry`);
    if (t.data.counterAccountId) {
      if (!accountIds.has(t.data.counterAccountId)) note(`Transaction row ${index + 1}: counter account does not exist in the backup`);
      else if (accountCurrency.get(t.data.counterAccountId) !== t.data.currency) note(`Transaction row ${index + 1}: counter account uses a different currency than the entry`);
    }
    if (t.data.parentId && !transactionIds.has(t.data.parentId)) note(`Transaction row ${index + 1}: split parent is missing`);
    if (t.data.goalId && !goalIds.has(t.data.goalId)) note(`Transaction row ${index + 1}: goal does not exist in the backup`);
    if (t.data.billId && !billIds.has(t.data.billId)) note(`Transaction row ${index + 1}: bill does not exist in the backup`);
    if (t.data.seriesId && !seriesIds.has(t.data.seriesId)) note(`Transaction row ${index + 1}: recurring series does not exist in the backup`);
  });
  // Split integrity: the parts must add up to exactly the parent amount.
  const childTotals = new Map<string, number>();
  transactions.forEach((t) => {
    if (t.data.parentId) childTotals.set(t.data.parentId, (childTotals.get(t.data.parentId) ?? 0) + t.data.amountMinor);
  });
  for (const [parentId, total] of childTotals) {
    const parent = transactions.find((t) => (t.row.id as string) === parentId);
    if (parent && parent.data.amountMinor !== total) note(`A split in the backup adds up to ${total} but its parent is ${parent.data.amountMinor}`);
  }
  valuations.forEach((v, index) => {
    if (!accountIds.has(v.data.accountId)) note(`Valuation row ${index + 1}: account does not exist in the backup`);
  });
  payments.forEach((p, index) => {
    if (!billIds.has(p.data.billId) || !transactionIds.has(p.data.transactionId)) note(`Bill payment row ${index + 1}: bill or transaction is missing`);
    else {
      // A payment record mirrors the transaction it was created with.
      const paid = transactions.find((t) => (t.row.id as string) === p.data.transactionId);
      if (paid && paid.data.amountMinor !== p.data.amountMinor) note(`Bill payment row ${index + 1}: amount does not match its transaction`);
    }
  });
  bills.forEach((b, index) => {
    if (!accountIds.has(b.data.accountId)) note(`Bill row ${index + 1}: account does not exist in the backup`);
    else if (accountCurrency.get(b.data.accountId) !== b.data.currency) note(`Bill row ${index + 1}: account uses a different currency than the bill`);
  });
  recurring.forEach((r, index) => {
    if (!accountIds.has(r.data.accountId)) note(`Recurring row ${index + 1}: account does not exist in the backup`);
    else if (accountCurrency.get(r.data.accountId) !== r.data.currency) note(`Recurring row ${index + 1}: account uses a different currency than the series`);
    if (r.data.counterAccountId && !accountIds.has(r.data.counterAccountId)) note(`Recurring row ${index + 1}: counter account does not exist in the backup`);
  });
  goals.forEach((g, index) => {
    if (g.data.accountId && !accountIds.has(g.data.accountId)) note(`Goal row ${index + 1}: linked account does not exist in the backup`);
    else if (g.data.accountId && accountCurrency.get(g.data.accountId) !== g.data.currency) note(`Goal row ${index + 1}: linked account uses a different currency than the goal`);
  });

  return {
    ok: issues.length === 0,
    exportedAt: file.exportedAt,
    counts: {
      accounts: accounts.length,
      valuations: valuations.length,
      transactions: transactions.length,
      recurringSeries: recurring.length,
      budgets: budgets.length,
      goals: goals.length,
      bills: bills.length,
      billPayments: payments.length
    },
    issues
  };
}

export interface RestoreResult {
  ok: boolean;
  issues: string[];
  restored: BackupCounts;
  /** Rows left out in merge mode because their id already exists. */
  skipped: number;
}

/**
 * Restores a validated backup. "replace" empties the financial tables first;
 * "merge" adds only rows whose id is not present yet. Split children are
 * written after their parents so integrity checks pass immediately.
 */
export async function restoreBackup(input: unknown, opts: { mode: "replace" | "merge" }): Promise<RestoreResult> {
  const validation = validateBackup(input);
  if (!validation.ok) return { ok: false, issues: validation.issues, restored: { ...EMPTY_COUNTS }, skipped: 0 };
  const file = backupFileSchema.parse(input);
  const rows = <T>(table: Record<string, unknown>[], schema: z.ZodType<T>) => validRows("", table, schema, []).map((entry) => ({ row: entry.row, data: entry.data }));

  const db = getDb();
  const stamp = now();
  const restored: BackupCounts = { ...EMPTY_COUNTS };
  let skipped = 0;
  const settingsPatch = settingsPatchSchema.safeParse(file.settings);

  await db.transaction(
    "rw",
    [
      db.accounts,
      db.valuations,
      db.transactions,
      db.recurringSeries,
      db.budgets,
      db.goals,
      db.bills,
      db.billPayments,
      db.importBatches,
      db.audit
    ],
    async () => {
      if (opts.mode === "replace") {
        await Promise.all([db.accounts.clear(), db.valuations.clear(), db.transactions.clear(), db.recurringSeries.clear(), db.budgets.clear(), db.goals.clear(), db.bills.clear(), db.billPayments.clear(), db.importBatches.clear()]);
      }
      const has = async (table: { get(id: string): Promise<unknown> }, id: string) => (await table.get(id)) !== undefined;

      const accounts = rows(file.data.accounts, accountInputSchema);
      const freshAccounts: Account[] = [];
      for (const entry of accounts) {
        if (opts.mode === "merge" && (await has(db.accounts, entry.row.id as string))) {
          skipped += 1;
          continue;
        }
        freshAccounts.push(normaliseAccount(entry.data, entry.row.id as string, null));
      }
      if (freshAccounts.length) await db.accounts.bulkAdd(freshAccounts);
      restored.accounts = freshAccounts.length;

      const existingKeys = new Set((await db.transactions.toArray()).map((tx) => tx.dedupeKey));
      const transactions = rows(file.data.transactions, transactionInputSchema);
      const parentsFirst = (a: { data: { parentId?: string | null } }, b: { data: { parentId?: string | null } }) => (a.data.parentId ? 1 : 0) - (b.data.parentId ? 1 : 0);
      const ordered = [...transactions].sort(parentsFirst);
      const freshTransactions: Transaction[] = [];
      for (const entry of ordered) {
        const id = entry.row.id as string;
        const dedupeKey = entry.data.dedupeKey ?? null;
        if (opts.mode === "merge" && ((await has(db.transactions, id)) || (dedupeKey !== null && existingKeys.has(dedupeKey)))) {
          skipped += 1;
          continue;
        }
        freshTransactions.push(toTransaction(entry.data, id, typeof entry.row.createdAt === "number" ? entry.row.createdAt : stamp));
        if (dedupeKey !== null) existingKeys.add(dedupeKey);
      }
      if (freshTransactions.length) await db.transactions.bulkAdd(freshTransactions);
      restored.transactions = freshTransactions.length;

      const simple = async <T extends { id: string }>(name: "valuations" | "recurringSeries" | "budgets" | "goals" | "bills" | "billPayments", items: T[]) => {
        const table = db.table(name);
        const fresh: T[] = [];
        for (const item of items) {
          if (opts.mode === "merge" && (await table.get(item.id)) !== undefined) {
            skipped += 1;
            continue;
          }
          fresh.push(item);
        }
        if (fresh.length) await table.bulkAdd(fresh);
        return fresh.length;
      };

      const valuations: ValuationEntry[] = rows(file.data.valuations, valuationRowSchema).map((entry) => ({
        id: entry.row.id as string,
        accountId: entry.data.accountId,
        date: entry.data.date,
        valueMinor: entry.data.valueMinor,
        note: entry.data.note ?? null,
        createdAt: typeof entry.row.createdAt === "number" ? entry.row.createdAt : stamp
      }));
      restored.valuations = await simple("valuations", valuations);

      restored.recurringSeries = await simple("recurringSeries", rows(file.data.recurringSeries, recurringInputSchema).map((entry) => normaliseRecurring(entry.data, entry.row.id as string, null)));
      restored.budgets = await simple("budgets", rows(file.data.budgets, budgetInputSchema).map((entry) => normaliseBudget(entry.data, entry.row.id as string, null)));
      restored.goals = await simple("goals", rows(file.data.goals, goalInputSchema).map((entry) => normaliseGoal(entry.data, entry.row.id as string, null)));
      restored.bills = await simple("bills", rows(file.data.bills, billInputSchema).map((entry) => normaliseBill(entry.data, entry.row.id as string, null)));

      const payments: BillPayment[] = rows(file.data.billPayments, billPaymentRowSchema).map((entry) => ({
        id: entry.row.id as string,
        billId: entry.data.billId,
        transactionId: entry.data.transactionId,
        dueDate: entry.data.dueDate,
        paidOn: entry.data.paidOn,
        amountMinor: entry.data.amountMinor
      }));
      restored.billPayments = await simple("billPayments", payments);

      await recordAudit("restore", "backup", uid("backup"), null, { mode: opts.mode, restored }, "system");
    }
  );

  if (settingsPatch.success) await updateSettings(settingsPatch.data);
  return { ok: true, issues: [], restored, skipped };
}

/** Removes every financial row, conversation and import batch. Used by "Delete my data". */
export async function deleteAllData(): Promise<void> {
  const db = getDb();
  await db.transaction(
    "rw",
    [db.accounts, db.valuations, db.transactions, db.recurringSeries, db.budgets, db.goals, db.bills, db.billPayments, db.importBatches, db.conversations, db.messages, db.audit],
    async () => {
      await Promise.all([
        db.accounts.clear(),
        db.valuations.clear(),
        db.transactions.clear(),
        db.recurringSeries.clear(),
        db.budgets.clear(),
        db.goals.clear(),
        db.bills.clear(),
        db.billPayments.clear(),
        db.importBatches.clear(),
        db.conversations.clear(),
        db.messages.clear(),
        db.audit.clear()
      ]);
      await recordAudit("purge", "backup", uid("purge"), null, { scope: "all" }, "system");
    }
  );
}

/* ------------------------------------------------------------------ */
/* Exports                                                             */
/* ------------------------------------------------------------------ */

export const TRANSACTION_EXPORT_COLUMNS = ["date", "time", "type", "amount", "amount_minor", "currency", "account", "counter_account", "category", "subcategory", "merchant", "description", "tags", "note", "source"] as const;

const typeLabel = (type: Transaction["type"]): string => type.replace(/_/g, " ");

function categoryLabel(id: string | null): string {
  return id ? (categoryById(id)?.label ?? id) : "";
}

function subcategoryLabel(categoryId: string | null, subcategoryId: string | null): string {
  if (!subcategoryId) return "";
  const found = subcategoryById(subcategoryId);
  return found && found.parent.id === categoryId ? found.sub.label : subcategoryId;
}

/** Exact major-unit string for any currency's minor digits (JPY has none). */
function majorString(minor: number, currency: CurrencyCode): string {
  const digits = currencyInfo(currency).minorDigits;
  if (digits === 0) return String(minor);
  return `${Math.trunc(minor / 10 ** digits)}.${String(Math.abs(minor) % 10 ** digits).padStart(digits, "0")}`;
}

/** Lossless CSV: amounts appear both in major units and in minor units, dates as YYYY-MM-DD. */
export function transactionsToCsv(txs: Transaction[], accounts: Pick<Account, "id" | "name">[]): string {
  const nameOf = new Map(accounts.map((a) => [a.id, a.name]));
  const body = [...txs]
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1))
    .map((tx) => [
      tx.date,
      tx.time ?? "",
      typeLabel(tx.type),
      majorString(tx.amountMinor, tx.currency),
      String(tx.amountMinor),
      tx.currency,
      nameOf.get(tx.accountId) ?? tx.accountId,
      tx.counterAccountId ? (nameOf.get(tx.counterAccountId) ?? tx.counterAccountId) : "",
      categoryLabel(tx.categoryId),
      subcategoryLabel(tx.categoryId, tx.subcategoryId),
      tx.merchant ?? "",
      tx.description,
      tx.tags.join("; "),
      tx.note ?? "",
      tx.source
    ]);
  return toCsv([["date", "time", "type", "amount", "amount_minor", "currency", "account", "counter_account", "category", "subcategory", "merchant", "description", "tags", "note", "source"], ...body]);
}

export interface TransactionExportRow {
  id: string;
  date: string;
  time: string | null;
  type: Transaction["type"];
  /** Rupees. */
  amount: number;
  /** Paise, the exact stored value. */
  amount_minor: number;
  currency: CurrencyCode;
  account: string;
  counter_account: string | null;
  category: string | null;
  subcategory: string | null;
  merchant: string | null;
  description: string;
  tags: string[];
  note: string | null;
  source: Transaction["source"];
}

export function transactionsToJson(txs: Transaction[], accounts: Pick<Account, "id" | "name">[]) {
  const nameOf = new Map(accounts.map((a) => [a.id, a.name]));
  const rows: TransactionExportRow[] = [...txs]
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1))
    .map((tx) => ({
      id: tx.id,
      date: tx.date,
      time: tx.time,
      type: tx.type,
      amount: Number(majorString(tx.amountMinor, tx.currency)),
      amount_minor: tx.amountMinor,
      currency: tx.currency,
      account: nameOf.get(tx.accountId) ?? tx.accountId,
      counter_account: tx.counterAccountId ? (nameOf.get(tx.counterAccountId) ?? tx.counterAccountId) : null,
      category: categoryLabel(tx.categoryId) || null,
      subcategory: subcategoryLabel(tx.categoryId, tx.subcategoryId) || null,
      merchant: tx.merchant,
      description: tx.description,
      tags: tx.tags,
      note: tx.note,
      source: tx.source
    }));
  return { format: "artha-transactions", version: 1, exportedAt: new Date().toISOString(), count: rows.length, transactions: rows };
}

/** CSV for report tables (category breakdown, monthly summaries and so on). */
export function tableToCsv(header: string[], rows: Array<Array<string | number | null>>): string {
  return toCsv([header, ...rows.map((row) => row.map((value) => (value === null ? "" : String(value))))]);
}

/** Saves a text file in the browser. No data leaves the device. */
export function downloadText(fileName: string, content: string, mime = "text/plain"): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadJson(fileName: string, value: unknown): void {
  downloadText(fileName, JSON.stringify(value, null, 2), "application/json");
}
