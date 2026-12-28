/**
 * Money-representation hardening tests: safe-integer enforcement, precision
 * rejection instead of truncation, overflow-checked arithmetic and the
 * schema boundary that every write passes through.
 */
import { describe, expect, it } from "vitest";
import { add, allocate, applyRate, majorToMinor, MAX_SAFE_MINOR, parseDecimalToMinor, sub, sum } from "./money";
import { minorSchema } from "@/lib/validation/schemas";

describe("money hardening", () => {
  it("rejects more decimal places than the currency supports instead of truncating", () => {
    expect(parseDecimalToMinor("1.999")).toBeNull();
    expect(parseDecimalToMinor("1.99")).toBe(199);
    expect(parseDecimalToMinor("1.9")).toBe(190);
    expect(parseDecimalToMinor("0.005")).toBeNull();
    // A zero-digit currency (JPY) accepts no decimals at all.
    expect(parseDecimalToMinor("150", "JPY")).toBe(150);
    expect(parseDecimalToMinor("150.5", "JPY")).toBeNull();
  });

  it("reads compact decimal forms exactly", () => {
    expect(parseDecimalToMinor(".50")).toBe(50);
    expect(parseDecimalToMinor("₹1,23,456.78")).toBe(12345678);
    expect(parseDecimalToMinor("1e5")).toBeNull();
  });

  it("refuses amounts that cannot be stored exactly", () => {
    expect(parseDecimalToMinor("99999999999999999")).toBeNull();
    expect(majorToMinor(1e17)).toBeNull();
    expect(majorToMinor(Number.POSITIVE_INFINITY)).toBeNull();
    expect(majorToMinor(1234.56)).toBe(123456);
  });

  it("throws on overflowing arithmetic instead of silently losing paise", () => {
    const huge = MAX_SAFE_MINOR;
    expect(() => add(huge, huge)).toThrow(RangeError);
    expect(() => sub(-huge, huge)).toThrow(RangeError);
    expect(() => sum([huge, huge, 1])).toThrow(RangeError);
    expect(() => applyRate(huge, 1.5)).toThrow(RangeError);
    // Safe values still work.
    expect(add(1, 2)).toBe(3);
    expect(sum([1, 2, 3])).toBe(6);
  });

  it("keeps allocations exact, including extreme weights", () => {
    const parts = allocate(MAX_SAFE_MINOR - 1, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(MAX_SAFE_MINOR - 1);
    const uneven = allocate(101, [97, 2, 1]);
    expect(uneven.reduce((a, b) => a + b, 0)).toBe(101);
    expect(allocate(0, [1, 2])).toEqual([0, 0]);
    expect(allocate(500, [0, 0])).toEqual([0, 0]);
  });

  it("the schema boundary refuses unsafe and non-integer amounts", () => {
    expect(minorSchema.safeParse(100).success).toBe(true);
    expect(minorSchema.safeParse(100.5).success).toBe(false);
    expect(minorSchema.safeParse(-1).success).toBe(false);
    expect(minorSchema.safeParse(Number.MAX_SAFE_INTEGER + 1).success).toBe(false);
    // 2^53 is an integer but NOT safe: it must be refused.
    expect(minorSchema.safeParse(2 ** 53).success).toBe(false);
    expect(minorSchema.safeParse(2 ** 53 - 1).success).toBe(true);
  });

  it("the non-negative shared primitive keeps zero legitimate and refuses unsafe integers everywhere it is used", async () => {
    const { minorNonNegativeSchema, accountInputSchema, budgetInputSchema, valuationInputSchema, settingsPatchSchema } = await import("@/lib/validation/schemas");
    // Zero is legitimate for opening balances, savings and valuations.
    expect(minorNonNegativeSchema.safeParse(0).success).toBe(true);
    expect(minorNonNegativeSchema.safeParse(2 ** 53).success).toBe(false);
    expect(minorNonNegativeSchema.safeParse(-1).success).toBe(false);
    expect(minorNonNegativeSchema.safeParse(1.5).success).toBe(false);
    expect(minorNonNegativeSchema.safeParse(2 ** 53 - 1).success).toBe(true);
    // Applied, not reinvented: every monetary field of these schemas enforces it.
    const base = { name: "A", type: "savings", currency: "INR", includeInNetWorth: true, archived: false, valuationMode: "ledger" };
    expect(accountInputSchema.safeParse({ ...base, openingMinor: 2 ** 53 }).success).toBe(false);
    expect(accountInputSchema.safeParse({ ...base, openingMinor: 0 }).success).toBe(true);
    expect(accountInputSchema.safeParse({ ...base, creditLimitMinor: 2 ** 53 }).success).toBe(false);
    expect(valuationInputSchema.safeParse({ accountId: "a", date: "2026-01-01", valueMinor: 2 ** 53, note: null }).success).toBe(false);
    expect(valuationInputSchema.safeParse({ accountId: "a", date: "2026-01-01", valueMinor: 0, note: null }).success).toBe(true);
    expect(budgetInputSchema.safeParse({ name: "B", period: "monthly", amountMinor: 100, currency: "INR", strategy: "simple", savingsMinor: 2 ** 53, rollover: false, allocations: [], active: true }).success).toBe(false);
    expect(budgetInputSchema.safeParse({ name: "B", period: "monthly", amountMinor: 100, currency: "INR", strategy: "simple", savingsMinor: 0, rollover: false, allocations: [{ id: "x", name: "X", amountMinor: 2 ** 53 }], active: true }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ monthlyIncomeMinor: 2 ** 53 }).success).toBe(false);
  });

  it("allocates exactly even when intermediate float products would overflow", () => {
    // 9e15 × 9e15 as plain floats loses every significant digit; the parts
    // must still sum to the total exactly.
    const total = 9_000_000_000_000_000;
    const parts = allocate(total, [total, total, total]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
    // Tiny and huge weights side by side.
    const mixed = allocate(1_000_000_000_000, [1e15, 1, 1e-9]);
    expect(mixed.reduce((a, b) => a + b, 0)).toBe(1_000_000_000_000);
    expect(mixed.every((part) => Number.isSafeInteger(part))).toBe(true);
    // Fractional weights, sum exact.
    expect(allocate(100, [0.1, 0.2, 0.7]).reduce((a, b) => a + b, 0)).toBe(100);
    // Negative totals stay symmetric.
    expect(allocate(-99, [1, 2]).reduce((a, b) => a + b, 0)).toBe(-99);
    expect(() => allocate(2 ** 53, [1, 1])).toThrow(RangeError);
  });

  it("mulRatioChecked refuses results that cannot be exact", async () => {
    const { mulRatioChecked } = await import("./money");
    expect(mulRatioChecked(120000, 12 / 4.345)).toBe(331415);
    expect(mulRatioChecked(100, 0.5)).toBe(50);
    expect(mulRatioChecked(-100, 0.5)).toBe(-50);
    expect(() => mulRatioChecked(MAX_SAFE_MINOR, 3)).toThrow(RangeError);
    expect(() => mulRatioChecked(100, Number.NaN)).toThrow(RangeError);
  });
});

describe("allocate() exact rational allocation", () => {
  it("honours the exact binary value of fractional weights", () => {
    // 0.1, 0.2 and 0.7 are inexact decimals but exact binary rationals.
    // Their exact shares of 100 are 10.0000000000000008…, 20.0000000000000017…
    // and 69.9999999999999969…, so the floors are 10/20/69 and the single
    // leftover unit goes to the largest remainder (the 0.7 share).
    expect(allocate(100, [0.1, 0.2, 0.7])).toEqual([10, 20, 70]);
  });

  it("highly unequal weights: integer children keep their exact paise at extreme totals", () => {
    // Plain integer weights (the real split-transaction path). The previous
    // 10^15 grid rounded the two 1-paise children to zero and over-allocated
    // the parent by 2 paise; exact rationals keep each child's paise.
    const total = 9_000_000_000_000_000;
    expect(allocate(total, [8999999999999998, 1, 1])).toEqual([8999999999999998, 1, 1]);
    // A relative weight of 1e-16 (0.1 next to 1e15): the grid zeroed it, but
    // its exact share of 9e15 paise is ~0.9, so largest-remainder rules in its
    // favour and the parent loses the unit instead.
    expect(allocate(total, [1e15, 0.1])).toEqual([8999999999999999, 1]);
  });

  it("very small positive weights are never silently zeroed", () => {
    // A share below one minor unit legitimately rounds to 0 …
    expect(allocate(10, [1, 1e-300])).toEqual([10, 0]);
    // … including the smallest positive double (subnormal) …
    expect(allocate(2, [1, 5e-324])).toEqual([2, 0]);
    // … but the weight still counts: here four 1-unit weights each earn
    // their ~1 paise share next to a million.
    expect(allocate(1_000_000, [1e6, 1, 1, 1, 1])).toEqual([999996, 1, 1, 1, 1]);
  });

  it("multiple small weights whose combined allocation is meaningful", () => {
    // Four 1-paise-scale weights next to a huge one: each keeps its exact
    // 9-paise share (the grid used to give all of them zero).
    expect(allocate(9_000_000_000_000_000, [1e15, 1, 1, 1, 1])).toEqual([8999999999999964, 9, 9, 9, 9]);
  });

  it("negative totals stay symmetric and exact", () => {
    expect(allocate(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    expect(allocate(-9_000_000_000_000_000, [1e15, 1, 1, 1, 1])).toEqual([-8999999999999964, -9, -9, -9, -9]);
  });

  it("zero totals and weightless inputs return all-zero parts", () => {
    expect(allocate(0, [1, 2])).toEqual([0, 0]);
    expect(allocate(500, [0, 0])).toEqual([0, 0]);
    // Zero, negative and non-finite weights are treated as zero, as before.
    expect(allocate(100, [0, -5, 50, Number.NaN])).toEqual([0, 0, 100, 0]);
  });

  it("maximum safe-integer totals allocate exactly", () => {
    expect(allocate(MAX_SAFE_MINOR, [2, 1])).toEqual([6004799503160661, 3002399751580330]);
    const thirds = allocate(MAX_SAFE_MINOR, [1, 1, 1]);
    expect(thirds).toEqual([3002399751580331, 3002399751580330, 3002399751580330]);
    expect(thirds.reduce((a, b) => a + b, 0)).toBe(MAX_SAFE_MINOR);
  });

  it("largest-remainder ties break by index, deterministically", () => {
    expect(allocate(2, [1, 1, 1])).toEqual([1, 1, 0]);
    expect(allocate(100, [1, 1])).toEqual([50, 50]);
  });

  it("exact sum invariance across a deterministic random sweep", () => {
    // Fixed LCG: reproducible, never flaky. Whenever at least one weight is
    // positive, the parts must sum to the total and every part must be a
    // safe integer (all-zero weights are the documented passthrough).
    let seed = 987654321;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    let cases = 0;
    for (let i = 0; i < 1000; i++) {
      const n = 1 + Math.floor(rand() * 6);
      const magnitude = 10 ** Math.floor(rand() * 15);
      const weights = Array.from({ length: n }, () => (rand() < 0.15 ? 0 : Math.max(5e-324, rand() * magnitude)));
      if (!weights.some((w) => w > 0)) continue;
      // `|| 0` normalises a -0 total (0 × -1) to +0: allocate treats them the
      // same, but Object.is — used by toBe — does not.
      const total = (rand() < 0.25 ? -Math.floor(rand() * 2 * magnitude) : Math.floor(rand() * 2 * magnitude)) || 0;
      if (!Number.isSafeInteger(total)) continue;
      cases++;
      const parts = allocate(total, weights);
      expect(parts).toHaveLength(weights.length);
      for (const part of parts) expect(Number.isSafeInteger(part)).toBe(true);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total);
    }
    expect(cases).toBeGreaterThan(500);
  });
});
