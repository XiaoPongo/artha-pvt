/**
 * Transaction service: the only code path that writes to the ledger.
 *
 * Every write is validated with Zod, checked for duplicates, wrapped in a
 * Dexie transaction and recorded in the local audit log. The companion and
 * the importers call these same functions; they never write rows directly.
 *
 * Atomicity rules:
 * - A transaction row is always written inside a Dexie `rw` transaction,
 *   together with its audit entry.
 * - `createSplit` writes the parent and all of its parts in ONE transaction:
 *   if any part fails, nothing is written.
 * - Callers that need to combine a ledger row with related records (bill
 *   payments, import batches) use `insertTransactionIn`, which must run
 *   inside the caller's transaction, so everything commits or aborts together.
 *
 * Integrity rules (enforced here, not only in the UI):
 * - The account and every referenced account must exist.
 * - goal / bill / series / parent references must exist.
 * - Split children may only have their categories and labels edited; the
 *   parent owns amount, date and accounts, and deleting any part deletes the
 *   whole family, so a split can never be left half-written.
 */
import type { Account, AuditAction, Transaction, TxSource } from "@/types/finance";
import { getDb } from "@/lib/db/schema";
import { allocate } from "@/lib/finance/money";
import { detectDuplicates, makeDedupeKey, type DuplicateMatch } from "@/lib/finance/ledger";
import { transactionInputSchema, type TransactionInput } from "@/lib/validation/schemas";
import { now, uid } from "@/lib/utils/misc";

export type WriteResult =
  | { ok: true; id: string; duplicates: DuplicateMatch[] }
  | { ok: false; id: null; error: string; issues: string[]; duplicates: DuplicateMatch[] };

function validationIssues(error: unknown): string[] {
  const issues = (error as { issues?: Array<{ path: PropertyKey[]; message: string }> }).issues;
  if (!Array.isArray(issues)) return ["Invalid input"];
  return issues.map((i) => `${i.path.map(String).join(".") || "input"}: ${i.message}`);
}

let lastAuditAt = 0;

/**
 * Append-only local audit log. Timestamps are kept strictly increasing even
 * for writes inside the same millisecond so the log always reads in order.
 */
export async function recordAudit(action: AuditAction, entity: string, entityId: string, before: unknown, after: unknown, source: TxSource | "system"): Promise<void> {
  const at = Math.max(now(), lastAuditAt + 1);
  lastAuditAt = at;
  await getDb().audit.add({ id: uid("audit"), at, action, entity, entityId, source, before, after });
}

/** Turn optional schema fields into the explicit `null` / `[]` the ledger stores. */
export function toTransaction(input: TransactionInput, id: string, stamp: number): Transaction {
  return {
    id,
    amountMinor: input.amountMinor,
    currency: input.currency,
    type: input.type,
    categoryId: input.categoryId ?? null,
    subcategoryId: input.subcategoryId ?? null,
    merchant: input.merchant ?? null,
    description: input.description,
    date: input.date,
    time: input.time ?? null,
    accountId: input.accountId,
    counterAccountId: input.counterAccountId ?? null,
    direction: input.direction ?? null,
    tags: input.tags ?? [],
    allocation: input.allocation ?? null,
    note: input.note ?? null,
    parentId: input.parentId ?? null,
    seriesId: input.seriesId ?? null,
    billId: input.billId ?? null,
    goalId: input.goalId ?? null,
    importId: input.importId ?? null,
    source: input.source,
    dedupeKey: input.dedupeKey ?? null,
    createdAt: stamp,
    updatedAt: stamp
  };
}

function baseDedupeKey(input: TransactionInput): string | null {
  return input.dedupeKey ?? makeDedupeKey(input);
}

type ArthaDb = ReturnType<typeof getDb>;

/**
 * Referential checks shared by creation and update. The account must exist
 * and be active; every referenced account, goal, bill, series and split
 * parent must exist, and both accounts must use the transaction's currency
 * (a ledger cannot mix paise with cents). Returns a human-readable error or
 * null.
 */
async function validateRefs(db: ArthaDb, input: TransactionInput): Promise<string | null> {
  const account = await db.accounts.get(input.accountId);
  if (!account) return "Pick an account that exists";
  if (account.archived) return "Pick an active account";
  if (account.currency !== input.currency) return `This account is in ${account.currency}; the entry is in ${input.currency}`;
  if (input.counterAccountId) {
    const counter = await db.accounts.get(input.counterAccountId);
    if (!counter) return "The other account in this entry does not exist";
    if (counter.archived) return "The other account in this entry is archived";
    if (counter.currency !== input.currency) return `The other account is in ${counter.currency}; the entry is in ${input.currency}`;
  }
  if (input.goalId) {
    const goal = await db.goals.get(input.goalId);
    if (!goal) return "This goal does not exist";
    if (goal.archived) return "This goal is archived";
  }
  if (input.billId && !(await db.bills.get(input.billId))) return "This bill does not exist";
  if (input.seriesId && !(await db.recurringSeries.get(input.seriesId))) return "This recurring series does not exist";
  if (input.parentId && !(await db.transactions.get(input.parentId))) return "The split parent does not exist";
  return null;
}

/** Pre-write duplicate scan. Outside a transaction: read-only, used to warn the UI. */
async function scanDuplicates(db: ArthaDb, input: TransactionInput, dedupeKey: string | null, skip: boolean): Promise<DuplicateMatch[]> {
  if (skip || input.parentId) return [];
  const candidates = await db.transactions.where("accountId").equals(input.accountId).toArray();
  return detectDuplicates(
    { type: input.type, accountId: input.accountId, amountMinor: input.amountMinor, date: input.date, description: input.description, merchant: input.merchant ?? null, dedupeKey },
    candidates
  );
}

/**
 * Validates and inserts one ledger row. MUST be called inside an open Dexie
 * `rw` transaction on `db.transactions` (and `db.audit`), so callers can add
 * related records atomically. Writes nothing when validation fails.
 */
export async function insertTransactionIn(db: ArthaDb, raw: unknown, opts: { force?: boolean; skipDuplicateCheck?: boolean } = {}): Promise<WriteResult> {
  const parsed = transactionInputSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, id: null, error: "Validation failed", issues: validationIssues(parsed.error), duplicates: [] };
  const input = parsed.data;
  const refError = await validateRefs(db, input);
  if (refError) return { ok: false, id: null, error: refError, issues: [], duplicates: [] };

  const dedupeKey = baseDedupeKey(input);
  const duplicates = await scanDuplicates(db, input, dedupeKey, !!opts.skipDuplicateCheck);
  if (!opts.force && !opts.skipDuplicateCheck && duplicates.some((d) => d.reason === "exact")) {
    return { ok: false, id: null, error: "This entry already exists", issues: ["An identical transaction was saved before"], duplicates };
  }
  // Rows that arrive with an explicit dedupe key (imports, bills, recurring)
  // are refused when that key is already in the ledger, checked inside the
  // transaction so concurrent runs cannot write the same row twice.
  if (dedupeKey && input.dedupeKey) {
    const clash = await db.transactions.where("dedupeKey").equals(dedupeKey).first();
    if (clash) return { ok: false, id: null, error: "This entry already exists", issues: ["An identical entry was saved before"], duplicates: [] };
  }

  const stamp = now();
  const id = input.id ?? uid("tx");
  const tx: Transaction = toTransaction({ ...input, dedupeKey }, id, stamp);
  await db.transactions.add(tx);
  await recordAudit("create", "transaction", id, null, tx, tx.source);
  return { ok: true, id, duplicates };
}

/**
 * Create a transaction. Without `force`, an exact duplicate (same dedupe key)
 * is rejected and likely duplicates are reported so the UI can ask.
 */
export async function createTransaction(raw: unknown, opts: { force?: boolean; skipDuplicateCheck?: boolean } = {}): Promise<WriteResult> {
  const db = getDb();
  return db.transaction("rw", [db.transactions, db.accounts, db.goals, db.bills, db.recurringSeries, db.audit], async () => insertTransactionIn(db, raw, opts));
}

/** Fields a split child owns; everything else belongs to the parent. */
const CHILD_OWNED_FIELDS = ["categoryId", "subcategoryId", "merchant", "description", "note", "tags", "allocation"] as const;

const CHILD_FORBIDDEN = new Set(["amountMinor", "currency", "type", "date", "time", "accountId", "counterAccountId", "direction", "parentId", "seriesId", "billId", "goalId", "importId", "source"]);

export async function updateTransaction(id: string, patch: Record<string, unknown>): Promise<WriteResult> {
  const db = getDb();
  const existing = await db.transactions.get(id);
  if (!existing) return { ok: false, id: null, error: "Transaction not found", issues: [], duplicates: [] };

  if (existing.parentId) {
    // Split part: only its own labels and categories may change. The parent
    // owns the money; letting a part change amount/date would break the sum.
    const illegal = Object.keys(patch).filter((key) => CHILD_FORBIDDEN.has(key));
    if (illegal.length) {
      return { ok: false, id: null, error: "A split part cannot change its amount, date or accounts", issues: ["Edit the whole split entry instead"], duplicates: [] };
    }
  } else if (patch.parentId !== undefined) {
    // A standalone entry cannot be adopted as a split part: the parent's
    // amount would no longer be the sum of its children.
    return { ok: false, id: null, error: "A standalone entry cannot be turned into a split part", issues: ["Create a new split entry instead"], duplicates: [] };
  }

  const { id: _ignored, createdAt: _c, updatedAt: _u, ...rest } = existing;
  void _ignored;
  void _c;
  void _u;
  const merged = { ...rest, ...patch, dedupeKey: null };
  const parsed = transactionInputSchema.safeParse(merged);
  if (!parsed.success) return { ok: false, id: null, error: "Validation failed", issues: validationIssues(parsed.error), duplicates: [] };
  const input = parsed.data;
  const refError = await validateRefs(db, input);
  if (refError) return { ok: false, id: null, error: refError, issues: [], duplicates: [] };

  const children = await db.transactions.where("parentId").equals(id).toArray();
  const stamp = now();
  const next: Transaction = toTransaction({ ...input, dedupeKey: null }, id, existing.createdAt);
  next.updatedAt = stamp;

  // Re-allocation is computed and refused BEFORE the transaction opens: a
  // rejection inside a Dexie transaction would still commit earlier writes.
  let amounts: number[] = [];
  if (children.length) {
    amounts = allocate(next.amountMinor, children.map((child) => child.amountMinor));
    if (amounts.some((amount) => !Number.isSafeInteger(amount) || amount <= 0)) {
      return { ok: false, id: null, error: `This amount is too small to split across ${children.length} parts`, issues: ["Raise the amount or remove parts first"], duplicates: [] };
    }
  }

  await db.transaction("rw", [db.transactions, db.accounts, db.goals, db.bills, db.recurringSeries, db.audit], async () => {
    await db.transactions.put(next);
    await recordAudit("update", "transaction", id, existing, next, next.source);

    if (children.length) {
      // Keep the parts consistent with the parent: amount is re-allocated
      // across the parts by their current weights; shared fields cascade.
      const categoryPatch = "categoryId" in patch || "subcategoryId" in patch;
      const updatedChildren = children.map((child, index) => {
        const updated: Transaction = {
          ...child,
          amountMinor: amounts[index]!,
          currency: next.currency,
          type: next.type,
          date: next.date,
          time: next.time,
          accountId: next.accountId,
          counterAccountId: next.counterAccountId,
          direction: next.direction,
          allocation: next.allocation,
          updatedAt: stamp
        };
        // Recategorising a split entry retargets every part that has no
        // explicit category of its own.
        if (categoryPatch && !child.categoryId) {
          updated.categoryId = next.categoryId;
          updated.subcategoryId = next.categoryId === child.categoryId ? child.subcategoryId : next.subcategoryId;
        }
        return updated;
      });
      await db.transactions.bulkPut(updatedChildren);
      for (const child of updatedChildren) await recordAudit("update", "transaction", child.id, children.find((c) => c.id === child.id) ?? null, child, child.source);
    }
  });
  return { ok: true, id, duplicates: [] };
}

/**
 * Deletes a transaction and, when it is a split parent, all of its parts.
 * Deleting a split part deletes the whole family, so a half-split can never
 * be left behind. Bill payment records pointing at deleted rows are removed
 * in the same transaction.
 */
export async function deleteTransaction(id: string): Promise<{ ok: boolean; deleted: number; message?: string }> {
  const db = getDb();
  const existing = await db.transactions.get(id);
  if (!existing) return { ok: false, deleted: 0 };
  const parentId = existing.parentId ?? id;
  const parent = existing.parentId ? await db.transactions.get(parentId) : existing;
  const siblings = await db.transactions.where("parentId").equals(parentId).toArray();
  const rows = parent ? [...(siblings.some((row) => row.id === parent.id) ? [] : [parent]), ...siblings] : [existing, ...siblings.filter((row) => row.id !== existing.id)];
  await db.transaction("rw", db.transactions, db.billPayments, db.audit, async () => {
    for (const row of rows) {
      await db.transactions.delete(row.id);
      await db.billPayments.where("transactionId").equals(row.id).delete();
      await recordAudit("delete", "transaction", row.id, row, null, "system");
    }
  });
  return { ok: true, deleted: rows.length, message: existing.parentId ? "The whole split entry was removed" : undefined };
}

export async function bulkDeleteTransactions(ids: string[]): Promise<number> {
  // Deleting a part deletes its family, so de-duplicate by family first.
  const families = new Set<string>();
  const db = getDb();
  for (const id of ids) {
    const row = await db.transactions.get(id);
    families.add(row?.parentId ?? id);
  }
  let deleted = 0;
  for (const id of families) deleted += (await deleteTransaction(id)).deleted;
  return deleted;
}

export async function duplicateTransaction(id: string, overrides: Partial<TransactionInput> = {}): Promise<WriteResult> {
  const existing = await getDb().transactions.get(id);
  if (!existing) return { ok: false, id: null, error: "Transaction not found", issues: [], duplicates: [] };
  if (existing.parentId) return { ok: false, id: null, error: "Duplicate the whole split entry instead", issues: [], duplicates: [] };
  const { id: _id, createdAt: _c, updatedAt: _u, dedupeKey: _d, parentId: _p, ...rest } = existing;
  void _id;
  void _c;
  void _u;
  void _d;
  void _p;
  return createTransaction({ ...rest, ...overrides }, { force: true });
}

export interface SplitPart {
  amountMinor: number;
  categoryId: string | null;
  subcategoryId: string | null;
  description: string;
  merchant?: string | null;
}

/**
 * Split one payment across categories. The parent and every part are written
 * in ONE Dexie transaction: if any part fails to validate, the parent is not
 * written either. The parts are allocated with the largest-remainder method
 * so they always add up to the parent amount exactly.
 */
export async function createSplit(
  parentInput: Omit<TransactionInput, "parentId">,
  weights: number[],
  parts: Array<Omit<SplitPart, "amountMinor"> & { amountMinor?: number }>
): Promise<WriteResult> {
  if (weights.length !== parts.length || weights.length < 2) {
    return { ok: false, id: null, error: "A split needs at least two parts", issues: [], duplicates: [] };
  }
  if (weights.some((w) => !(w > 0))) return { ok: false, id: null, error: "Every part needs a positive share", issues: [], duplicates: [] };

  // The parent must itself be a valid row BEFORE anything is computed: a
  // non-safe-integer or otherwise invalid amount must be refused here, not
  // after the allocate() call (which throws on unsafe totals).
  const parentCheck = transactionInputSchema.safeParse({ ...parentInput, categoryId: null, subcategoryId: null });
  if (!parentCheck.success) {
    return { ok: false, id: null, error: "Validation failed", issues: validationIssues(parentCheck.error), duplicates: [] };
  }

  // Children must pass the same schema as any other row: their categories,
  // descriptions and references are validated BEFORE anything is written.
  const amounts = allocate(parentCheck.data.amountMinor, weights);
  const childInputBase = {
    currency: parentInput.currency,
    type: parentInput.type,
    date: parentInput.date,
    time: parentInput.time ?? null,
    accountId: parentInput.accountId,
    counterAccountId: parentInput.counterAccountId ?? null,
    direction: parentInput.direction ?? null,
    tags: parentInput.tags ?? [],
    allocation: parentInput.allocation ?? null,
    note: parentInput.note ?? null,
    parentId: "pending" as string,
    seriesId: parentInput.seriesId ?? null,
    billId: parentInput.billId ?? null,
    goalId: parentInput.goalId ?? null,
    importId: parentInput.importId ?? null,
    source: parentInput.source,
    dedupeKey: null as string | null
  };
  for (const [index, part] of parts.entries()) {
    const parsed = transactionInputSchema.safeParse({
      ...childInputBase,
      amountMinor: amounts[index]!,
      categoryId: part.categoryId,
      subcategoryId: part.subcategoryId,
      merchant: part.merchant ?? null,
      description: part.description
    });
    if (!parsed.success) {
      return { ok: false, id: null, error: `Split part ${index + 1} is not valid`, issues: validationIssues(parsed.error), duplicates: [] };
    }
  }

  const db = getDb();
  return db.transaction("rw", [db.transactions, db.accounts, db.goals, db.bills, db.recurringSeries, db.audit], async () => {
    const parent = await insertTransactionIn(db, { ...parentInput, categoryId: null, subcategoryId: null }, {});
    if (!parent.ok || !parent.id) return parent;

    const stamp = now();
    const children: Transaction[] = parts.map((part, i) => ({
      ...childInputBase,
      parentId: parent.id,
      // Sequential ids keep the parts in the order the user entered them.
      id: `${parent.id}/${i + 1}`,
      amountMinor: amounts[i]!,
      categoryId: part.categoryId,
      subcategoryId: part.subcategoryId,
      merchant: part.merchant ?? null,
      description: part.description,
      createdAt: stamp,
      updatedAt: stamp
    }));
    await db.transactions.bulkAdd(children);
    for (const child of children) await recordAudit("create", "transaction", child.id, null, child, child.source);
    return { ok: true, id: parent.id, duplicates: [] } as WriteResult;
  });
}

export async function splitPartsOf(parentId: string): Promise<Transaction[]> {
  return getDb().transactions.where("parentId").equals(parentId).toArray();
}

/** Transactions in a date range (inclusive), newest first. */
export async function listTransactions(range?: { from?: string; to?: string }): Promise<Transaction[]> {
  const db = getDb();
  let query = db.transactions.orderBy("date");
  if (range?.from && range?.to) query = db.transactions.where("date").between(range.from, range.to, true, true);
  else if (range?.from) query = db.transactions.where("date").aboveOrEqual(range.from);
  else if (range?.to) query = db.transactions.where("date").belowOrEqual(range.to);
  const rows = await query.toArray();
  return rows.sort((a, b) => (a.date === b.date ? (b.time ?? "").localeCompare(a.time ?? "") || b.createdAt - a.createdAt : a.date < b.date ? 1 : -1));
}

export async function allAccounts(): Promise<Account[]> {
  return getDb().accounts.toArray();
}

const OPPOSITE_TYPE: Record<Transaction["type"], Transaction["type"]> = {
  expense: "refund",
  income: "adjustment",
  refund: "expense",
  reimbursement: "expense",
  transfer: "transfer",
  loan_disbursement: "loan_repayment",
  loan_repayment: "loan_disbursement",
  goal_contribution: "goal_withdrawal",
  goal_withdrawal: "goal_contribution",
  adjustment: "adjustment"
};

/**
 * Reverses a transaction by writing an opposite entry that references the
 * original (audit-friendly). The opposite posting always moves the account
 * the other way, whatever the type: an income reversal is an outward
 * adjustment, an expense reversal is a refund, and so on.
 */
export async function reverseTransaction(id: string): Promise<WriteResult> {
  const existing = await getDb().transactions.get(id);
  if (!existing) return { ok: false, id: null, error: "Transaction not found", issues: [], duplicates: [] };
  if (existing.parentId) return { ok: false, id: null, error: "Reverse the whole split entry instead", issues: [], duplicates: [] };
  const note = `Reversal of ${existing.id}`;
  if (existing.type === "transfer") {
    if (!existing.counterAccountId) return { ok: false, id: null, error: "This transfer has no destination to send the money back to", issues: [], duplicates: [] };
    return createTransaction(
      { ...existing, id: undefined, type: "transfer", accountId: existing.counterAccountId, counterAccountId: existing.accountId, note, source: "manual", dedupeKey: null },
      { force: true }
    );
  }
  const opposite = OPPOSITE_TYPE[existing.type];
  // An income reversal must move the account DOWN; income rows have no
  // direction of their own, so it is set explicitly rather than inherited.
  const direction = existing.type === "income" ? "out" : existing.type === "adjustment" ? (existing.direction === "in" ? "out" : "in") : existing.direction === "in" ? "out" : existing.direction === "out" ? "in" : null;
  return createTransaction({ ...existing, id: undefined, type: opposite, direction, note, source: "manual", dedupeKey: null }, { force: true });
}

export { CHILD_OWNED_FIELDS };
