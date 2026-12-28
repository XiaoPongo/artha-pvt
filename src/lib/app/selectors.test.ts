import { describe, expect, it } from "vitest";
import { buildDemoLedger } from "@/lib/demo/seed";
import { availableToSpend, categoryDonut, incomeExpenseChart, ledgerView, monthElapsedFraction, netWorthChart, observations, spendingChart } from "./selectors";

const TODAY = "2026-12-24";
const demo = buildDemoLedger(TODAY);
const snapshot = { accounts: demo.accounts, valuations: demo.valuations, transactions: demo.transactions, recurring: demo.recurring, budgets: demo.budgets, goals: demo.goals, bills: demo.bills, payments: demo.payments };
const month = ledgerView(snapshot, { kind: "month", from: "", to: "" }, TODAY);

describe("ledger view", () => {
  it("agrees with the ledger on net worth and liquid money", () => {
    expect(month.netWorth.netWorthMinor).toBe(month.netWorth.assetsMinor - month.netWorth.liabilitiesMinor);
    expect(month.netWorthHistory).toHaveLength(12);
    expect(month.netWorthHistory.at(-1)!.netWorthMinor).toBe(month.netWorth.netWorthMinor);
    expect(month.netWorth.goalVaultMinor).toBe(11700000);
    expect(availableToSpend(month)).toEqual({ minor: month.netWorth.liquidMinor - month.bills.nextPaymentsMinor, reserved: month.bills.nextPaymentsMinor });
  });

  it("splits the period's spending across the chart series without losing a rupee", () => {
    const chart = spendingChart(month.rows, month.period);
    expect(chart.labels).toHaveLength(31);
    const total = chart.series.reduce((sum, series) => sum + series.values.reduce((inner, value) => inner + value, 0), 0);
    expect(total).toBe(month.report.totals.grossExpenseMinor);
    expect(chart.series.length).toBeLessThanOrEqual(5);
    const donut = categoryDonut(month.rows);
    expect(donut.reduce((sum, slice) => sum + slice.value, 0)).toBe(month.report.totals.grossExpenseMinor);
  });

  it("uses weeks for a quarter and months for a financial year", () => {
    const quarter = ledgerView(snapshot, { kind: "last_3_months", from: "", to: "" }, TODAY);
    expect(spendingChart(quarter.rows, quarter.period).labels.length).toBeGreaterThan(8);
    const fy = ledgerView(snapshot, { kind: "fy", from: "", to: "" }, TODAY);
    expect(fy.period.label).toMatch(/FY/);
    expect(fy.period.start).toBe("2026-04-01");
    expect(incomeExpenseChart(fy).series[0]!.values).toHaveLength(6);
    expect(netWorthChart(fy).labels).toHaveLength(12);
    const custom = ledgerView(snapshot, { kind: "custom", from: "2026-11-10", to: "2026-11-20" }, TODAY);
    expect(custom.rows.every((row) => row.tx.date >= "2026-11-10" && row.tx.date <= "2026-11-20")).toBe(true);
  });

  it("writes observations from the data, at most four, each with a destination", () => {
    const notes = observations(month, TODAY);
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.length).toBeLessThanOrEqual(4);
    expect(new Set(notes.map((note) => note.id)).size).toBe(notes.length);
    for (const note of notes) {
      expect(note.title.length).toBeGreaterThan(3);
      expect(note.body.length).toBeGreaterThan(3);
      expect(note.href.startsWith("/app/")).toBe(true);
    }
    const empty = ledgerView({ ...snapshot, transactions: [], payments: [] }, { kind: "month", from: "", to: "" }, TODAY);
    expect(observations(empty, TODAY).some((note) => note.id === "empty-period")).toBe(true);
  });

  it("measures how much of the month has passed", () => {
    expect(monthElapsedFraction("2026-12-01")).toBeCloseTo(1 / 31);
    expect(monthElapsedFraction("2026-12-31")).toBe(1);
    expect(monthElapsedFraction("2026-02-15")).toBeCloseTo(15 / 28);
  });
});
