import { describe, expect, it } from "vitest";
import type { Bill, BillPayment, Goal, Transaction } from "@/types/finance";
import { goalStatus } from "./goals";
import { billOverview, calendarEvents, monthlyAmountMinor, nextDueDate, occurrences, paymentHistory } from "./bills";
import { affordOneTime, emergencyRunwayMonths, loanEmi, monthsToTarget, projectWealth } from "./simulator";

function contribution(goalId: string, amountMinor: number, date: string): Transaction {
  return {
    id: `${goalId}-${date}`,
    amountMinor,
    currency: "INR",
    type: "goal_contribution",
    categoryId: null,
    subcategoryId: null,
    merchant: null,
    description: "Goal",
    date,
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
    goalId,
    importId: null,
    source: "goal",
    dedupeKey: null,
    createdAt: 0,
    updatedAt: 0
  };
}

const goal: Goal = { id: "g1", name: "Japan trip", kind: "travel", targetMinor: 1000000, currency: "INR", targetDate: "2026-09-30", accountId: null, note: null, archived: false, createdAt: 0, updatedAt: 0 };
const rows = [contribution("g1", 100000, "2026-01-05"), contribution("g1", 100000, "2026-02-05"), contribution("g1", 100000, "2026-03-05")];

function withdrawal(goalId: string, amountMinor: number, date: string): Transaction {
  return { ...contribution(goalId, amountMinor, date), type: "goal_withdrawal", id: `${goalId}-w-${date}` };
}

/** Every number anywhere in the status (history included) must be finite — no Infinity, no NaN. */
function expectAllFinite(status: ReturnType<typeof goalStatus>): void {
  const walk = (value: unknown): void => {
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new Error(`non-finite value in goal status: ${value}`);
    } else if (Array.isArray(value)) {
      value.forEach(walk);
    } else if (value !== null && typeof value === "object") {
      Object.values(value).forEach(walk);
    }
  };
  walk(status);
}

describe("goals", () => {
  it("computes progress from contributions", () => {
    const status = goalStatus(goal, rows, "2026-03-18");
    expect(status.savedMinor).toBe(300000);
    expect(status.progress).toBeCloseTo(0.3, 6);
    expect(status.remainingMinor).toBe(700000);
    expect(status.contributionCount).toBe(3);
    expect(status.firstContributionDate).toBe("2026-01-05");
  });

  it("works out the monthly amount needed to reach the target on time", () => {
    const status = goalStatus(goal, rows, "2026-03-18");
    expect(status.monthsLeft).toBe(7);
    expect(status.requiredMonthlyMinor).toBe(100000);
    expect(status.averageMonthlyMinor).toBe(100000);
    expect(status.onTrack).toBe(true);
  });

  it("estimates completion from the current pace", () => {
    const status = goalStatus(goal, rows, "2026-03-18");
    expect(status.estimatedMonth).toBe("2026-10");
    const slower = goalStatus({ ...goal, targetDate: "2026-05-31" }, rows, "2026-03-18");
    expect(slower.onTrack).toBe(false);
  });

  it("has no date pressure without a target date and flags a finished goal", () => {
    const open = goalStatus({ ...goal, targetDate: null }, rows, "2026-03-18");
    expect(open.monthsLeft).toBeNull();
    expect(open.requiredMonthlyMinor).toBeNull();
    expect(open.onTrack).toBeNull();
    const done = goalStatus({ ...goal, targetMinor: 300000 }, rows, "2026-03-18");
    expect(done.remainingMinor).toBe(0);
    expect(done.onTrack).toBe(true);
    expect(done.estimatedMonth).toBe("2026-03");
  });

  it("builds a monthly history that ends at the saved amount", () => {
    const history = goalStatus(goal, rows, "2026-03-18").history;
    expect(history).toHaveLength(12);
    expect(history[history.length - 1]).toMatchObject({ monthKey: "2026-03", contributedMinor: 100000, cumulativeMinor: 300000 });
  });

  it("an incomplete goal past its target date is explicitly overdue, never infinite", () => {
    const status = goalStatus({ ...goal, targetDate: "2026-01-31" }, rows, "2026-03-18");
    expect(status.savedMinor).toBe(300000);
    expect(status.remainingMinor).toBe(700000);
    expect(status.monthsLeft).toBe(0);
    expect(status.requiredMonthlyMinor).toBeNull();
    expect(status.isOverdue).toBe(true);
    // A missed deadline is definitionally off-track (the old code only got here
    // by comparing a pace against Infinity).
    expect(status.onTrack).toBe(false);
    expectAllFinite(status);
  });

  it("an incomplete goal due today reports no monthly amount instead of dividing by zero", () => {
    const status = goalStatus({ ...goal, targetDate: "2026-03-18" }, rows, "2026-03-18");
    expect(status.monthsLeft).toBe(0);
    expect(status.requiredMonthlyMinor).toBeNull();
    expect(status.isOverdue).toBe(true);
    expect(status.onTrack).toBe(false);
    expectAllFinite(status);
  });

  it("a completed goal past its target date still reports zero remaining and zero required", () => {
    const status = goalStatus({ ...goal, targetDate: "2026-01-31", targetMinor: 300000 }, rows, "2026-03-18");
    expect(status.progress).toBe(1);
    expect(status.remainingMinor).toBe(0);
    expect(status.monthsLeft).toBe(0);
    expect(status.requiredMonthlyMinor).toBe(0);
    expect(status.isOverdue).toBe(false);
    expect(status.onTrack).toBe(true);
    expectAllFinite(status);
  });

  it("keeps goals with net negative contributions (withdrawals exceed deposits) finite", () => {
    const negative = [contribution("g1", 100000, "2026-01-05"), withdrawal("g1", 250000, "2026-02-05")];
    // Future deadline: the deficit inflates what is still required, but every
    // number stays finite and exact.
    const future = goalStatus(goal, negative, "2026-03-18");
    expect(future.savedMinor).toBe(-150000);
    expect(future.progress).toBeCloseTo(-0.15, 6);
    expect(future.remainingMinor).toBe(1150000);
    expect(future.monthsLeft).toBe(7);
    expect(future.requiredMonthlyMinor).toBe(164286);
    expect(future.onTrack).toBe(false);
    expect(future.isOverdue).toBe(false);
    expectAllFinite(future);
    // Past deadline: explicitly overdue, required monthly is null, not Infinity.
    const past = goalStatus({ ...goal, targetDate: "2026-01-31" }, negative, "2026-03-18");
    expect(past.savedMinor).toBe(-150000);
    expect(past.remainingMinor).toBe(1150000);
    expect(past.isOverdue).toBe(true);
    expect(past.requiredMonthlyMinor).toBeNull();
    expect(past.onTrack).toBe(false);
    expectAllFinite(past);
  });

  it("a goal without a target date is never overdue", () => {
    const status = goalStatus({ ...goal, targetDate: null }, rows, "2026-03-18");
    expect(status.monthsLeft).toBeNull();
    expect(status.requiredMonthlyMinor).toBeNull();
    expect(status.isOverdue).toBe(false);
    expect(status.onTrack).toBeNull();
    expectAllFinite(status);
  });
});

function bill(partial: Partial<Bill> & { amountMinor: number; frequency: Bill["frequency"] }): Bill {
  return {
    id: `bill-${partial.amountMinor}-${partial.frequency}`,
    name: "Bill",
    kind: "other",
    currency: "INR",
    interval: 1,
    dueDay: null,
    dueMonth: null,
    weekday: null,
    startDate: "2026-01-01",
    endDate: null,
    categoryId: null,
    accountId: "bank",
    active: true,
    note: null,
    createdAt: 0,
    updatedAt: 0,
    ...partial
  };
}

const rent = bill({ id: "rent", name: "Rent", amountMinor: 1800000, frequency: "monthly", dueDay: 1, startDate: "2026-01-01" });
const cleaner = bill({ id: "cleaner", name: "Cleaner", amountMinor: 3000, frequency: "weekly", weekday: 6, startDate: "2026-01-03" });
const insurance = bill({ id: "insurance", name: "Insurance", amountMinor: 120000, frequency: "yearly", dueMonth: 6, dueDay: 15, startDate: "2026-01-01" });
const quarterly = bill({ id: "tuition", name: "Tuition", amountMinor: 4500, frequency: "quarterly", dueDay: 5, startDate: "2026-01-05" });
const salary = bill({ id: "salary", name: "Salary", amountMinor: 8000000, frequency: "monthly", dueDay: 1, kind: "income" });
const bills = [rent, cleaner, insurance, quarterly, salary];
const anchor = "2026-03-18";

describe("bill schedules", () => {
  it("expands monthly, weekly, yearly and quarterly rules", () => {
    expect(occurrences(rent, "2026-01-01", "2026-04-30")).toEqual(["2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01"]);
    expect(occurrences(cleaner, "2026-03-01", "2026-03-31")).toEqual(["2026-03-07", "2026-03-14", "2026-03-21", "2026-03-28"]);
    expect(occurrences(insurance, "2026-01-01", "2027-12-31")).toEqual(["2026-06-15", "2027-06-15"]);
    expect(occurrences(quarterly, "2026-01-01", "2026-12-31")).toEqual(["2026-01-05", "2026-04-05", "2026-07-05", "2026-10-05"]);
  });

  it("handles shorter months and intervals", () => {
    const thirtyFirst = bill({ amountMinor: 1, frequency: "monthly", dueDay: 31, startDate: "2026-01-31" });
    expect(occurrences(thirtyFirst, "2026-01-01", "2026-03-31")).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
    const everyOther = bill({ amountMinor: 1, frequency: "monthly", dueDay: 10, interval: 2, startDate: "2026-01-10" });
    expect(occurrences(everyOther, "2026-01-01", "2026-06-30")).toEqual(["2026-01-10", "2026-03-10", "2026-05-10"]);
  });

  it("finds the next unpaid due date", () => {
    const paid: BillPayment[] = [{ id: "p1", billId: "rent", transactionId: "t1", dueDate: "2026-04-01", paidOn: "2026-03-30", amountMinor: 1800000 }];
    // The earliest unpaid due date on or after the given day.
    expect(nextDueDate(rent, [], anchor)).toBe("2026-04-01");
    expect(nextDueDate(rent, [], "2026-02-15")).toBe("2026-03-01");
    expect(nextDueDate(rent, paid, "2026-04-01")).toBe("2026-05-01");
  });
});

describe("bill overview", () => {
  const marchRent: BillPayment[] = [{ id: "p1", billId: "rent", transactionId: "t1", dueDate: "2026-03-01", paidOn: "2026-02-28", amountMinor: 1800000 }];

  it("separates upcoming from overdue and marks paid occurrences", () => {
    const overview = billOverview(bills, marchRent, anchor, 14);
    expect(overview.upcoming.map((o) => `${o.bill.id}@${o.dueDate}`)).toEqual(["cleaner@2026-03-21", "cleaner@2026-03-28", "rent@2026-04-01", "salary@2026-04-01"]);
    // Overdue looks back 30 days: the unpaid cleanings since mid-February and
    // the March salary that has not been marked as received.
    expect(overview.overdue.map((o) => `${o.bill.id}@${o.dueDate}`)).toEqual(["cleaner@2026-02-21", "cleaner@2026-02-28", "salary@2026-03-01", "cleaner@2026-03-07", "cleaner@2026-03-14"]);
    expect(overview.upcoming[0]!.daysUntil).toBe(3);
    const events = calendarEvents(bills, marchRent, "2026-03", anchor);
    expect(events.find((e) => e.bill.id === "rent")!.status).toBe("paid");
    expect(events).toHaveLength(6);
  });

  it("normalises every bill to a monthly figure", () => {
    expect(monthlyAmountMinor(rent)).toBe(1800000);
    expect(monthlyAmountMinor(cleaner)).toBe(Math.round((3000 * 52) / 12));
    expect(monthlyAmountMinor(insurance)).toBe(10000);
    expect(monthlyAmountMinor(quarterly)).toBe(1500);
    const overview = billOverview(bills, [], anchor, 30);
    expect(overview.monthlyCommitmentsMinor).toBe(1800000 + Math.round((3000 * 52) / 12) + 10000 + 1500);
    expect(overview.expectedIncomeMinor).toBe(8000000);
    // Rent (1 Apr), the cleaner (weekly) and tuition (5 Apr) fall due within
    // 30 days; insurance is due in June and salary is income, not a commitment.
    expect(overview.nextPaymentsMinor).toBe(1800000 + 4500 + 3000);
  });

  it("lists payment history newest first", () => {
    const history = paymentHistory(bills, marchRent, 10);
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ billName: "Rent", dueDate: "2026-03-01", paidOn: "2026-02-28" });
  });
});

describe("simulator", () => {
  it("projects savings without return as plain contributions", () => {
    const projection = projectWealth({ startMinor: 0, monthlyContributionMinor: 10000, annualReturnRate: 0, years: 2, annualInflationRate: 0 });
    expect(projection.finalMinor).toBe(240000);
    expect(projection.totalGrowthMinor).toBe(0);
    expect(projection.points).toHaveLength(2);
  });

  it("adds compounding growth and shows real value after inflation", () => {
    const projection = projectWealth({ startMinor: 100000, monthlyContributionMinor: 10000, annualReturnRate: 0.12, years: 5, annualInflationRate: 0.05 });
    expect(projection.finalMinor).toBeGreaterThan(100000 + 600000);
    expect(projection.finalRealMinor).toBeLessThan(projection.finalMinor);
    expect(projection.totalContributedMinor).toBe(700000);
    expect(projection.points[4]!.growthMinor).toBe(projection.finalMinor - 700000);
  });

  it("counts the months needed to reach a target", () => {
    expect(monthsToTarget(100000, 0, 10000, 0)).toBe(10);
    expect(monthsToTarget(100000, 100000, 0, 0)).toBe(0);
    expect(monthsToTarget(100000, 0, 0, 0.1)).toBeNull();
    expect(monthsToTarget(100000, 95000, 1000, 0)).toBe(5);
    expect(monthsToTarget(100000, 95000, 1000, 0.12)).toBeLessThan(5);
  });

  it("measures emergency runway and affordability", () => {
    expect(emergencyRunwayMonths(300000, 50000)).toBe(6);
    expect(emergencyRunwayMonths(300000, 0)).toBeNull();
    expect(affordOneTime(80000, 100000, 50000, 10000)).toEqual({ leftAfterMinor: 20000, affordableNow: false, shortfallMinor: 30000, monthsToSave: 3 });
    expect(affordOneTime(30000, 100000, 50000, 10000)).toMatchObject({ affordableNow: true, shortfallMinor: 0, monthsToSave: 0 });
  });

  it("computes a reducing-balance EMI", () => {
    const interestFree = loanEmi({ principalMinor: 12000000, annualRatePercent: 0, months: 12 })!;
    expect(interestFree.emiMinor).toBe(1000000);
    expect(interestFree.totalInterestMinor).toBe(0);
    const loan = loanEmi({ principalMinor: 12000000, annualRatePercent: 12, months: 12 })!;
    expect(loan.emiMinor).toBeGreaterThan(1000000);
    expect(loan.totalPayableMinor).toBe(12000000 + loan.totalInterestMinor);
    expect(loan.yearlyOutstandingMinor).toEqual([0]);
    expect(loan.totalInterestMinor).toBeGreaterThan(700000);
    expect(loan.totalInterestMinor).toBeLessThan(850000);
    expect(loanEmi({ principalMinor: 0, annualRatePercent: 12, months: 12 })).toBeNull();
  });
});
