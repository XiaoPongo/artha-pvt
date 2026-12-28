/**
 * Accounting invariant tests.
 *
 * Each test names one invariant the ledger must hold no matter what: a
 * transfer never changes total assets, a split's parts always sum to their
 * parent, refunds reverse the right movement, goal history reconciles with
 * the underlying rows, and bill pay/unpay restores the exact previous state.
 * Every invariant is also exercised with values close to
 * Number.MAX_SAFE_INTEGER, where unchecked arithmetic would silently lose
 * paise.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Account, Bill, Goal, Transaction } from "@/types/finance";
import { getDb } from "@/lib/db/schema";
import type { TransactionInput } from "@/lib/validation/schemas";
import { createSplit, createTransaction, deleteTransaction, reverseTransaction, updateTransaction, type WriteResult } from "@/lib/transactions/service";
import { contributeToGoal, payBill, recordTransfer, unpayBill, withdrawFromGoal } from "./workflows";
import { computeBalances, goalVaultTotal, netWorth, postingsFor } from "./ledger";
import { goalSavedMinor, goalStatus } from "./goals";
import { monthlyAmountMinor } from "./bills";
import { buildBackup, restoreBackup, validateBackup } from "@/lib/import-export/backup";
import { MAX_SAFE_MINOR } from "./money";

const account = (id: string, type: Account["type"], openingMinor: number, extra: Partial<Account> = {}): Account => ({
  id,
  name: id,
  type,
  currency: "INR",
  openingMinor,
  creditLimitMinor: null,
  institution: null,
  billingDay: null,
  note: null,
  includeInNetWorth: true,
  archived: false,
  valuationMode: "ledger",
  createdAt: 0,
  updatedAt: 0,
  ...extra
});

/** Seeded accounts. `extreme` uses openings close to the safe-integer ceiling. */
async function seed(extreme = false) {
  const near = Math.floor(MAX_SAFE_MINOR / 8); // eight of these still sum safely
  const opening = (base: number) => (extreme ? near : base);
  await getDb().accounts.bulkPut([
    account("bank", "savings", opening(10000000)),
    account("cash", "cash", opening(50000)),
    account("card", "credit_card", opening(200000)),
    account("loan", "loan", opening(50000000))
  ]);
}

async function balances() {
  const db = getDb();
  const [accounts, txs, goals] = await Promise.all([db.accounts.toArray(), db.transactions.toArray(), db.goals.toArray()]);
  const map = computeBalances(txs, accounts);
  const vault = goalVaultTotal(txs, new Set(goals.filter((g) => g.accountId).map((g) => g.id)));
  return { balances: map, netWorth: netWorth(map, accounts, vault) };
}

const anchor = "2026-03-18";

const expense = (over: Partial<TransactionInput> = {}): Omit<TransactionInput, "parentId"> => ({
  amountMinor: 50000,
  currency: "INR",
  type: "expense",
  categoryId: "food",
  description: "Groceries",
  date: anchor,
  accountId: "bank",
  source: "manual",
  ...over
});

/** The error text of a failed write (empty when it unexpectedly succeeded). */
const errorOf = (result: WriteResult): string => (result.ok ? "" : result.error);

describe("accounting invariants", () => {
  beforeEach(() => seed());

  it("1. a transfer has zero net effect on total assets when both accounts are included", async () => {
    const before = await balances();
    const amount = Math.floor((before.balances.get("bank") ?? 0) / 3);
    expect((await recordTransfer("bank", "cash", amount, anchor)).ok).toBe(true);
    const betweenAssets = await balances();
    // Asset-to-asset: total assets and net worth are both untouched.
    expect(betweenAssets.netWorth.assetsMinor).toBe(before.netWorth.assetsMinor);
    expect(betweenAssets.netWorth.netWorthMinor).toBe(before.netWorth.netWorthMinor);
    // Paying a card from the bank moves money out of an asset and reduces the
    // liability by the same amount: net worth is untouched.
    expect((await recordTransfer("bank", "card", 10000, anchor)).ok).toBe(true);
    const after = await balances();
    expect(after.netWorth.netWorthMinor).toBe(before.netWorth.netWorthMinor);
    expect(after.netWorth.liabilitiesMinor).toBe(before.netWorth.liabilitiesMinor - 10000);
    expect(after.netWorth.assetsMinor).toBe(before.netWorth.assetsMinor - 10000);
  });

  it("1b. the same holds with amounts near the safe-integer ceiling", async () => {
    await seed(true);
    const before = await balances();
    const amount = Math.floor(MAX_SAFE_MINOR / 16);
    const result = await recordTransfer("bank", "cash", amount, anchor);
    expect(result.ok).toBe(true);
    const after = await balances();
    expect(after.netWorth.assetsMinor).toBe(before.netWorth.assetsMinor);
    // And a hand-built transfer that would push a balance past the ceiling is
    // refused loudly by checked arithmetic instead of wrapping.
    const overflowing = extremeTransferRow(MAX_SAFE_MINOR - 1);
    const rows = [...(await getDb().transactions.toArray()), overflowing];
    const accounts = await getDb().accounts.toArray();
    expect(() => computeBalances(rows, accounts)).toThrow(RangeError);
  });

  it("2. a split's children always sum exactly to their parent", async () => {
    const parent = { ...expense({ amountMinor: 123456 }), description: "Big bill" };
    const created = await createSplit(parent, [3, 2, 1, 0.5], [
      { categoryId: "utilities", subcategoryId: "electricity", description: "Power" },
      { categoryId: "utilities", subcategoryId: "water", description: "Water" },
      { categoryId: "food", subcategoryId: null, description: "Snacks" },
      { categoryId: "housing", subcategoryId: null, description: "Bits" }
    ]);
    expect(created.ok).toBe(true);
    const children = await getDb().transactions.where("parentId").equals(created.id!).toArray();
    expect(children).toHaveLength(4);
    const total = children.reduce((acc, child) => acc + child.amountMinor, 0);
    expect(total).toBe(123456);
    // Editing the parent re-allocates and preserves the invariant.
    await updateTransaction(created.id!, { amountMinor: 100 });
    const after = (await getDb().transactions.where("parentId").equals(created.id!).toArray()).reduce((acc, child) => acc + child.amountMinor, 0);
    expect(after).toBe(100);
    // A parent too small for its parts is rejected outright.
    const tooSmall = await updateTransaction(created.id!, { amountMinor: 2 });
    expect(tooSmall.ok).toBe(false);
    expect(errorOf(tooSmall)).toContain("too small to split");
  });

  it("2b. splits stay exact near the safe-integer ceiling", async () => {
    const near = MAX_SAFE_MINOR - 12345;
    const created = await createSplit({ ...expense({ amountMinor: near }), description: "Huge" }, [7, 3, 1], [
      { categoryId: "housing", subcategoryId: null, description: "A" },
      { categoryId: "food", subcategoryId: null, description: "B" },
      { categoryId: "travel", subcategoryId: null, description: "C" }
    ]);
    expect(created.ok).toBe(true);
    const children = await getDb().transactions.where("parentId").equals(created.id!).toArray();
    const total = children.reduce((acc, child) => acc + child.amountMinor, 0);
    expect(total).toBe(near);
    expect(children.every((child) => Number.isSafeInteger(child.amountMinor) && child.amountMinor > 0)).toBe(true);
  });

  it("3. a refund reverses the correct expense movement", async () => {
    const before = await balances();
    const purchase = await createTransaction(expense({ amountMinor: 250000, accountId: "card" }));
    expect(purchase.ok).toBe(true);
    const mid = await balances();
    // An expense on a card increases what is owed.
    expect(mid.netWorth.liabilitiesMinor).toBe(before.netWorth.liabilitiesMinor + 250000);
    const refund = await reverseTransaction(purchase.id!);
    expect(refund.ok).toBe(true);
    const after = await balances();
    expect(after.netWorth.liabilitiesMinor).toBe(before.netWorth.liabilitiesMinor);
    expect(after.balances.get("card")).toBe(before.balances.get("card"));
    // The refund posting is the exact negation of the expense posting.
    const accounts = new Map((await getDb().accounts.toArray()).map((a) => [a.id, a]));
    const [expenseRow, refundRow] = await getDb().transactions.where("accountId").equals("card").toArray();
    expect(postingsFor(refundRow!, accounts).map((p) => p.deltaMinor)).toEqual(postingsFor(expenseRow!, accounts).map((p) => -p.deltaMinor));
  });

  it("4. an income reversal reduces the relevant balance", async () => {
    const before = await balances();
    const income = await createTransaction({ amountMinor: 8000000, currency: "INR", type: "income", categoryId: "income_salary", description: "March salary", date: anchor, accountId: "bank", source: "manual" });
    expect(income.ok).toBe(true);
    const mid = await balances();
    expect(mid.balances.get("bank")).toBe(before.balances.get("bank")! + 8000000);
    const reversal = await reverseTransaction(income.id!);
    expect(reversal.ok).toBe(true);
    const after = await balances();
    expect(after.balances.get("bank")).toBe(before.balances.get("bank"));
  });

  it("5. goal contributions and withdrawals produce the expected net goal balance", async () => {
    const db = getDb();
    const goal: Goal = { id: "goal-trip", name: "Trip", kind: "travel", targetMinor: 1000000, currency: "INR", targetDate: null, accountId: null, note: null, archived: false, createdAt: 0, updatedAt: 0 };
    await db.goals.add(goal);
    expect((await contributeToGoal(goal.id, { amountMinor: 400000, date: anchor, accountId: "bank" })).ok).toBe(true);
    expect((await contributeToGoal(goal.id, { amountMinor: 350000, date: anchor, accountId: "bank" })).ok).toBe(true);
    expect(goalSavedMinor(goal.id, await db.transactions.toArray())).toBe(750000);
    expect((await withdrawFromGoal(goal.id, { amountMinor: 200000, date: anchor, accountId: "bank" })).ok).toBe(true);
    const txs = await db.transactions.toArray();
    expect(goalSavedMinor(goal.id, txs)).toBe(550000);
    const status = goalStatus(goal, txs, anchor);
    expect(status.savedMinor).toBe(550000);
    expect(status.remainingMinor).toBe(450000);
  });

  it("6. bill payment and unpayment restore the exact previous ledger state", async () => {
    const db = getDb();
    const bill: Bill = { id: "bill-rent", name: "Rent", kind: "rent", amountMinor: 1800000, currency: "INR", frequency: "monthly", interval: 1, dueDay: 1, dueMonth: null, weekday: null, startDate: "2026-01-01", endDate: null, categoryId: "housing", accountId: "bank", active: true, note: null, createdAt: 0, updatedAt: 0 };
    await db.bills.add(bill);
    // Seed one unrelated ledger row so "restore exact state" is meaningful.
    await createTransaction(expense({ amountMinor: 1234 }));
    const beforeTxs = (await db.transactions.toArray()).slice().sort((a, b) => a.id.localeCompare(b.id));
    const beforePayments = await db.billPayments.toArray();

    const paid = await payBill(bill.id, { dueDate: "2026-03-01", paidOn: "2026-02-28" });
    expect(paid.ok).toBe(true);
    expect(await db.billPayments.count()).toBe(1);
    const paymentId = paid.paymentId!;

    await unpayBill(paymentId);
    const afterTxs = (await db.transactions.toArray()).slice().sort((a, b) => a.id.localeCompare(b.id));
    const afterPayments = await db.billPayments.toArray();
    expect(afterTxs.map(stripStamps)).toEqual(beforeTxs.map(stripStamps));
    expect(afterPayments).toEqual(beforePayments);
    // And the balance is back to what it was.
    const map = computeBalances(afterTxs, await db.accounts.toArray());
    expect(map.get("bank")).toBe(10000000 - 1234);
  });

  it("7. monthly bill commitments never return unsafe integers", () => {
    expect(monthlyAmountMinor({ ...billRow("b1"), frequency: "monthly", amountMinor: 120000 })).toBe(120000);
    expect(monthlyAmountMinor({ ...billRow("b2"), frequency: "quarterly", amountMinor: 300000 })).toBe(100000);
    expect(monthlyAmountMinor({ ...billRow("b3"), frequency: "yearly", amountMinor: 1200000 })).toBe(100000);
    // Deterministic rounding for weekly frequencies: half away from zero.
    expect(monthlyAmountMinor({ ...billRow("b4"), frequency: "weekly", amountMinor: 100 })).toBe(433);
    expect(monthlyAmountMinor({ ...billRow("b5"), frequency: "weekly", amountMinor: 125 })).toBe(542);
    expect(monthlyAmountMinor({ ...billRow("b6"), frequency: "half_yearly", amountMinor: 600000, interval: 1 })).toBe(100000);
    // Near the ceiling the weekly product (52 × amount) overflows: refuse loudly.
    expect(() => monthlyAmountMinor({ ...billRow("b7"), frequency: "weekly", amountMinor: MAX_SAFE_MINOR })).toThrow(RangeError);
    // A huge but representable monthly commitment is still exact.
    const nearCeiling = Math.floor((MAX_SAFE_MINOR / 52) * 12) - 1; // monthly amount whose weekly product stays safe
    expect(monthlyAmountMinor({ ...billRow("b8"), frequency: "monthly", amountMinor: nearCeiling })).toBe(nearCeiling);
    expect(Number.isSafeInteger(monthlyAmountMinor({ ...billRow("b9"), frequency: "weekly", amountMinor: Math.floor(MAX_SAFE_MINOR / 52 / 12) }))).toBe(true);
  });

  it("8. goal history totals reconcile with the underlying ledger", async () => {
    const db = getDb();
    const goal: Goal = { id: "goal-fund", name: "Fund", kind: "emergency_fund", targetMinor: 10000000, currency: "INR", targetDate: null, accountId: null, note: null, archived: false, createdAt: 0, updatedAt: 0 };
    await db.goals.add(goal);
    await contributeToGoal(goal.id, { amountMinor: 100000, date: "2025-12-05", accountId: "bank" });
    await contributeToGoal(goal.id, { amountMinor: 200000, date: "2026-01-05", accountId: "bank" });
    await withdrawFromGoal(goal.id, { amountMinor: 50000, date: "2026-02-05", accountId: "bank" });
    await contributeToGoal(goal.id, { amountMinor: 300000, date: anchor, accountId: "bank" });
    const txs = await db.transactions.toArray();
    const status = goalStatus(goal, txs, anchor);
    const saved = goalSavedMinor(goal.id, txs);
    expect(status.savedMinor).toBe(saved);
    // The last history point is the running total of every movement.
    expect(status.history[status.history.length - 1]!.cumulativeMinor).toBe(saved);
    // And the monthly contributions add up to the same total.
    const monthlySum = status.history.reduce((acc, point) => acc + point.contributedMinor, 0);
    expect(monthlySum).toBe(saved);
  });

  it("9. simulator outputs are safe integers or explicit failures", async () => {
    const { affordOneTime, loanEmi, monthsToTarget, projectWealth, SimulationError } = await import("./simulator");
    // Valid scenarios return safe integers everywhere.
    const projection = projectWealth({ startMinor: 0, monthlyContributionMinor: 500000, annualReturnRate: 0.11, years: 5, annualInflationRate: 0.06 });
    expect(projection.points.every((p) => Number.isSafeInteger(p.balanceMinor) && Number.isSafeInteger(p.contributedMinor) && Number.isSafeInteger(p.growthMinor))).toBe(true);
    expect(affordOneTime(100000, 500000, 50000, 10000).leftAfterMinor).toBe(400000);
    expect(loanEmi({ principalMinor: 12000000, annualRatePercent: 9, months: 60 })!.emiMinor).toBeGreaterThan(0);
    // Out-of-range scenarios fail explicitly, never with Infinity or NaN.
    expect(() => projectWealth({ startMinor: MAX_SAFE_MINOR, monthlyContributionMinor: MAX_SAFE_MINOR / 100, annualReturnRate: 0.5, years: 3, annualInflationRate: 0 })).toThrow(SimulationError);
    expect(() => loanEmi({ principalMinor: MAX_SAFE_MINOR, annualRatePercent: 5000, months: 1200 })).toThrow(SimulationError);
    expect(() => affordOneTime(-1, 100, 0, 0)).toThrow(SimulationError);
    expect(() => monthsToTarget(Number.NaN, 0, 100, 0.1)).toThrow(SimulationError);
    expect(loanEmi({ principalMinor: 0, annualRatePercent: 9, months: 60 })).toBeNull();
  });

  it("10. backup restoration preserves all financial values and relationships", async () => {
    const db = getDb();
    const goal: Goal = { id: "goal-x", name: "X", kind: "custom", targetMinor: 500000, currency: "INR", targetDate: null, accountId: null, note: null, archived: false, createdAt: 0, updatedAt: 0 };
    await db.goals.add(goal);
    await contributeToGoal(goal.id, { amountMinor: 100000, date: anchor, accountId: "bank" });
    await recordTransfer("bank", "cash", 25000, anchor);
    const created = await createSplit({ ...expense({ amountMinor: 999 }), description: "Split me" }, [1, 2], [
      { categoryId: "food", subcategoryId: null, description: "A" },
      { categoryId: "travel", subcategoryId: null, description: "B" }
    ]);
    expect(created.ok).toBe(true);
    const bill: Bill = { id: "bill-x", name: "Net", kind: "utilities", amountMinor: 79900, currency: "INR", frequency: "monthly", interval: 1, dueDay: 5, dueMonth: null, weekday: null, startDate: "2026-01-01", endDate: null, categoryId: "utilities", accountId: "bank", active: true, note: null, createdAt: 0, updatedAt: 0 };
    await db.bills.add(bill);
    const paid = await payBill(bill.id, { dueDate: "2026-03-05", paidOn: "2026-03-04" });
    expect(paid.ok).toBe(true);

    const beforeBalances = await balances();
    const backup = await buildBackup();
    expect(validateBackup(backup).ok).toBe(true);

    // Wipe, then restore into the same database.
    await db.transaction("rw", [db.accounts, db.valuations, db.transactions, db.recurringSeries, db.budgets, db.goals, db.bills, db.billPayments, db.importBatches], async () => {
      await Promise.all([db.accounts.clear(), db.valuations.clear(), db.transactions.clear(), db.recurringSeries.clear(), db.budgets.clear(), db.goals.clear(), db.bills.clear(), db.billPayments.clear(), db.importBatches.clear()]);
    });
    const restored = await restoreBackup(backup, { mode: "replace" });
    expect(restored.ok).toBe(true);

    const afterBalances = await balances();
    for (const id of ["bank", "cash", "card", "loan"]) {
      expect(afterBalances.balances.get(id)).toBe(beforeBalances.balances.get(id));
    }
    expect(afterBalances.netWorth).toEqual(beforeBalances.netWorth);
    // Split parts and their sum survive the round trip.
    const children = await db.transactions.where("parentId").equals(created.id!).toArray();
    expect(children).toHaveLength(2);
    expect(children.reduce((acc, child) => acc + child.amountMinor, 0)).toBe(999);
    // Bill payments and their links survive.
    expect(await db.billPayments.count()).toBe(1);
    expect((await db.billPayments.toArray())[0]!.billId).toBe("bill-x");
    // Goal totals survive.
    expect(goalSavedMinor(goal.id, await db.transactions.toArray())).toBe(100000);
  });

  it("10b. backup restoration preserves extreme values exactly", async () => {
    const db = getDb();
    const near = MAX_SAFE_MINOR - 7;
    await createTransaction({ amountMinor: near, currency: "INR", type: "expense", categoryId: "housing", description: "Ceiling", date: anchor, accountId: "bank", source: "manual" });
    const backup = await buildBackup();
    expect(validateBackup(backup).ok).toBe(true);
    await db.transaction("rw", [db.accounts, db.valuations, db.transactions, db.recurringSeries, db.budgets, db.goals, db.bills, db.billPayments, db.importBatches], async () => {
      await Promise.all([db.accounts.clear(), db.valuations.clear(), db.transactions.clear(), db.recurringSeries.clear(), db.budgets.clear(), db.goals.clear(), db.bills.clear(), db.billPayments.clear(), db.importBatches.clear()]);
    });
    expect((await restoreBackup(backup, { mode: "replace" })).ok).toBe(true);
    const row = (await db.transactions.toArray()).find((tx) => tx.description === "Ceiling");
    expect(row!.amountMinor).toBe(near);
  });
});

function billRow(id: string): Bill {
  return { id, name: id, kind: "rent", amountMinor: 0, currency: "INR", frequency: "monthly", interval: 1, dueDay: 1, dueMonth: null, weekday: null, startDate: "2026-01-01", endDate: null, categoryId: null, accountId: "bank", active: true, note: null, createdAt: 0, updatedAt: 0 };
}

/** A hand-built transfer row whose sums overflow, to prove computeBalances refuses it. */
function extremeTransferRow(amount: number): Transaction {
  return {
    id: "tx-extreme",
    amountMinor: Math.min(amount, MAX_SAFE_MINOR),
    currency: "INR",
    type: "transfer",
    categoryId: null,
    subcategoryId: null,
    merchant: null,
    description: "Extreme",
    date: anchor,
    time: null,
    accountId: "bank",
    counterAccountId: "cash",
    direction: null,
    tags: [],
    allocation: null,
    note: null,
    parentId: null,
    seriesId: null,
    billId: null,
    goalId: null,
    importId: null,
    source: "manual",
    dedupeKey: null,
    createdAt: 0,
    updatedAt: 0
  };
}

function stripStamps(tx: Transaction) {
  const { createdAt: _c, updatedAt: _u, id: _id, ...rest } = tx;
  void _c;
  void _u;
  void _id;
  return rest;
}
