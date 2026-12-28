import { beforeEach, describe, expect, it } from "vitest";
import { DEMO_ACCOUNT, DEMO_PREFIX, buildDemoLedger, hasDemoData, removeDemoData, seedDemoData } from "./seed";
import { getDb, getMeta } from "@/lib/db/schema";
import { getSettings } from "@/lib/db/settings";
import { checkIntegrity, computeBalances, goalVaultTotal, netWorth } from "@/lib/finance/ledger";
import { generateRecurringInstances } from "@/lib/finance/workflows";
import { createTransaction } from "@/lib/transactions/service";
import { goalStatus } from "@/lib/finance/goals";
import { resolvePeriod, leafRows, rowsInPeriod, totals, categoryBreakdown } from "@/lib/reporting/engine";
import { budgetStatus } from "@/lib/budgeting/engine";
import { billOverview } from "@/lib/finance/bills";

const TODAY = "2026-12-24";

describe("demo ledger", () => {
  beforeEach(async () => {
    localStorage.clear();
  });

  it("is deterministic and every row is marked as demo", () => {
    const first = buildDemoLedger(TODAY);
    const second = buildDemoLedger(TODAY);
    expect(second).toEqual(first);
    for (const tx of first.transactions) {
      expect(tx.source).toBe("demo");
      expect(tx.id.startsWith(DEMO_PREFIX)).toBe(true);
      expect(tx.date <= TODAY).toBe(true);
      expect(tx.date >= "2026-06-01").toBe(true);
    }
    for (const group of [first.accounts, first.budgets, first.goals, first.bills, first.recurring, first.valuations]) {
      for (const row of group) expect(row.id.startsWith(DEMO_PREFIX)).toBe(true);
    }
    const accounts = new Map(first.accounts.map((account) => [account.id, account]));
    expect(checkIntegrity(first.transactions, accounts)).toEqual([]);
    expect(first.transactions.length).toBeGreaterThan(250);
  });

  it("keeps balances consistent and cards owed, not owned", () => {
    const demo = buildDemoLedger(TODAY);
    const balances = computeBalances(demo.transactions, demo.accounts);
    console.log(
      "BALANCES",
      JSON.stringify(
        demo.accounts.map((account) => ({ name: account.name, balance: balances.get(account.id)! / 100 })),
        null,
        0
      )
    );
    expect(balances.get(DEMO_ACCOUNT.bank)!).toBeGreaterThan(0);
    expect(balances.get(DEMO_ACCOUNT.cash)!).toBeGreaterThanOrEqual(0);
    expect(balances.get(DEMO_ACCOUNT.wallet)!).toBeGreaterThanOrEqual(0);
    // The loan only shrinks by the principal part of each EMI.
    const emis = demo.transactions.filter((tx) => tx.billId === "demo-bill-emi" && !tx.parentId);
    const principal = emis.reduce((sum, tx) => sum + tx.amountMinor - 293800, 0);
    expect(balances.get(DEMO_ACCOUNT.loan)).toBe(48600000 - principal);
    // Dues on the card equal this month's spending: every earlier statement was settled on the 2nd.
    const thisMonth = demo.transactions.filter((tx) => tx.accountId === DEMO_ACCOUNT.card && tx.date >= "2026-12-01" && !tx.parentId);
    const owed = thisMonth.reduce((sum, tx) => sum + (tx.type === "expense" ? tx.amountMinor : -tx.amountMinor), 0);
    console.log("CARD", JSON.stringify(thisMonth.map((tx) => [tx.date, tx.type, tx.description, tx.amountMinor / 100])), "owed", owed / 100);
    expect(owed).toBeGreaterThan(0);
    expect(balances.get(DEMO_ACCOUNT.card)).toBe(owed);
    const decemberBill = demo.payments.find((payment) => payment.billId === "demo-bill-card" && payment.dueDate.startsWith("2026-12"));
    const novemberSpend = demo.transactions
      .filter((tx) => tx.accountId === DEMO_ACCOUNT.card && tx.date.startsWith("2026-11") && !tx.parentId)
      .reduce((sum, tx) => sum + (tx.type === "expense" ? tx.amountMinor : -tx.amountMinor), 0);
    expect(decemberBill?.amountMinor).toBe(novemberSpend);
    const worth = netWorth(balances, demo.accounts, goalVaultTotal(demo.transactions, new Set(demo.goals.filter((goal) => goal.accountId).map((goal) => goal.id))));
    console.log(
      "NET WORTH",
      JSON.stringify(
        Object.fromEntries(Object.entries(worth).map(([key, value]) => [key, Math.round(value / 100)]))
      )
    );
    expect(worth.netWorthMinor).toBe(worth.assetsMinor - worth.liabilitiesMinor);
    expect(worth.liquidMinor).toBeGreaterThan(0);
  });

  it("seeds, reports and removes cleanly", async () => {
    const summary = await seedDemoData();
    expect(await hasDemoData()).toBe(true);
    expect((await getSettings()).demoData).toBe(true);
    expect((await getSettings()).baseCurrency).toBe("INR");
    expect(await getMeta("user.name", null)).toBe("Meera");
    const db = getDb();
    expect(await db.transactions.count()).toBe(summary.transactions);
    expect(await db.billPayments.count()).toBeGreaterThan(40);
    await seedDemoData();
    expect(await db.transactions.count()).toBe(summary.transactions);

    const transactions = await db.transactions.toArray();
    const accounts = await db.accounts.toArray();
    const goals = await db.goals.toArray();
    const leaves = leafRows(transactions);
    const period = resolvePeriod("month", TODAY);
    const month = totals(rowsInPeriod(leaves, period.start, period.end));
    const previous = totals(rowsInPeriod(leaves, period.previous.start, period.previous.end));
    console.log("MONTH", JSON.stringify({ start: period.start, income: month.incomeMinor / 100, expense: month.expenseMinor / 100, savings: month.savingsMinor / 100, rate: month.savingsRate, prevExpense: previous.expenseMinor / 100 }));
    console.log("CATEGORIES", JSON.stringify(categoryBreakdown(rowsInPeriod(leaves, period.start, period.end), rowsInPeriod(leaves, period.previous.start, period.previous.end)).slice(0, 6).map((bucket) => [bucket.label, bucket.amountMinor / 100])));
    for (const goal of goals) {
      const status = goalStatus(goal, transactions, TODAY);
      console.log("GOAL", JSON.stringify({ name: goal.name, saved: status.savedMinor / 100, target: goal.targetMinor / 100, progress: status.progress, required: status.requiredMonthlyMinor === null ? null : status.requiredMonthlyMinor / 100 }));
    }
    const budgets = await db.budgets.toArray();
    for (const budget of budgets) {
      const status = budgetStatus(budget, transactions, TODAY);
      console.log("BUDGET", JSON.stringify({ name: budget.name, spent: status.spentMinor / 100, limit: status.limitMinor / 100, used: status.usedFraction, pace: status.pace }));
    }
    const overview = billOverview(await db.bills.toArray(), await db.billPayments.toArray(), TODAY);
    console.log("BILLS", JSON.stringify({ upcoming: overview.upcoming.map((occurrence) => [occurrence.bill.name, occurrence.dueDate, occurrence.status, occurrence.payment === null]), overdue: overview.overdue.length, commitments: overview.monthlyCommitmentsMinor / 100 }));

    // Running the recurring generator must not add a second SIP for a seeded month.
    expect((await generateRecurringInstances(TODAY)).created).toBe(0);

    const removal = await removeDemoData();
    expect(removal.transactions).toBe(summary.transactions);
    expect(removal.archived).toEqual([]);
    expect(await db.transactions.count()).toBe(0);
    expect(await db.accounts.count()).toBe(0);
    expect(await db.goals.count()).toBe(0);
    expect(await db.bills.count()).toBe(0);
    expect(await db.budgets.count()).toBe(0);
    expect(await db.billPayments.count()).toBe(0);
    expect(await db.valuations.count()).toBe(0);
    expect(await db.recurringSeries.count()).toBe(0);
    expect((await getSettings()).demoData).toBe(false);
    expect(await hasDemoData()).toBe(false);
  });

  it("keeps the user's own entries and archives what they still use", async () => {
    await seedDemoData();
    const db = getDb();
    const created = await createTransaction({ amountMinor: 25000, currency: "INR", type: "expense", categoryId: "food", description: "My own entry", date: TODAY, accountId: DEMO_ACCOUNT.bank, source: "manual" });
    expect(created.ok).toBe(true);
    const removed = await removeDemoData();
    expect(removed.archived).toEqual(["HDFC Savings"]);
    const remaining = await db.transactions.toArray();
    expect(remaining.map((tx) => tx.description)).toEqual(["My own entry"]);
    const bank = await db.accounts.get(DEMO_ACCOUNT.bank);
    expect(bank?.archived).toBe(true);
    expect(await db.accounts.count()).toBe(1);
  });
});
