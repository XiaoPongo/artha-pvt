import { describe, expect, it } from "vitest";
import { allocate, applyRate, formatCompact, formatMoney, formatPercent, majorToMinor, minorToMajor, parseDecimalToMinor, percent, sum } from "./money";

describe("money", () => {
  it("parses decimal input to integer paise without float drift", () => {
    expect(parseDecimalToMinor("450")).toBe(45000);
    expect(parseDecimalToMinor("0.1")).toBe(10);
    expect(parseDecimalToMinor("1,23,456.78")).toBe(12345678);
    expect(parseDecimalToMinor("19.99")).toBe(1999);
    expect(parseDecimalToMinor("abc")).toBeNull();
    expect(parseDecimalToMinor("-5")).toBe(-500);
    expect(parseDecimalToMinor("")).toBeNull();
  });

  it("converts between major and minor units", () => {
    expect(majorToMinor(1234.56)).toBe(123456);
    expect(minorToMajor(123456)).toBeCloseTo(1234.56);
  });

  it("allocates with the largest remainder so parts always sum to the total", () => {
    const total = 10000;
    const parts = allocate(total, [1, 1, 1]);
    expect(parts).toHaveLength(3);
    expect(sum(parts)).toBe(total);
    expect(parts).toEqual([3334, 3333, 3333]);
    const uneven = allocate(999, [1, 2, 7]);
    expect(sum(uneven)).toBe(999);
    expect(uneven[2]).toBeGreaterThan(uneven[1]!);
  });

  it("applies rates with half-away-from-zero rounding", () => {
    expect(applyRate(100, 0.125)).toBe(13);
    expect(applyRate(100, 0.135)).toBe(14);
    expect(applyRate(250, 0.1)).toBe(25);
  });

  it("computes percentages safely", () => {
    expect(percent(2500, 10000)).toBe(25);
    expect(percent(0, 0)).toBe(0);
    expect(percent(5000, 0)).toBe(0);
  });

  it("formats INR with Indian digit grouping and tabular minus", () => {
    expect(formatMoney(123456789)).toBe("₹12,34,567.89");
    expect(formatMoney(12345678900)).toBe("₹12,34,56,789.00");
    expect(formatMoney(-45000)).toBe("−₹450.00");
    expect(formatMoney(10000000, "INR", { hideDecimals: true })).toBe("₹1,00,000");
    expect(formatMoney(50000, "INR", { sign: true })).toBe("+₹500.00");
  });

  it("formats compact lakhs and crores", () => {
    expect(formatCompact(15000000)).toBe("₹1.5 L");
    expect(formatCompact(1234000000)).toBe("₹1.2 Cr");
    expect(formatCompact(45000)).toBe("₹450");
    expect(formatCompact(1500000)).toBe("₹15 K");
  });

  it("formats percentages", () => {
    expect(formatPercent(25)).toBe("25%");
    expect(formatPercent(0.25, true)).toBe("25%");
    expect(formatPercent(12.3456)).toBe("12.3%");
  });
});
