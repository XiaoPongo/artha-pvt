/**
 * Simulator hardening tests: input validation, checked arithmetic, explicit
 * failures. The simulator must never return Infinity, NaN, a silently
 * truncated value or a clamped one; it either produces safe integers or
 * throws SimulationError with a useful message.
 */
import { describe, expect, it } from "vitest";
import { affordOneTime, emergencyRunwayMonths, loanEmi, monthsToTarget, projectWealth, SimulationError, type ProjectionInput } from "./simulator";
import { MAX_SAFE_MINOR } from "./money";

const valid: ProjectionInput = { startMinor: 0, monthlyContributionMinor: 100000, annualReturnRate: 0.11, years: 5, annualInflationRate: 0.06 };

describe("simulator hardening", () => {
  it("validates every input before calculating", () => {
    const bad: Array<[string, () => unknown]> = [
      ["float start", () => projectWealth({ ...valid, startMinor: 1.5 })],
      ["negative contribution", () => projectWealth({ ...valid, monthlyContributionMinor: -1 })],
      ["non-finite rate", () => projectWealth({ ...valid, annualReturnRate: Number.NaN })],
      ["rate at -100% (monthly rate undefined)", () => projectWealth({ ...valid, annualReturnRate: -1 })],
      ["absurd rate", () => projectWealth({ ...valid, annualReturnRate: 1e5 })],
      ["fractional years", () => projectWealth({ ...valid, years: 2.5 })],
      ["zero years", () => projectWealth({ ...valid, years: 0 })],
      ["101 years", () => projectWealth({ ...valid, years: 101 })],
      ["inflation non-finite", () => projectWealth({ ...valid, annualInflationRate: Number.POSITIVE_INFINITY })],
      ["target NaN", () => monthsToTarget(Number.NaN, 0, 100, 0.1)],
      ["saved negative", () => monthsToTarget(100, -1, 100, 0.1)],
      ["price unsafe", () => affordOneTime(2 ** 53, 100, 0, 0)],
      ["price float", () => affordOneTime(10.5, 100, 0, 0)],
      ["buffer negative", () => affordOneTime(10, 100, -1, 0)],
      ["essentials negative", () => emergencyRunwayMonths(-1, 100)],
      ["liquid float", () => emergencyRunwayMonths(1.5, 100)]
    ];
    for (const [name, run] of bad) {
      expect(() => run(), name).toThrow(SimulationError);
    }
    // Zero is legitimate for every amount input.
    expect(projectWealth({ ...valid, startMinor: 0, monthlyContributionMinor: 0 }).points.length).toBe(5);
  });

  it("keeps every output a safe integer for realistic scenarios", () => {
    const projection = projectWealth({ ...valid, startMinor: 1000000, annualReturnRate: 0.18, years: 30 });
    for (const point of projection.points) {
      expect(Number.isSafeInteger(point.balanceMinor)).toBe(true);
      expect(Number.isSafeInteger(point.realBalanceMinor)).toBe(true);
      expect(Number.isSafeInteger(point.contributedMinor)).toBe(true);
      expect(Number.isSafeInteger(point.growthMinor)).toBe(true);
    }
    // The identity the numbers must satisfy: balance = contributed + growth.
    const last = projection.points[projection.points.length - 1]!;
    expect(last.balanceMinor).toBe(last.contributedMinor + last.growthMinor);
  });

  it("fails explicitly when a scenario exceeds the safe-integer range", () => {
    // Contributions near the ceiling compound past it in the first months.
    const near = MAX_SAFE_MINOR;
    expect(() => projectWealth({ startMinor: near, monthlyContributionMinor: Math.floor(near / 100), annualReturnRate: 0.5, years: 2, annualInflationRate: 0 })).toThrow(SimulationError);
    const thrown = (() => {
      try {
        projectWealth({ startMinor: near, monthlyContributionMinor: Math.floor(near / 100), annualReturnRate: 0.5, years: 2, annualInflationRate: 0 });
      } catch (error) {
        return error as SimulationError;
      }
    })();
    if (!thrown) throw new Error("expected projectWealth to throw");
    expect(thrown.reason).toBe("range");
    expect(thrown.message).toMatch(/beyond the largest amount/i);
    // No clamping: the path to an unreachable target fails loudly when the
    // running balance would leave the exact-integer range.
    expect(() => monthsToTarget(MAX_SAFE_MINOR, 0, Math.floor(MAX_SAFE_MINOR / 2), 0.05)).toThrow(SimulationError);
  });

  it("loanEmi rejects invalid inputs with null and out-of-range scenarios with an error", () => {
    // Structurally invalid → null (the UI shows the empty state).
    expect(loanEmi({ principalMinor: 0, annualRatePercent: 9, months: 60 })).toBeNull();
    expect(loanEmi({ principalMinor: -5, annualRatePercent: 9, months: 60 })).toBeNull();
    expect(loanEmi({ principalMinor: 100, annualRatePercent: 9, months: 0 })).toBeNull();
    expect(loanEmi({ principalMinor: 100, annualRatePercent: 9, months: 60.5 })).toBeNull();
    expect(loanEmi({ principalMinor: 100, annualRatePercent: -1, months: 60 })).toBeNull();
    expect(loanEmi({ principalMinor: 2 ** 53, annualRatePercent: 9, months: 60 })).toBeNull();
    // Out of range → explicit error, never a bogus number.
    expect(() => loanEmi({ principalMinor: MAX_SAFE_MINOR, annualRatePercent: 5000, months: 1200 })).toThrow(SimulationError);
    // Realistic loans stay exact and amortise to exactly zero.
    const loan = loanEmi({ principalMinor: 12000000, annualRatePercent: 9, months: 60 })!;
    expect(Number.isSafeInteger(loan.emiMinor)).toBe(true);
    expect(loan.totalPayableMinor).toBe(12000000 + loan.totalInterestMinor);
    expect(loan.yearlyOutstandingMinor[loan.yearlyOutstandingMinor.length - 1]).toBe(0);
    expect(loan.yearlyOutstandingMinor.every((value) => Number.isSafeInteger(value))).toBe(true);
  });

  it("affordOneTime keeps working for zero buffer and reports months with ceil", () => {
    const result = affordOneTime(100000, 500000, 0, 10000);
    expect(result).toMatchObject({ leftAfterMinor: 400000, affordableNow: true, shortfallMinor: 0, monthsToSave: 0 });
    const saving = affordOneTime(600000, 500000, 0, 20000);
    expect(saving.monthsToSave).toBe(5);
    expect(saving.affordableNow).toBe(false);
  });
});
