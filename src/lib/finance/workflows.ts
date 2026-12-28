/**
 * Write-side workflows that touch more than one table: paying a bill, moving
 * money into or out of a goal, turning recurring series into transactions,
 * transfers, balance adjustments and reconciliation. Each workflow writes a
 * ledger row plus the record that links it back to what caused it, so the
 * ledger stays the single source of truth.
 */
import type { BillPayment, RecurringSeries, Transaction } from "@/types/finance";
import { getDb } from "@/lib/db/schema";
import { occurrences, type ScheduleLike } from "@/lib/finance/bills";
import { accountBalance } from "@/lib/finance/ledger";
import { createTransaction, insertTransactionIn, recordAudit, type WriteResult } from "@/lib/transactions/service";
import { addDays } from "@/lib/utils/date";
import { now, uid } from "@/lib/utils/misc";

export type BillPaymentResult = WriteResult & { paymentId: string | null };

export interface PayBillInput {
  /** Scheduled due date this payment settles. */
  dueDate: string;
  paidOn: string;
  /** Defaults to the bill's amount. */
  amountMinor?: number;
  /** Defaults to the bill's account. */
  accountId?: string;
  /** Loan for EMI bills, card for credit-card bills. */
  counterAccountId?: string;
  note?: string | null;
}

/**
 * Records a bill payment: a ledger row plus a payment record for the due
 * date, written in ONE transaction so neither can exist without the other.
 * Paying the same due date twice is refused, and the check runs inside the
 * transaction, so two taps (or two concurrent calls) cannot double-pay.
 */
export async function payBill(billId: string, input: PayBillInput): Promise<BillPaymentResult> {
  const db = getDb();
  const bill = await db.bills.get(billId);
  if (!bill) return { ok: false, id: null, error: "Bill not found", issues: [], duplicates: [], paymentId: null };
  const amountMinor = input.amountMinor ?? bill.amountMinor;
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    return { ok: false, id: null, error: "Enter a valid amount", issues: [], duplicates: [], paymentId: null };
  }
  let type: Transaction["type"] = bill.kind === "income" ? "income" : "expense";
  if (bill.kind === "emi" && input.counterAccountId) type = "loan_repayment";
  if (bill.kind === "credit_card" && input.counterAccountId) type = "transfer";
  const spends = type === "expense" || type === "income";

  return db.transaction("rw", [db.transactions, db.billPayments, db.bills, db.accounts, db.goals, db.recurringSeries, db.audit], async () => {
    // Inside the transaction: a payment already recorded for this due date
    // makes the whole call fail without touching the ledger.
    const settled = await db.billPayments.where("[billId+dueDate]").equals([billId, input.dueDate]).first();
    if (settled) {
      return { ok: false, id: null, error: `This bill is already marked paid for ${input.dueDate}`, issues: [], duplicates: [], paymentId: null };
    }

    const paymentId = uid("pay");
    const result = await insertTransactionIn(
      db,
      {
        amountMinor,
        currency: bill.currency,
        type,
        categoryId: spends ? bill.categoryId : null,
        merchant: bill.name,
        description: bill.name,
        date: input.paidOn,
        accountId: input.accountId ?? bill.accountId,
        counterAccountId: type === "transfer" || type === "loan_repayment" ? (input.counterAccountId ?? null) : null,
        tags: ["bill"],
        note: input.note ?? null,
        billId,
        source: "bill",
        dedupeKey: `bill|${billId}|${input.dueDate}`
      },
      { skipDuplicateCheck: true }
    );
    if (!result.ok) return { ...result, paymentId: null };

    const payment: BillPayment = { id: paymentId, billId, transactionId: result.id, dueDate: input.dueDate, paidOn: input.paidOn, amountMinor };
    await db.billPayments.add(payment);
    await recordAudit("create", "bill_payment", paymentId, null, payment, "bill");
    return { ...result, paymentId };
  });
}

/** Removes a payment record and the transaction it created, in one transaction. */
export async function unpayBill(paymentId: string): Promise<{ ok: boolean; message: string }> {
  const db = getDb();
  const payment = await db.billPayments.get(paymentId);
  if (!payment) return { ok: false, message: "Payment not found" };
  const transactionRow = await db.transactions.get(payment.transactionId);
  const children = transactionRow?.parentId ? [] : await db.transactions.where("parentId").equals(payment.transactionId).toArray();
  await db.transaction("rw", [db.transactions, db.billPayments, db.audit], async () => {
    const rows = [...(transactionRow ? [transactionRow] : []), ...children];
    for (const row of rows) {
      await db.transactions.delete(row.id);
      await db.billPayments.where("transactionId").equals(row.id).delete();
      await recordAudit("delete", "transaction", row.id, row, null, "system");
    }
    await db.billPayments.delete(paymentId);
    await recordAudit("delete", "bill_payment", paymentId, payment, null, "system");
  });
  return { ok: true, message: "Payment removed" };
}

export interface GoalMovementInput {
  amountMinor: number;
  date: string;
  accountId: string;
  note?: string | null;
}

function goalRow(goalId: string, name: string, currency: Transaction["currency"], input: GoalMovementInput, kind: "contribution" | "withdrawal") {
  return {
    amountMinor: input.amountMinor,
    currency,
    type: kind === "contribution" ? ("goal_contribution" as const) : ("goal_withdrawal" as const),
    categoryId: null,
    merchant: null,
    description: `${kind === "contribution" ? "Contribution to" : "Withdrawal from"} ${name}`,
    date: input.date,
    accountId: input.accountId,
    tags: ["goal"],
    note: input.note ?? null,
    goalId,
    source: "goal" as const
  };
}

/** Moves money into a goal, either its linked account or its virtual vault. */
export async function contributeToGoal(goalId: string, input: GoalMovementInput & { counterAccountId?: string | null }): Promise<WriteResult> {
  const db = getDb();
  const goal = await db.goals.get(goalId);
  if (!goal) return { ok: false, id: null, error: "Goal not found", issues: [], duplicates: [] };
  if (goal.archived) return { ok: false, id: null, error: "This goal is archived", issues: [], duplicates: [] };
  return createTransaction({ ...goalRow(goalId, goal.name, goal.currency, input, "contribution"), counterAccountId: input.counterAccountId ?? goal.accountId });
}

/** Releases money from a goal back into an account. Contributions are refused for archived goals; withdrawals stay allowed so money still reserved in a closed goal can be released. */
export async function withdrawFromGoal(goalId: string, input: GoalMovementInput & { counterAccountId?: string | null }): Promise<WriteResult> {
  const db = getDb();
  const goal = await db.goals.get(goalId);
  if (!goal) return { ok: false, id: null, error: "Goal not found", issues: [], duplicates: [] };
  return createTransaction({ ...goalRow(goalId, goal.name, goal.currency, input, "withdrawal"), counterAccountId: input.counterAccountId ?? goal.accountId });
}

function scheduleOf(series: RecurringSeries): ScheduleLike {
  return {
    frequency: series.frequency,
    interval: series.interval,
    dueDay: series.dayOfMonth,
    dueMonth: null,
    weekday: series.weekday,
    startDate: series.startDate,
    endDate: series.endDate
  };
}

/** Upcoming dates of a series starting at `from`, for previews. */
export function upcomingInstances(series: RecurringSeries, from: string, count = 6): string[] {
  return occurrences(scheduleOf(series), from, addDays(from, 800)).slice(0, count);
}

export interface GenerationResult {
  created: number;
  skipped: number;
  series: number;
}

/**
 * Creates the transactions for every active recurring series up to `asOf`.
 * Each instance carries the series id and its date, so running this again
 * never creates the same instance twice. The instances of a series and its
 * `lastGeneratedDate` marker are written in one transaction, so a failure
 * cannot skip dates the ledger has not seen.
 */
export async function generateRecurringInstances(asOf: string): Promise<GenerationResult> {
  const db = getDb();
  // IndexedDB cannot index booleans, so active series are filtered in memory.
  const all = (await db.recurringSeries.toArray()).filter((series) => series.active);
  const result: GenerationResult = { created: 0, skipped: 0, series: all.length };
  for (const series of all) {
    await db.transaction("rw", [db.transactions, db.accounts, db.goals, db.bills, db.recurringSeries, db.audit], async () => {
      const existing = new Set((await db.transactions.where("seriesId").equals(series.id).toArray()).map((tx) => tx.date));
      const from = series.lastGeneratedDate ? addDays(series.lastGeneratedDate, 1) : series.startDate;
      const due = occurrences(scheduleOf(series), from, asOf);
      let last: string | null = null;
      for (const date of due) {
        if (existing.has(date)) {
          result.skipped += 1;
          continue;
        }
        const created = await insertTransactionIn(
          db,
          {
            amountMinor: series.amountMinor,
            currency: series.currency,
            type: series.type,
            categoryId: series.categoryId,
            subcategoryId: series.subcategoryId,
            merchant: series.merchant,
            description: series.description,
            date,
            accountId: series.accountId,
            counterAccountId: series.counterAccountId,
            tags: ["recurring"],
            seriesId: series.id,
            source: "recurring",
            dedupeKey: `recurring|${series.id}|${date}`
          },
          { skipDuplicateCheck: true }
        );
        if (created.ok) {
          result.created += 1;
          last = date;
        } else result.skipped += 1;
      }
      if (last) {
        const next: RecurringSeries = { ...series, lastGeneratedDate: last, updatedAt: now() };
        await db.recurringSeries.put(next);
        await recordAudit("update", "recurring", series.id, series, next, "system");
      }
    });
  }
  return result;
}

/** Moves money between two accounts. Never counts as income or expense. */
export async function recordTransfer(fromAccountId: string, toAccountId: string, amountMinor: number, date: string, note: string | null = null): Promise<WriteResult> {
  const source = await getDb().accounts.get(fromAccountId);
  if (!source) return { ok: false, id: null, error: "Account not found", issues: [], duplicates: [] };
  return createTransaction({
    amountMinor,
    currency: source.currency,
    type: "transfer",
    categoryId: null,
    merchant: null,
    description: "Transfer",
    date,
    accountId: fromAccountId,
    counterAccountId: toAccountId,
    tags: [],
    note,
    source: "manual"
  });
}

/** Corrects an account balance with a signed adjustment (counted as neither income nor expense). */
export async function adjustBalance(accountId: string, direction: "in" | "out", amountMinor: number, date: string, note: string): Promise<WriteResult> {
  const db = getDb();
  const account = await db.accounts.get(accountId);
  if (!account) return { ok: false, id: null, error: "Account not found", issues: [], duplicates: [] };
  return createTransaction({
    amountMinor,
    currency: account.currency,
    type: "adjustment",
    categoryId: null,
    merchant: null,
    description: note || "Balance adjustment",
    date,
    accountId,
    direction,
    tags: [],
    note,
    source: "adjustment"
  });
}

export interface ReconcileResult {
  ok: boolean;
  /** Id of the adjustment that was written, or null when the ledger already matched. */
  id: string | null;
  error?: string;
  /** Ledger balance before reconciling. */
  ledgerMinor: number;
  /** Difference that was written as an adjustment. */
  differenceMinor: number;
}

/** Writes the difference between the real balance and the ledger as an adjustment. */
export async function reconcileAccount(accountId: string, actualMinor: number, date: string, note: string): Promise<ReconcileResult> {
  const db = getDb();
  const account = await db.accounts.get(accountId);
  if (!account) return { ok: false, id: null, error: "Account not found", ledgerMinor: 0, differenceMinor: 0 };
  // The actual balance is user-entered money: refuse floats, negatives and
  // values that cannot be stored exactly instead of writing a bogus adjustment.
  if (!Number.isSafeInteger(actualMinor) || actualMinor < 0) {
    return { ok: false, id: null, error: "Enter the actual balance as a whole, positive amount", ledgerMinor: 0, differenceMinor: 0 };
  }
  const [txs, valuations] = await Promise.all([db.transactions.toArray(), db.valuations.where("accountId").equals(accountId).toArray()]);
  const ledgerMinor = accountBalance(account, txs, valuations, { through: date });
  const differenceMinor = actualMinor - ledgerMinor;
  // Both sides are safe integers; in pathological cases their difference is
  // not, and that must be reported rather than written as a bogus adjustment.
  if (!Number.isSafeInteger(differenceMinor)) {
    return { ok: false, id: null, error: "The difference is too large to record exactly", ledgerMinor, differenceMinor: 0 };
  }
  if (differenceMinor === 0) return { ok: true, id: null, ledgerMinor, differenceMinor: 0 };
  const result = await adjustBalance(accountId, differenceMinor > 0 ? "in" : "out", Math.abs(differenceMinor), date, note);
  return { ok: result.ok, id: result.ok ? result.id : null, error: result.ok ? undefined : result.error, ledgerMinor, differenceMinor };
}

export async function accountHistory(accountId: string): Promise<Transaction[]> {
  const db = getDb();
  const [paid, received] = await Promise.all([
    db.transactions.where("accountId").equals(accountId).toArray(),
    db.transactions.where("counterAccountId").equals(accountId).toArray()
  ]);
  const seen = new Map<string, Transaction>();
  for (const tx of [...paid, ...received]) seen.set(tx.id, tx);
  return [...seen.values()].sort((a, b) => (a.date === b.date ? (a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? 1 : -1) : a.date < b.date ? 1 : -1));
}
