import { describe, expect, it } from "vitest";
import { BENCHMARK_ACCOUNTS, BENCHMARK_ROWS, BENCHMARK_TODAY } from "@/lib/ai/benchmark/dataset";
import { aggregate, scoreRow } from "@/lib/ai/benchmark/scoring";
import { parseWithRules } from "./rules";
import { parseDatePhrase, resolveDateExpr } from "./resolve";

const ctx = { today: BENCHMARK_TODAY, accounts: BENCHMARK_ACCOUNTS.map((name) => ({ name, type: "savings" as const })) };

describe("deterministic interpreter", () => {
  it("matches the hand-labelled reference set on every scored field", () => {
    const scores = BENCHMARK_ROWS.map((row) => scoreRow(row, parseWithRules(row.input, { ...ctx, accounts: [] }), true));
    const agg = aggregate(scores);
    expect(agg.n).toBeGreaterThanOrEqual(300);
    expect(agg.typeAccuracy).toBe(1);
    expect(agg.amountAccuracy).toBe(1);
    expect(agg.categoryAccuracy).toBe(1);
    expect(agg.dateAccuracy).toBe(1);
    expect(agg.ambiguityHandling).toBe(1);
    expect(agg.falseAlarmRate).toBe(0);
  });

  it("parses the examples from the product brief", () => {
    const petrol = parseWithRules("Kal 450 ka petrol liya using HDFC", ctx);
    expect(petrol.type).toBe("expense");
    expect(petrol.amountMinor).toBe(45000);
    expect(petrol.categoryId).toBe("transport");
    expect(petrol.subcategoryId).toBe("fuel");
    expect(resolveDateExpr(petrol.dateExpr, BENCHMARK_TODAY)).toBe("2026-03-17");
    expect(petrol.paymentHint).toBe("HDFC");

    const back = parseWithRules("Got 500 back from my friend", ctx);
    expect(back.type).toBe("reimbursement");
    expect(back.amountMinor).toBe(50000);
  });

  it("understands lakhs, crores and Indian digit grouping", () => {
    expect(parseWithRules("Paid 1.5 lakh for the course", ctx).amountMinor).toBe(15000000);
    expect(parseWithRules("Bought a car for 12.5 lakh", ctx).amountMinor).toBe(125000000);
    expect(parseWithRules("Salary 1,20,000 credited", ctx).amountMinor).toBe(12000000);
    expect(parseWithRules("Flat worth 2.25 crore", ctx).amountMinor).toBe(2250000000);
  });

  it("asks instead of guessing when the amount is missing", () => {
    const result = parseWithRules("Bought petrol", ctx);
    expect(result.ambiguous).toBe(true);
    expect(result.ambiguity).toBe("amount");
    expect(result.question).toMatch(/how much/i);
  });

  it("offers a split when two purposes share one amount", () => {
    const result = parseWithRules("2000 for rent and food.", ctx);
    expect(result.ambiguous).toBe(true);
    expect(result.ambiguity).toBe("split");
  });

  it("treats card payments and loan events as movements, not spending", () => {
    expect(parseWithRules("Paid my credit card bill of 12000", ctx).type).toBe("transfer");
    expect(parseWithRules("Took a personal loan of 200000", ctx).type).toBe("loan_disbursement");
    expect(parseWithRules("Paid EMI of 15000", ctx).type).toBe("loan_repayment");
    expect(parseWithRules("Withdrew 2000 from ATM", ctx).type).toBe("transfer");
  });

  it("never reads an account name as a category", () => {
    const result = parseWithRules("Swiggy se 450 ka khana HDFC card", ctx);
    expect(result.merchant).toBe("Swiggy");
    expect(result.categoryId).toBe("food");
    expect(result.paymentHint).toBeTruthy();
  });
});

describe("date resolution", () => {
  const today = "2026-03-18";

  it("resolves relative and absolute phrases against a fixed today", () => {
    const cases: Array<[string, string]> = [
      ["today", "2026-03-18"],
      ["aaj", "2026-03-18"],
      ["yesterday", "2026-03-17"],
      ["kal", "2026-03-17"],
      ["parso", "2026-03-16"],
      ["3 days ago", "2026-03-15"],
      ["last monday", "2026-03-16"],
      ["friday", "2026-03-13"],
      ["2026-02-28", "2026-02-28"],
      ["28/02/2026", "2026-02-28"],
      ["12 March", "2026-03-12"],
      ["the 5th", "2026-03-05"]
    ];
    for (const [phrase, expected] of cases) {
      const expr = parseDatePhrase(phrase);
      expect(expr, phrase).not.toBeNull();
      expect(resolveDateExpr(expr!, today), phrase).toBe(expected);
    }
  });

  it("keeps future-leaning day-of-month phrases unambiguous", () => {
    const expr = parseDatePhrase("on 12/03");
    expect(resolveDateExpr(expr!, today)).toBe("2026-03-12");
  });
});
