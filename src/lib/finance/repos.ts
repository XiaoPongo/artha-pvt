/**
 * Repositories for everything that is not a transaction: accounts and their
 * valuations, budgets, goals, bills and recurring series. Each save is
 * validated and audited; deletes refuse to orphan ledger rows.
 */
import type { Account, Bill, Budget, Goal, RecurringSeries, ValuationEntry } from "@/types/finance";
import type { z } from "zod";
import { getDb } from "@/lib/db/schema";
import { accountKind } from "@/lib/finance/ledger";
import { accountInputSchema, billInputSchema, budgetInputSchema, goalInputSchema, recurringInputSchema, valuationInputSchema, type AccountInput } from "@/lib/validation/schemas";
import { now, uid } from "@/lib/utils/misc";
import { recordAudit, type WriteResult } from "@/lib/transactions/service";

function issuesOf(error: unknown): string[] {
  const issues = (error as { issues?: Array<{ path: PropertyKey[]; message: string }> }).issues;
  if (!Array.isArray(issues)) return ["Invalid input"];
  return issues.map((i) => `${i.path.map(String).join(".") || "input"}: ${i.message}`);
}

function fail(error: string, error2?: unknown): WriteResult {
  return { ok: false, id: null, error, issues: error2 ? issuesOf(error2) : [], duplicates: [] };
}

/** Missing optional input becomes an explicit null, as the stored types require. */
function n<T>(value: T | null | undefined): T | null {
  return value ?? null;
}

/** Default ledger account suggested during onboarding. */
export function defaultAccounts(currency: Account["currency"]): Account[] {
  const stamp = now();
  const make = (id: string, name: string, type: Account["type"]): Account => ({
    id: uid(id),
    name,
    type,
    currency,
    openingMinor: 0,
    creditLimitMinor: null,
    institution: null,
    billingDay: null,
    note: null,
    includeInNetWorth: true,
    archived: false,
    valuationMode: "ledger",
    createdAt: stamp,
    updatedAt: stamp
  });
  return [make("acct", "Bank account", "savings"), make("acct", "Cash", "cash")];
}

/** Validated input turned into a complete stored account. Shared by saves and backup restores. */
export function normaliseAccount(input: AccountInput, id: string, before: Account | null): Account {
  const stamp = now();
  return {
    ...input,
    id,
    creditLimitMinor: n(input.creditLimitMinor),
    institution: n(input.institution),
    billingDay: n(input.billingDay),
    note: n(input.note),
    includeInNetWorth: input.includeInNetWorth ?? true,
    archived: input.archived ?? false,
    valuationMode: input.valuationMode ?? "ledger",
    createdAt: before?.createdAt ?? stamp,
    updatedAt: stamp
  };
}

export async function saveAccount(raw: unknown): Promise<WriteResult> {
  const parsed = accountInputSchema.safeParse(raw);
  if (!parsed.success) return fail("Validation failed", parsed.error);
  const db = getDb();
  const id = parsed.data.id ?? uid("acct");
  const before = parsed.data.id ? (await db.accounts.get(id)) ?? null : null;
  const account = normaliseAccount(parsed.data, id, before);
  // Credit cards and loans are liabilities; a positive balance on them is owed.
  await db.transaction("rw", db.accounts, db.audit, async () => {
    await db.accounts.put(account);
    await recordAudit(before ? "update" : "create", "account", id, before, account, "system");
  });
  return { ok: true, id, duplicates: [] };
}

/**
 * Archives an account that is referenced anywhere; deletes one that has no
 * history at all. References checked: transactions (either side), manual
 * valuations, bills, linked goals and recurring series. An account with any
 * history is never hard-deleted, so no ledger row, valuation or payment can
 * be orphaned and no financial history is destroyed.
 */
export async function removeAccount(id: string): Promise<{ ok: boolean; archived: boolean; message: string }> {
  const db = getDb();
  const account = await db.accounts.get(id);
  if (!account) return { ok: false, archived: false, message: "Account not found" };
  const used = await db.transactions.where("accountId").equals(id).count();
  const usedAsCounter = await db.transactions.where("counterAccountId").equals(id).count();
  const valuations = await db.valuations.where("accountId").equals(id).count();
  const bills = (await db.bills.toArray()).filter((bill) => bill.accountId === id).length;
  const goals = (await db.goals.toArray()).filter((goal) => goal.accountId === id).length;
  const recurring = (await db.recurringSeries.toArray()).filter((series) => series.accountId === id || series.counterAccountId === id).length;
  if (used + usedAsCounter + valuations + bills + goals + recurring > 0) {
    const next = { ...account, archived: true, updatedAt: now() };
    await db.transaction("rw", db.accounts, db.audit, async () => {
      await db.accounts.put(next);
      await recordAudit("update", "account", id, account, next, "system");
    });
    return { ok: true, archived: true, message: "Account archived because it has history" };
  }
  await db.transaction("rw", db.accounts, db.valuations, db.audit, async () => {
    await db.accounts.delete(id);
    await db.valuations.where("accountId").equals(id).delete();
    await recordAudit("delete", "account", id, account, null, "system");
  });
  return { ok: true, archived: false, message: "Account deleted" };
}

export async function addValuation(raw: unknown): Promise<WriteResult> {
  const parsed = valuationInputSchema.safeParse(raw);
  if (!parsed.success) return fail("Validation failed", parsed.error);
  const db = getDb();
  const account = await db.accounts.get(parsed.data.accountId);
  if (!account) return fail("Account not found");
  if (account.valuationMode !== "manual") return fail("This account is valued from its transactions");
  const id = uid("val");
  const entry: ValuationEntry = { id, ...parsed.data, note: parsed.data.note ?? null, createdAt: now() };
  await db.transaction("rw", db.valuations, db.audit, async () => {
    await db.valuations.add(entry);
    await recordAudit("create", "valuation", id, null, entry, "system");
  });
  return { ok: true, id, duplicates: [] };
}

export async function deleteValuation(id: string): Promise<void> {
  const db = getDb();
  const entry = await db.valuations.get(id);
  if (!entry) return;
  await db.transaction("rw", db.valuations, db.audit, async () => {
    await db.valuations.delete(id);
    await recordAudit("delete", "valuation", id, entry, null, "system");
  });
}

export function normaliseBudget(input: z.infer<typeof budgetInputSchema>, id: string, before: Budget | null): Budget {
  const stamp = now();
  return {
    ...input,
    id,
    categoryId: n(input.categoryId),
    subcategoryId: n(input.subcategoryId),
    savingsMinor: n(input.savingsMinor),
    rolloverStart: n(input.rolloverStart),
    startDate: n(input.startDate),
    endDate: n(input.endDate),
    allocations: input.allocations,
    active: input.active,
    createdAt: before?.createdAt ?? stamp,
    updatedAt: stamp
  };
}

export async function saveBudget(raw: unknown): Promise<WriteResult> {
  const parsed = budgetInputSchema.safeParse(raw);
  if (!parsed.success) return fail("Validation failed", parsed.error);
  const db = getDb();
  const id = parsed.data.id ?? uid("budget");
  const before = parsed.data.id ? (await db.budgets.get(id)) ?? null : null;
  const budget = normaliseBudget(parsed.data, id, before);
  await db.transaction("rw", db.budgets, db.audit, async () => {
    await db.budgets.put(budget);
    await recordAudit(before ? "update" : "create", "budget", id, before, budget, "system");
  });
  return { ok: true, id, duplicates: [] };
}

export async function deleteBudget(id: string): Promise<void> {
  const db = getDb();
  const budget = await db.budgets.get(id);
  if (!budget) return;
  await db.transaction("rw", db.budgets, db.audit, async () => {
    await db.budgets.delete(id);
    await recordAudit("delete", "budget", id, budget, null, "system");
  });
}

export function normaliseGoal(input: z.infer<typeof goalInputSchema>, id: string, before: Goal | null): Goal {
  const stamp = now();
  return { ...input, id, targetDate: n(input.targetDate), accountId: n(input.accountId), note: n(input.note), archived: input.archived ?? false, createdAt: before?.createdAt ?? stamp, updatedAt: stamp };
}

export async function saveGoal(raw: unknown): Promise<WriteResult> {
  const parsed = goalInputSchema.safeParse(raw);
  if (!parsed.success) return fail("Validation failed", parsed.error);
  const db = getDb();
  const id = parsed.data.id ?? uid("goal");
  const before = parsed.data.id ? (await db.goals.get(id)) ?? null : null;
  // A linked account must exist, be active and use the goal's currency —
  // contributions post to it, so a mismatched or missing account would break
  // the ledger later.
  if (parsed.data.accountId) {
    const account = await db.accounts.get(parsed.data.accountId);
    if (!account) return fail("The linked account does not exist");
    if (account.archived) return fail("The linked account is archived");
    if (account.currency !== parsed.data.currency) {
      return fail(`The linked account is in ${account.currency}; this goal is in ${parsed.data.currency}`);
    }
  }
  const goal = normaliseGoal(parsed.data, id, before);
  await db.transaction("rw", db.goals, db.audit, async () => {
    await db.goals.put(goal);
    await recordAudit(before ? "update" : "create", "goal", id, before, goal, "system");
  });
  return { ok: true, id, duplicates: [] };
}

export async function deleteGoal(id: string): Promise<{ ok: boolean; message: string }> {
  const db = getDb();
  const goal = await db.goals.get(id);
  if (!goal) return { ok: false, message: "Goal not found" };
  const contributions = await db.transactions.where("goalId").equals(id).count();
  if (contributions > 0) {
    const next = { ...goal, archived: true, updatedAt: now() };
    await db.transaction("rw", db.goals, db.audit, async () => {
      await db.goals.put(next);
      await recordAudit("update", "goal", id, goal, next, "system");
    });
    return { ok: true, message: "Goal archived because it has contributions" };
  }
  await db.transaction("rw", db.goals, db.audit, async () => {
    await db.goals.delete(id);
    await recordAudit("delete", "goal", id, goal, null, "system");
  });
  return { ok: true, message: "Goal deleted" };
}

export function normaliseBill(input: z.infer<typeof billInputSchema>, id: string, before: Bill | null): Bill {
  const stamp = now();
  return {
    ...input,
    id,
    dueDay: n(input.dueDay),
    dueMonth: n(input.dueMonth),
    weekday: n(input.weekday),
    endDate: n(input.endDate),
    categoryId: n(input.categoryId),
    note: n(input.note),
    active: input.active,
    createdAt: before?.createdAt ?? stamp,
    updatedAt: stamp
  };
}

/** A bill is paid from its account: the account must exist, be usable and share the bill's currency. */
async function validateBillAccount(accountId: string, currency: string): Promise<string | null> {
  const account = await getDb().accounts.get(accountId);
  if (!account) return "Pick an account that exists";
  if (account.archived) return "Pick an active account — an archived account cannot be paid from";
  if (account.currency !== currency) return `This account is in ${account.currency}; the bill is in ${currency}`;
  return null;
}

export async function saveBill(raw: unknown): Promise<WriteResult> {
  const parsed = billInputSchema.safeParse(raw);
  if (!parsed.success) return fail("Validation failed", parsed.error);
  const accountError = await validateBillAccount(parsed.data.accountId, parsed.data.currency);
  if (accountError) return fail(accountError);
  const db = getDb();
  const id = parsed.data.id ?? uid("bill");
  const before = parsed.data.id ? (await db.bills.get(id)) ?? null : null;
  const bill = normaliseBill(parsed.data, id, before);
  await db.transaction("rw", db.bills, db.audit, async () => {
    await db.bills.put(bill);
    await recordAudit(before ? "update" : "create", "bill", id, before, bill, "system");
  });
  return { ok: true, id, duplicates: [] };
}

export interface DeleteBillResult {
  ok: boolean;
  /** True when the bill was kept and set inactive because it has history. */
  archived: boolean;
  message: string;
}

/**
 * Deletes a bill that was never paid. A bill with payments or ledger rows
 * keeps its history: it is set inactive instead, because deleting its payment
 * records would silently destroy financial history and leave paid
 * transactions pointing at a bill that no longer exists.
 */
export async function deleteBill(id: string): Promise<DeleteBillResult> {
  const db = getDb();
  const bill = await db.bills.get(id);
  if (!bill) return { ok: false, archived: false, message: "Bill not found" };
  const payments = await db.billPayments.where("billId").equals(id).count();
  const linked = await db.transactions.where("billId").equals(id).count();
  if (payments + linked > 0) {
    const next = { ...bill, active: false, updatedAt: now() };
    await db.transaction("rw", db.bills, db.audit, async () => {
      await db.bills.put(next);
      await recordAudit("update", "bill", id, bill, next, "system");
    });
    return { ok: true, archived: true, message: "This bill has payment history, so it was kept and set inactive" };
  }
  await db.transaction("rw", db.bills, db.billPayments, db.audit, async () => {
    await db.bills.delete(id);
    await db.billPayments.where("billId").equals(id).delete();
    await recordAudit("delete", "bill", id, bill, null, "system");
  });
  return { ok: true, archived: false, message: "Bill deleted" };
}

export function normaliseRecurring(input: z.infer<typeof recurringInputSchema>, id: string, before: RecurringSeries | null): RecurringSeries {
  const stamp = now();
  return {
    ...input,
    id,
    categoryId: n(input.categoryId),
    subcategoryId: n(input.subcategoryId),
    merchant: n(input.merchant),
    counterAccountId: n(input.counterAccountId),
    dayOfMonth: n(input.dayOfMonth),
    weekday: n(input.weekday),
    endDate: n(input.endDate),
    lastGeneratedDate: before?.lastGeneratedDate ?? null,
    active: input.active,
    createdAt: before?.createdAt ?? stamp,
    updatedAt: stamp
  };
}

export async function saveRecurring(raw: unknown): Promise<WriteResult> {
  const parsed = recurringInputSchema.safeParse(raw);
  if (!parsed.success) return fail("Validation failed", parsed.error);
  const db = getDb();
  // Both accounts of a series must exist, be active and share its currency,
  // or every generated instance would fail validation later.
  const account = await db.accounts.get(parsed.data.accountId);
  if (!account) return fail("Pick an account that exists");
  if (account.archived) return fail("Pick an active account");
  if (account.currency !== parsed.data.currency) return fail(`This account is in ${account.currency}; the series is in ${parsed.data.currency}`);
  if (parsed.data.counterAccountId) {
    const counter = await db.accounts.get(parsed.data.counterAccountId);
    if (!counter) return fail("The other account in this series does not exist");
    if (counter.archived) return fail("The other account in this series is archived");
    if (counter.currency !== parsed.data.currency) return fail(`The other account is in ${counter.currency}; the series is in ${parsed.data.currency}`);
  }
  const id = parsed.data.id ?? uid("rec");
  const before = parsed.data.id ? (await db.recurringSeries.get(id)) ?? null : null;
  const series = normaliseRecurring(parsed.data, id, before);
  await db.transaction("rw", db.recurringSeries, db.audit, async () => {
    await db.recurringSeries.put(series);
    await recordAudit(before ? "update" : "create", "recurring", id, before, series, "system");
  });
  return { ok: true, id, duplicates: [] };
}

export async function deleteRecurring(id: string): Promise<void> {
  const db = getDb();
  const series = await db.recurringSeries.get(id);
  if (!series) return;
  await db.transaction("rw", db.recurringSeries, db.audit, async () => {
    await db.recurringSeries.delete(id);
    await recordAudit("delete", "recurring", id, series, null, "system");
  });
}

export { accountKind };
