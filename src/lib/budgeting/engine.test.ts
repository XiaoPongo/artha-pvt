import { describe, expect, it } from "vitest";
import type { Budget, Transaction } from "@/types/finance";
import { budgetStatus, budgetSummary, budgetWindow, previousWindows } from "./engine";

function budget(partial: Partial<Budget> & { amountMinor: number }): Budget {
  return {
    id: "b1",
    name: "Food",
    period: "monthly",
    currency: "INR",
    categoryId: "food",
    subcategoryId: null,
    strategy: "simple",
    savingsMinor: null,
    rollover: false,
    rolloverStart: null,
    startDate: null,
    endDate: null,
    allocations: [],
    active: true,
    createdAt: 0,
    updatedAt: 0,
    ...partial
  };
}

let seq = 0;
function tx(type: Transaction["type"], amountMinor: number, date: string, categoryId: string | null = "food", extra: Partial<Transaction> = {}): Transaction {
  seq += 1;
  return {
    id: `t${seq}`,
    currency: "INR",
    categoryId,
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
    ...extra,
    type,
    amountMinor,
    date
  };
}

const anchor = "2026-03-18";
const rows: Transaction[] = [
  tx("expense", 200000, "2026-02-04"),
  tx("expense", 350000, "2026-03-03", "food", { subcategoryId: "groceries", allocation: "Home" }),
  tx("expense", 120000, "2026-03-08", "food", { allocation: "Self" }),
  tx("refund", 30000, "2026-03-09"),
  tx("expense", 2000000, "2026-03-02", "housing"),
  tx("income", 8000000, "2026-03-01", "income_salary")
];

describe("budget windows", () => {
  it("uses the calendar month for monthly budgets", () => {
    expect(budgetWindow(budget({ amountMinor: 1 }), anchor)).toMatchObject({ start: "2026-03-01", end: "2026-03-31", label: "Mar 2026" });
  });

  it("uses Monday to Sunday weeks for weekly budgets", () => {
    expect(budgetWindow(budget({ amountMinor: 1, period: "weekly" }), anchor)).toMatchObject({ start: "2026-03-16", end: "2026-03-22" });
    expect(budgetWindow(budget({ amountMinor: 1, period: "weekly" }), "2026-03-15")).toMatchObject({ start: "2026-03-09", end: "2026-03-15" });
  });

  it("lists earlier windows oldest first", () => {
    expect(previousWindows(budget({ amountMinor: 1 }), anchor, 2).map((w) => w.start)).toEqual(["2026-01-01", "2026-02-01"]);
    expect(previousWindows(budget({ amountMinor: 1, period: "weekly" }), anchor, 1)[0]).toMatchObject({ start: "2026-03-09", end: "2026-03-15" });
  });

  it("falls back to the month for custom budgets without dates", () => {
    expect(budgetWindow(budget({ amountMinor: 1, period: "custom", startDate: null, endDate: null }), anchor).start).toBe("2026-03-01");
    expect(budgetWindow(budget({ amountMinor: 1, period: "custom", startDate: "2026-03-10", endDate: "2026-03-20" }), anchor)).toMatchObject({ start: "2026-03-10", end: "2026-03-20" });
  });
});

describe("budget status", () => {
  it("nets refunds and measures pace against the days elapsed", () => {
    const status = budgetStatus(budget({ amountMinor: 500000 }), rows, anchor);
    expect(status.spentMinor).toBe(350000 + 120000 - 30000);
    expect(status.limitMinor).toBe(500000);
    expect(status.remainingMinor).toBe(60000);
    expect(status.usedFraction).toBeCloseTo(440000 / 500000, 6);
    expect(status.elapsedFraction).toBeCloseTo(18 / 31, 6);
    expect(status.daysLeft).toBe(13);
    expect(status.projectedMinor).toBe(Math.round(440000 / (18 / 31)));
    expect(status.status).toBe("warning");
    expect(status.pace).toBe("fast");
    expect(status.history.map((h) => h.window.start)).toEqual(["2025-09-01", "2025-10-01", "2025-11-01", "2025-12-01", "2026-01-01", "2026-02-01"]);
    expect(status.history.find((h) => h.window.start === "2026-02-01")).toMatchObject({ spentMinor: 200000, limitMinor: 500000 });
  });

  it("carries unspent money forward for rollover budgets", () => {
    const status = budgetStatus(budget({ amountMinor: 500000, rollover: true, rolloverStart: "2026-02-01" }), rows, anchor);
    expect(status.carriedMinor).toBe(300000);
    expect(status.limitMinor).toBe(800000);
    expect(status.status).toBe("ok");
  });

  it("does not carry money from before the rollover start month", () => {
    const status = budgetStatus(budget({ amountMinor: 500000, rollover: true, rolloverStart: "2026-03-01" }), rows, anchor);
    expect(status.carriedMinor).toBe(0);
  });

  it("limits savings-first budgets to income minus the set-aside", () => {
    const status = budgetStatus(budget({ amountMinor: 8000000, categoryId: null, strategy: "savings_first", savingsMinor: 2000000 }), rows, anchor);
    expect(status.baseLimitMinor).toBe(6000000);
    expect(status.spentMinor).toBe(2000000 + 440000);
  });

  it("tracks named shares and unassigned money for zero-based budgets", () => {
    const status = budgetStatus(
      budget({
        amountMinor: 500000,
        strategy: "zero_based",
        allocations: [
          { id: "a1", name: "Home", amountMinor: 300000 },
          { id: "a2", name: "Self", amountMinor: 100000 }
        ]
      }),
      rows,
      anchor
    );
    expect(status.allocations.map((a) => a.spentMinor)).toEqual([350000, 120000]);
    expect(status.unassignedMinor).toBe(100000);
  });

  it("scopes subcategory budgets and matches only that subcategory", () => {
    const groceries = budgetStatus(budget({ amountMinor: 1000000, categoryId: "food", subcategoryId: "groceries" }), rows, anchor);
    expect(groceries.spentMinor).toBe(350000);
  });

  it("summarises category budgets when there is no overall budget", () => {
    const statuses = [
      budgetStatus(budget({ id: "food", amountMinor: 500000 }), rows, anchor),
      budgetStatus(budget({ id: "home", amountMinor: 2500000, categoryId: "housing" }), rows, anchor),
      budgetStatus(budget({ id: "groceries", amountMinor: 400000, categoryId: "food", subcategoryId: "groceries" }), rows, anchor)
    ];
    const summary = budgetSummary(statuses);
    expect(summary.source).toBe("categories");
    expect(summary.budgetsIncluded).toBe(2);
    expect(summary.limitMinor).toBe(3000000);
    expect(summary.spentMinor).toBe(2440000);
    const withOverall = [...statuses, budgetStatus(budget({ id: "all", amountMinor: 9000000, categoryId: null }), rows, anchor)];
    expect(budgetSummary(withOverall)).toMatchObject({ source: "overall", limitMinor: 9000000, spentMinor: 2440000 });
  });

  it("reports budgets that have not started or already ended", () => {
    const custom = { period: "custom" as const };
    expect(budgetStatus(budget({ amountMinor: 1, ...custom, startDate: "2026-04-01", endDate: "2026-04-30" }), rows, "2026-03-18").status).toBe("scheduled");
    expect(budgetStatus(budget({ amountMinor: 1, ...custom, startDate: "2026-02-01", endDate: "2026-02-28" }), rows, "2026-03-18").status).toBe("closed");
    expect(budgetStatus(budget({ amountMinor: 700000, ...custom, startDate: "2026-02-01", endDate: "2026-02-28" }), rows, "2026-02-10").status).toBe("ok");
  });
});
