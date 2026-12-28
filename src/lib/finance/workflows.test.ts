import { beforeEach, describe, expect, it } from "vitest";
import type { Account } from "@/types/finance";
import { getDb } from "@/lib/db/schema";
import { addValuation, deleteBill, deleteBudget, deleteGoal, removeAccount, saveAccount, saveBill, saveBudget, saveGoal, saveRecurring } from "./repos";
import { accountHistory, contributeToGoal, generateRecurringInstances, payBill, reconcileAccount, recordTransfer, unpayBill, upcomingInstances, withdrawFromGoal } from "./workflows";
import { computeBalances, goalVaultTotal, netWorth } from "./ledger";
import { goalStatus } from "./goals";
import { billOverview } from "./bills";

const account = (id: string, type: Account["type"], openingMinor = 0, extra: Partial<Account> = {}): Account => ({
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

/** Bank 1,00,000, card owes 2,000, loan owes 5,00,000, cash 500. */
async function seed() {
  await getDb().accounts.bulkAdd([account("bank", "savings", 10000000), account("card", "credit_card", 200000), account("loan", "loan", 50000000), account("cash", "cash", 50000)]);
}

async function snapshot() {
  const db = getDb();
  const [accounts, txs, goals] = await Promise.all([db.accounts.toArray(), db.transactions.toArray(), db.goals.toArray()]);
  const balances = computeBalances(txs, accounts);
  const vault = goalVaultTotal(txs, new Set(goals.filter((g) => g.accountId).map((g) => g.id)));
  return { balances, nw: netWorth(balances, accounts, vault), txs };
}

const anchor = "2026-03-18";

describe("repositories", () => {
  beforeEach(seed);

  it("validates and normalises accounts and keeps the creation time on update", async () => {
    const bad = await saveAccount({ name: "", type: "savings", currency: "INR", openingMinor: 0, includeInNetWorth: true, archived: false, valuationMode: "ledger" });
    expect(bad.ok).toBe(false);
    const created = await saveAccount({ name: "SBI", type: "savings", currency: "INR", openingMinor: 100, includeInNetWorth: true, archived: false, valuationMode: "ledger" });
    expect(created.ok).toBe(true);
    const row = await getDb().accounts.get(created.id!);
    expect(row).toMatchObject({ creditLimitMinor: null, note: null, institution: null });
    const originalCreatedAt = row!.createdAt;
    const updated = await saveAccount({ id: created.id!, name: "SBI Savings", type: "savings", currency: "INR", openingMinor: 200, includeInNetWorth: true, archived: false, valuationMode: "ledger" });
    expect(updated.id).toBe(created.id);
    expect(await getDb().accounts.get(created.id!)).toMatchObject({ name: "SBI Savings", openingMinor: 200, createdAt: originalCreatedAt });
  });

  it("archives an account that is in use and deletes one that is not", async () => {
    await recordTransfer("bank", "cash", 100, "2026-03-10");
    const inUse = await removeAccount("bank");
    expect(inUse).toMatchObject({ ok: true, archived: true });
    expect((await getDb().accounts.get("bank"))!.archived).toBe(true);
    const unused = await removeAccount("card");
    expect(unused).toMatchObject({ ok: true, archived: false });
    expect(await getDb().accounts.get("card")).toBeUndefined();
  });

  it("records valuations only for accounts valued by hand", async () => {
    expect((await addValuation({ accountId: "bank", date: anchor, valueMinor: 1, note: null })).ok).toBe(false);
    await saveAccount({ id: "gold", name: "Gold", type: "investment", currency: "INR", openingMinor: 0, includeInNetWorth: true, archived: false, valuationMode: "manual" });
    expect((await addValuation({ accountId: "gold", date: anchor, valueMinor: 500000, note: "Valued today" })).ok).toBe(true);
    expect(await getDb().valuations.count()).toBe(1);
  });

  it("saves and removes budgets, goals and bills without leaving dependants", async () => {
    const budget = await saveBudget({ name: "Food", period: "monthly", amountMinor: 500000, currency: "INR", categoryId: "food", strategy: "simple", rollover: false, allocations: [], active: true });
    expect(budget.ok).toBe(true);
    expect(await getDb().budgets.get(budget.id!)).toMatchObject({ subcategoryId: null, savingsMinor: null, startDate: null, endDate: null });
    await deleteBudget(budget.id!);
    expect(await getDb().budgets.count()).toBe(0);

    const goal = await saveGoal({ name: "Japan", kind: "travel", targetMinor: 10000000, currency: "INR" });
    expect(goal.ok).toBe(true);
    await contributeToGoal(goal.id!, { amountMinor: 1000, date: anchor, accountId: "bank" });
    expect(await deleteGoal(goal.id!)).toMatchObject({ ok: true });
    expect((await getDb().goals.get(goal.id!))!.archived).toBe(true);

    const bill = await saveBill({ name: "Rent", kind: "rent", amountMinor: 1800000, currency: "INR", frequency: "monthly", interval: 1, dueDay: 1, startDate: "2026-01-01", accountId: "bank", active: true });
    expect(bill.ok).toBe(true);
    expect(await getDb().bills.get(bill.id!)).toMatchObject({ dueMonth: null, weekday: null, endDate: null, categoryId: null, note: null });
    const paid = await payBill(bill.id!, { dueDate: "2026-03-01", paidOn: "2026-02-28" });
    expect(paid.ok).toBe(true);
    // A bill with payment history is never deleted: it is set inactive so the
    // payment record and its ledger row survive as financial history.
    const removed = await deleteBill(bill.id!);
    expect(removed).toMatchObject({ ok: true, archived: true });
    expect((await getDb().bills.get(bill.id!))!.active).toBe(false);
    expect(await getDb().billPayments.count()).toBe(1);
    // A bill that was never paid is deleted outright.
    const unpaid = await saveBill({ name: "Gym", kind: "membership", amountMinor: 90000, currency: "INR", frequency: "monthly", interval: 1, dueDay: 5, startDate: "2026-01-01", accountId: "bank", active: true });
    expect(await deleteBill(unpaid.id!)).toMatchObject({ ok: true, archived: false });
    expect(await getDb().bills.get(unpaid.id!)).toBeUndefined();
  });
});

describe("bill payments", () => {
  beforeEach(seed);

  it("records a payment once per due date and can undo it", async () => {
    const bill = (await saveBill({ name: "Rent", kind: "rent", amountMinor: 1800000, currency: "INR", frequency: "monthly", interval: 1, dueDay: 1, startDate: "2026-01-01", accountId: "bank", categoryId: "housing", active: true })).id!;
    const paid = await payBill(bill, { dueDate: "2026-03-01", paidOn: "2026-02-28" });
    expect(paid.ok).toBe(true);
    expect(await getDb().transactions.get(paid.id!)).toMatchObject({ type: "expense", amountMinor: 1800000, billId: bill, date: "2026-02-28", categoryId: "housing", source: "bill" });
    expect(await getDb().billPayments.get(paid.paymentId!)).toMatchObject({ billId: bill, transactionId: paid.id, dueDate: "2026-03-01" });

    const again = await payBill(bill, { dueDate: "2026-03-01", paidOn: "2026-03-01" });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error).toMatch(/already marked paid/);

    const stored = (await getDb().bills.toArray())[0]!;
    expect(billOverview([stored], await getDb().billPayments.toArray(), anchor, 30).overdue).toHaveLength(0);

    await unpayBill(paid.paymentId!);
    expect(await getDb().billPayments.count()).toBe(0);
    expect(await getDb().transactions.count()).toBe(0);
    expect(billOverview([stored], [], anchor, 30).overdue.map((o) => o.dueDate)).toEqual(["2026-03-01"]);
  });

  it("books EMIs against the loan and card bills as transfers", async () => {
    const before = await snapshot();
    const emi = (await saveBill({ name: "Car loan", kind: "emi", amountMinor: 100000, currency: "INR", frequency: "monthly", interval: 1, dueDay: 5, startDate: "2026-01-01", accountId: "bank", active: true })).id!;
    const paid = await payBill(emi, { dueDate: "2026-03-05", paidOn: "2026-03-05", counterAccountId: "loan" });
    expect(paid.ok).toBe(true);
    expect(await getDb().transactions.get(paid.id!)).toMatchObject({ type: "loan_repayment", counterAccountId: "loan" });
    expect((await snapshot()).balances.get("loan")).toBe(50000000 - 100000);

    const cardBill = (await saveBill({ name: "Card bill", kind: "credit_card", amountMinor: 200000, currency: "INR", frequency: "monthly", interval: 1, dueDay: 15, startDate: "2026-01-01", accountId: "bank", active: true })).id!;
    const settled = await payBill(cardBill, { dueDate: "2026-03-15", paidOn: "2026-03-10", counterAccountId: "card" });
    expect(settled.ok).toBe(true);
    expect(await getDb().transactions.get(settled.id!)).toMatchObject({ type: "transfer", counterAccountId: "card" });
    const after = await snapshot();
    expect(after.balances.get("card")).toBe(0);
    // Paying down what is owed moves money between accounts; it is not spending.
    expect(after.nw.netWorthMinor).toBe(before.nw.netWorthMinor);
  });

  it("books income bills as income", async () => {
    const salary = (await saveBill({ name: "Salary", kind: "income", amountMinor: 8000000, currency: "INR", frequency: "monthly", interval: 1, dueDay: 1, startDate: "2026-01-01", accountId: "bank", categoryId: "income_salary", active: true })).id!;
    const paid = await payBill(salary, { dueDate: "2026-03-01", paidOn: "2026-03-01" });
    expect(await getDb().transactions.get(paid.id!)).toMatchObject({ type: "income", categoryId: "income_salary" });
  });
});

describe("goals", () => {
  beforeEach(seed);

  it("moves money into a virtual vault without changing net worth", async () => {
    const goal = (await saveGoal({ name: "Japan", kind: "travel", targetMinor: 10000000, currency: "INR", targetDate: "2026-12-31" })).id!;
    const before = await snapshot();
    expect(before.nw.netWorthMinor).toBe(10000000 + 50000 - 200000 - 50000000);

    const contribution = await contributeToGoal(goal, { amountMinor: 500000, date: "2026-03-05", accountId: "bank" });
    expect(contribution.ok).toBe(true);
    const after = await snapshot();
    expect(after.balances.get("bank")).toBe(9500000);
    expect(after.nw.goalVaultMinor).toBe(500000);
    expect(after.nw.netWorthMinor).toBe(before.nw.netWorthMinor);
    // The reserved money is already out of the bank balance, which is what can still be spent.
    expect(after.nw.liquidMinor).toBe(before.nw.liquidMinor - 500000);

    const withdrawal = await withdrawFromGoal(goal, { amountMinor: 200000, date: "2026-03-12", accountId: "bank" });
    expect(withdrawal.ok).toBe(true);
    const final = await snapshot();
    expect(final.balances.get("bank")).toBe(9700000);
    expect(final.nw.goalVaultMinor).toBe(300000);
    expect(final.nw.netWorthMinor).toBe(before.nw.netWorthMinor);

    const status = goalStatus((await getDb().goals.get(goal))!, final.txs, anchor);
    expect(status.savedMinor).toBe(300000);
    expect(status.contributionCount).toBe(1);
    expect(status.history.find((h) => h.monthKey === "2026-03")).toMatchObject({ contributedMinor: 300000, cumulativeMinor: 300000 });
  });

  it("keeps money in a linked account instead of the vault", async () => {
    const goal = (await saveGoal({ name: "Emergency fund", kind: "emergency_fund", targetMinor: 30000000, currency: "INR", accountId: "cash" })).id!;
    expect((await contributeToGoal(goal, { amountMinor: 5000, date: anchor, accountId: "bank" })).ok).toBe(true);
    const state = await snapshot();
    expect(state.balances.get("cash")).toBe(55000);
    expect(state.nw.goalVaultMinor).toBe(0);
    expect((await getDb().transactions.toArray())[0]).toMatchObject({ type: "goal_contribution", counterAccountId: "cash", goalId: goal, source: "goal" });
  });

  it("refuses contributions to an archived goal and requires a goal", async () => {
    const goal = (await saveGoal({ name: "Old", kind: "custom", targetMinor: 100, currency: "INR", archived: true })).id!;
    expect((await contributeToGoal(goal, { amountMinor: 10, date: anchor, accountId: "bank" })).ok).toBe(false);
    expect((await contributeToGoal("missing", { amountMinor: 10, date: anchor, accountId: "bank" })).ok).toBe(false);
    expect(await getDb().transactions.count()).toBe(0);
  });
});

describe("recurring series", () => {
  beforeEach(seed);

  const weekly = {
    name: "Cleaning",
    type: "expense" as const,
    amountMinor: 3000,
    currency: "INR" as const,
    categoryId: "housing",
    subcategoryId: "home_services",
    description: "Cleaning help",
    accountId: "bank",
    frequency: "weekly" as const,
    interval: 1,
    weekday: 6,
    startDate: "2026-03-01",
    active: true
  };

  it("generates each instance once and continues from where it stopped", async () => {
    const series = (await saveRecurring(weekly)).id!;
    expect(await getDb().recurringSeries.get(series)).toMatchObject({ dayOfMonth: null, endDate: null, lastGeneratedDate: null });

    const first = await generateRecurringInstances(anchor);
    expect(first).toMatchObject({ created: 2, skipped: 0, series: 1 });
    expect((await getDb().transactions.toArray()).map((tx) => tx.date).sort()).toEqual(["2026-03-07", "2026-03-14"]);
    expect((await getDb().recurringSeries.get(series))!.lastGeneratedDate).toBe("2026-03-14");

    expect(await generateRecurringInstances(anchor)).toMatchObject({ created: 0, skipped: 0 });
    const later = await generateRecurringInstances("2026-03-31");
    expect(later.created).toBe(2);
    expect(await getDb().transactions.count()).toBe(4);
    expect((await getDb().transactions.where("seriesId").equals(series).toArray()).every((tx) => tx.source === "recurring" && tx.subcategoryId === "home_services")).toBe(true);
  });

  it("previews upcoming dates and skips inactive series", async () => {
    const series = await getDb().recurringSeries.get((await saveRecurring(weekly)).id!);
    expect(upcomingInstances(series!, anchor, 3)).toEqual(["2026-03-21", "2026-03-28", "2026-04-04"]);
    await saveRecurring({ ...weekly, name: "Old", active: false });
    expect((await generateRecurringInstances(anchor)).series).toBe(1);
  });
});

describe("accounts", () => {
  beforeEach(seed);

  it("moves money between accounts without touching spending", async () => {
    const transfer = await recordTransfer("bank", "cash", 2500, "2026-03-10", "ATM");
    expect(transfer.ok).toBe(true);
    const state = await snapshot();
    expect(state.balances.get("bank")).toBe(9997500);
    expect(state.balances.get("cash")).toBe(52500);
    expect(state.nw.netWorthMinor).toBe(10000000 + 50000 - 200000 - 50000000);
    expect(await getDb().transactions.get(transfer.id!)).toMatchObject({ type: "transfer", currency: "INR", counterAccountId: "cash", note: "ATM" });
    expect((await recordTransfer("missing", "cash", 1, anchor)).ok).toBe(false);
  });

  it("reconciles an account with the difference as an adjustment", async () => {
    const first = await reconcileAccount("bank", 11234500, anchor, "Matched with passbook");
    expect(first).toMatchObject({ ok: true, ledgerMinor: 10000000, differenceMinor: 1234500 });
    expect(await getDb().transactions.get(first.id!)).toMatchObject({ type: "adjustment", direction: "in", amountMinor: 1234500, source: "adjustment" });

    const second = await reconcileAccount("bank", 11234500, anchor, "Check again");
    expect(second).toMatchObject({ ok: true, id: null, differenceMinor: 0 });
    expect(await getDb().transactions.count()).toBe(1);

    const lower = await reconcileAccount("cash", 40000, anchor, "Counted");
    expect(lower.differenceMinor).toBe(-10000);
    expect((await snapshot()).balances.get("cash")).toBe(40000);
    expect((await reconcileAccount("missing", 1, anchor, "")).ok).toBe(false);
  });

  it("lists every row that touched an account, newest first", async () => {
    await recordTransfer("bank", "cash", 100, "2026-03-10");
    await contributeToGoal((await saveGoal({ name: "Trip", kind: "travel", targetMinor: 1000, currency: "INR" })).id!, { amountMinor: 100, date: "2026-03-15", accountId: "bank" });
    const cash = await accountHistory("cash");
    expect(cash).toHaveLength(1);
    expect(cash[0]).toMatchObject({ type: "transfer", counterAccountId: "cash" });
    expect((await accountHistory("bank")).map((tx) => tx.date)).toEqual(["2026-03-15", "2026-03-10"]);
  });
});
