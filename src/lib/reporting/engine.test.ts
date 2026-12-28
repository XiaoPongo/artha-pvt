import { describe, expect, it } from "vitest";
import type { Account, Goal, Transaction } from "@/types/finance";
import { computeBalances } from "@/lib/finance/ledger";
import { cashFlow, categoryBreakdown, detectRecurring, leafRows, lifestyleInflation, merchantBreakdown, monthlySeries, netWorthSeries, periodReport, resolvePeriod, totals, trend, yearlySummary } from "./engine";

function account(id: string, type: Account["type"], openingMinor = 0): Account {
  return { id, name: id, type, currency: "INR", openingMinor, creditLimitMinor: null, institution: null, billingDay: null, note: null, includeInNetWorth: true, archived: false, valuationMode: "ledger", createdAt: 0, updatedAt: 0 };
}

const accounts = [account("bank", "savings", 10000000), account("card", "credit_card"), account("wallet", "wallet"), account("loan", "loan", 500000)];
const goals: Goal[] = [{ id: "g1", name: "Trip", kind: "travel", targetMinor: 100000, currency: "INR", targetDate: null, accountId: null, note: null, archived: false, createdAt: 0, updatedAt: 0 }];

let seq = 0;
function tx(partial: Partial<Transaction> & { amountMinor: number; type: Transaction["type"]; date: string }): Transaction {
  seq += 1;
  return {
    id: `t${seq}`,
    currency: "INR",
    categoryId: null,
    subcategoryId: null,
    merchant: null,
    description: "row",
    time: null,
    accountId: "bank",
    counterAccountId: null,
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
    updatedAt: 0,
    ...partial
  };
}

const rows: Transaction[] = [
  tx({ type: "income", amountMinor: 8000000, date: "2026-02-01", categoryId: "income_salary", subcategoryId: "salary", description: "Salary" }),
  tx({ type: "income", amountMinor: 8000000, date: "2026-03-01", categoryId: "income_salary", subcategoryId: "salary", description: "Salary" }),
  tx({ type: "expense", amountMinor: 300000, date: "2026-02-10", categoryId: "food", subcategoryId: "groceries", merchant: "DMart", description: "Groceries" }),
  tx({ type: "expense", amountMinor: 2000000, date: "2026-03-02", categoryId: "housing", subcategoryId: "rent", description: "Rent" }),
  tx({ type: "expense", amountMinor: 350000, date: "2026-03-05", categoryId: "food", subcategoryId: "groceries", merchant: "DMart", description: "Groceries" }),
  tx({ type: "expense", amountMinor: 120000, date: "2026-03-08", categoryId: "food", subcategoryId: "dining_out", merchant: "Swiggy", description: "Dinner" }),
  tx({ type: "refund", amountMinor: 30000, date: "2026-03-09", categoryId: "food", subcategoryId: "food_delivery", merchant: "Swiggy", description: "Refund" }),
  tx({ type: "transfer", amountMinor: 1500000, date: "2026-03-10", counterAccountId: "card", description: "Card payment" }),
  tx({ id: "split", type: "expense", amountMinor: 100000, date: "2026-03-12", merchant: "Big Bazaar", description: "Big Bazaar" }),
  tx({ id: "split/1", type: "expense", amountMinor: 60000, date: "2026-03-12", parentId: "split", categoryId: "food", subcategoryId: "groceries", description: "Groceries" }),
  tx({ id: "split/2", type: "expense", amountMinor: 40000, date: "2026-03-12", parentId: "split", categoryId: "housing", subcategoryId: "home_goods", description: "Household" }),
  tx({ id: "emi", type: "loan_repayment", amountMinor: 20000, date: "2026-03-15", counterAccountId: "loan", description: "Car loan EMI" }),
  tx({ id: "emi/1", type: "loan_repayment", amountMinor: 15000, date: "2026-03-15", parentId: "emi", description: "Principal" }),
  tx({ id: "emi/2", type: "loan_repayment", amountMinor: 5000, date: "2026-03-15", parentId: "emi", categoryId: "finance_costs", subcategoryId: "interest", description: "Interest" }),
  tx({ type: "goal_contribution", amountMinor: 5000, date: "2026-03-20", goalId: "g1", description: "Trip fund" }),
  tx({ type: "expense", amountMinor: 29900, date: "2026-01-10", categoryId: "entertainment", subcategoryId: "streaming", merchant: "Netflix", description: "Netflix" }),
  tx({ type: "expense", amountMinor: 29900, date: "2026-02-10", categoryId: "entertainment", subcategoryId: "streaming", merchant: "Netflix", description: "Netflix" }),
  tx({ type: "expense", amountMinor: 29900, date: "2026-03-10", categoryId: "entertainment", subcategoryId: "streaming", merchant: "Netflix", description: "Netflix" })
];

const leaves = leafRows(rows);
const march = rows.filter((r) => r.date.startsWith("2026-03"));
const marchLeaves = leafRows(march);

describe("periods", () => {
  it("resolves the current and previous month", () => {
    const p = resolvePeriod("month", "2026-03-18");
    expect(p.start).toBe("2026-03-01");
    expect(p.end).toBe("2026-03-31");
    expect(p.monthKeys).toEqual(["2026-03"]);
    expect(p.previous.start).toBe("2026-02-01");
    expect(p.previous.end).toBe("2026-02-28");
    expect(resolvePeriod("previous_month", "2026-03-18").label).toBe("Feb 2026");
  });

  it("resolves rolling 3 and 6 month windows", () => {
    const p = resolvePeriod("last_3_months", "2026-03-18");
    expect(p.monthKeys).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(p.previous.start).toBe("2025-10-01");
    expect(p.previous.end).toBe("2025-12-31");
    expect(resolvePeriod("last_6_months", "2026-03-18").monthKeys).toHaveLength(6);
  });

  it("resolves the Indian financial year (April to March)", () => {
    const fy = resolvePeriod("fy", "2026-03-18");
    expect(fy.start).toBe("2025-04-01");
    expect(fy.end).toBe("2026-03-31");
    expect(fy.label).toBe("FY 2025–26");
    expect(fy.monthKeys).toHaveLength(12);
    expect(resolvePeriod("fy", "2026-04-01").label).toBe("FY 2026–27");
  });

  it("resolves calendar years and custom ranges", () => {
    expect(resolvePeriod("calendar_year", "2026-03-18").start).toBe("2026-01-01");
    const custom = resolvePeriod("custom", "2026-03-18", { from: "2026-03-05", to: "2026-03-15" });
    expect(custom.previous).toMatchObject({ start: "2026-02-22", end: "2026-03-04" });
  });
});

describe("classification", () => {
  it("uses split parts and never counts the split parent as well", () => {
    const splitParts = leaves.filter((l) => l.splitParentId === "split");
    expect(splitParts.map((l) => l.amountMinor)).toEqual([60000, 40000]);
    expect(leaves.some((l) => l.tx.id === "split")).toBe(false);
  });

  it("reports the interest inside an EMI as spending and the rest as financing", () => {
    const interest = leaves.find((l) => l.tx.id === "emi/2");
    const principal = leaves.find((l) => l.tx.id === "emi/1");
    expect(interest!.flow).toBe("expense");
    expect(principal!.flow).toBe("financing");
  });

  it("reduces the loan only by the principal part of a split repayment", () => {
    const balances = computeBalances(rows, accounts);
    expect(balances.get("loan")).toBe(500000 - 15000);
  });
});

describe("totals", () => {
  it("keeps transfers out of income and expense and nets refunds against spending", () => {
    const t = totals(marchLeaves);
    expect(t.incomeMinor).toBe(8000000);
    expect(t.grossExpenseMinor).toBe(2000000 + 350000 + 120000 + 60000 + 40000 + 5000 + 29900);
    expect(t.refundsMinor).toBe(30000);
    expect(t.expenseMinor).toBe(t.grossExpenseMinor - 30000);
    expect(t.savingsMinor).toBe(8000000 - t.expenseMinor);
    expect(t.savingsRate).toBeCloseTo(t.savingsMinor / 8000000, 6);
    expect(t.transferMinor).toBe(1500000);
    expect(t.financingMinor).toBe(15000);
    expect(t.goalMinor).toBe(5000);
    expect(t.largestExpense?.tx.description).toBe("Rent");
    expect(t.expenseCount).toBe(7);
  });

  it("reports a null savings rate when a period has no income", () => {
    expect(totals(leafRows(rows.filter((r) => r.type === "expense"))).savingsRate).toBeNull();
  });
});

describe("breakdowns and trends", () => {
  it("nets refunds inside their category and sorts categories by spend", () => {
    const buckets = categoryBreakdown(marchLeaves);
    expect(buckets[0]!.categoryId).toBe("housing");
    expect(buckets[0]!.amountMinor).toBe(2000000 + 40000);
    const food = buckets.find((b) => b.categoryId === "food")!;
    expect(food.amountMinor).toBe(350000 + 60000 + 120000 - 30000);
    expect(food.subcategories.map((s) => s.subcategoryId).sort()).toEqual(["dining_out", "food_delivery", "groceries"]);
    expect(buckets.find((b) => b.categoryId === "finance_costs")!.amountMinor).toBe(5000);
    const shares = buckets.reduce((acc, b) => acc + b.share, 0);
    expect(shares).toBeCloseTo(1, 6);
  });

  it("ranks merchants by spending", () => {
    const merchants = merchantBreakdown(marchLeaves);
    expect(merchants[0]!.merchant).toBe("DMart");
    expect(merchants[0]!.amountMinor).toBe(350000);
    // The split inherits its parent's store; unnamed rows are listed last.
    expect(merchants.find((m) => m.merchant === "Big Bazaar")!.amountMinor).toBe(100000);
    expect(merchants[merchants.length - 1]!.merchant).toBe("Other");
    expect(merchants[merchants.length - 1]!.amountMinor).toBe(2000000 + 5000);
  });

  it("builds a daily trend that sums back to the period totals", () => {
    const period = resolvePeriod("month", "2026-03-18");
    const daily = trend(marchLeaves, period);
    expect(daily).toHaveLength(31);
    expect(daily.reduce((acc, b) => acc + b.expenseMinor, 0)).toBe(totals(marchLeaves).grossExpenseMinor);
    expect(daily.reduce((acc, b) => acc + b.incomeMinor, 0)).toBe(8000000);
  });

  it("switches to weekly and monthly buckets for longer periods", () => {
    expect(trend(leaves, resolvePeriod("last_3_months", "2026-03-18")).length).toBeGreaterThan(4);
    expect(trend(leaves, resolvePeriod("fy", "2026-03-18")).every((b) => b.key.startsWith("202"))).toBe(true);
  });

  it("produces a monthly series with empty months included", () => {
    const series = monthlySeries(leaves, "2026-01", "2026-03");
    expect(series.map((m) => m.monthKey)).toEqual(["2026-01", "2026-02", "2026-03"]);
    expect(series[0]!.incomeMinor).toBe(0);
    expect(series[2]!.savingsMinor).toBe(8000000 - totals(marchLeaves).expenseMinor);
  });

  it("groups cash flow into weekly buckets", () => {
    const flow = cashFlow(marchLeaves, resolvePeriod("month", "2026-03-18"));
    expect(flow.reduce((acc, b) => acc + b.outflowMinor, 0)).toBe(totals(marchLeaves).grossExpenseMinor);
    expect(flow.reduce((acc, b) => acc + b.inflowMinor, 0)).toBe(8000000 + 30000);
  });

  it("summarises a calendar year", () => {
    const y = yearlySummary(leaves, 2026);
    expect(y.incomeMinor).toBe(16000000);
    expect(y.months).toHaveLength(12);
  });

  it("compares the period with the one before it", () => {
    const report = periodReport(leaves, resolvePeriod("month", "2026-03-18"));
    expect(report.previousTotals.expenseMinor).toBe(300000 + 29900);
    const housing = report.categories.find((c) => c.categoryId === "food")!;
    expect(housing.previousMinor).toBe(300000);
    expect(housing.change).toBeCloseTo((housing.amountMinor - 300000) / 300000, 6);
  });
});

describe("net worth history", () => {
  it("tracks month-end net worth including virtual goals", () => {
    const series = netWorthSeries(rows, accounts, [], goals, "2026-03-31", 3);
    expect(series.map((p) => p.label)).toEqual(["Jan 2026", "Feb 2026", "Mar 2026"]);
    const last = series[2]!;
    const balances = computeBalances(rows, accounts);
    // The card payment left the card with a credit balance, which counts as an asset.
    const expectedAssets = balances.get("bank")! + balances.get("card")! * -1 + 5000;
    expect(last.assetsMinor).toBe(expectedAssets);
    expect(last.liabilitiesMinor).toBe(485000);
    expect(last.netWorthMinor).toBe(expectedAssets - 485000);
    expect(last.goalVaultMinor).toBe(5000);
  });
});

describe("recurring and lifestyle", () => {
  it("detects a monthly subscription from three consistent charges", () => {
    const recurring = detectRecurring(leaves, "2026-03-18");
    const netflix = recurring.find((r) => r.name === "Netflix")!;
    expect(netflix.cadence).toBe("monthly");
    expect(netflix.averageMinor).toBe(29900);
    expect(netflix.monthlyMinor).toBe(29900);
    expect(recurring.some((r) => r.name === "DMart")).toBe(false);
  });

  it("compares discretionary spending across two 3-month windows", () => {
    const li = lifestyleInflation(leaves, "2026-03-18");
    // Dining out once (₹1,200) plus three months of streaming (₹299 each), per month.
    expect(li.recentMonthlyMinor).toBe((120000 + 29900 * 3) / 3);
    expect(li.priorMonthlyMinor).toBe(0);
    expect(li.change).toBeNull();
    expect(li.drivers[0]).toMatchObject({ subcategoryId: "dining_out", changeMinor: 40000 });
    expect(li.drivers[1]).toMatchObject({ subcategoryId: "streaming", changeMinor: 29900 });
  });
});
