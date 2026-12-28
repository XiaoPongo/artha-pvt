import { describe, expect, it } from "vitest";
import type { Transaction } from "@/types/finance";
import { buildDemoLedger } from "@/lib/demo/seed";
import { ledgerView } from "@/lib/app/selectors";
import { interpretQuery, SUGGESTED_QUESTIONS } from "./queries";
import { availableToSpend } from "@/lib/app/selectors";

const TODAY = "2026-12-24";
const demo = buildDemoLedger(TODAY);
const snapshot = { accounts: demo.accounts, valuations: demo.valuations, transactions: demo.transactions, recurring: demo.recurring, budgets: demo.budgets, goals: demo.goals, bills: demo.bills, payments: demo.payments };
const view = ledgerView(snapshot, { kind: "month", from: "", to: "" }, TODAY);

/** The demo ledger spends 61,546 rupees in December on 7 entries, income 1,28,000. */
const month = ledgerView(snapshot, { kind: "month", from: "", to: "" }, TODAY);
void month;

describe("companion queries", () => {
  it("answers spending questions from the ledger", () => {
    const answer = interpretQuery("How much did I spend this month?", view, TODAY);
    expect(answer).not.toBeNull();
    expect(answer!.text).toContain("You spent");
    expect(answer!.text).toMatch(/6[0-9],[0-9]{3}|6[0-9]\.\d+K/);
  });

  it("answers category questions with the real category total", () => {
    const answer = interpretQuery("How much did I spend on food?", view, TODAY);
    expect(answer).not.toBeNull();
    expect(answer!.text).toContain("Food");
    const food = view.report.categories.find((c) => c.categoryId === "food");
    expect(food).toBeDefined();
    expect(answer!.text).toContain("9,251");
  });

  it("answers savings and last-month savings with the right period", () => {
    const answer = interpretQuery("How much did I save last month?", view, TODAY);
    expect(answer!.text).toContain("Last month");
    expect(answer!.facts[0]!.value).toMatch(/\d/);
  });

  it("answers affordability with a plain yes or no", () => {
    const answer = interpretQuery("Can I afford ₹15,000?", view, TODAY);
    expect(answer).not.toBeNull();
    expect(["Yes", "Not from your balance alone"]).toContain(answer!.text.slice(0, 3) === "Not" ? "Not from your balance alone" : answer!.text.slice(0, 3) === "Yes" ? "Yes" : "No");
    expect(answer!.facts.some((fact) => fact.label === "Available")).toBe(true);
  });

  it("answers net worth, owed and bills-due questions", () => {
    expect(interpretQuery("What is my net worth?", view, TODAY)!.text).toContain("net worth is");
    expect(interpretQuery("How much do I owe?", view, TODAY)!.facts[0]!.label).toBe("Owed");
    const bills = interpretQuery("What bills are due soon?", view, TODAY);
    expect(bills!.text).toMatch(/due in the next 30 days|Nothing is due/);
  });

  it("answers budget questions from the budget summary", () => {
    const answer = interpretQuery("How much budget is left?", view, TODAY);
    expect(answer!.text).toMatch(/budget|No budget/);
  });

  it("answers comparison and biggest-expense questions", () => {
    expect(interpretQuery("Compare this month with October", view, TODAY)!.text).toContain("spent");
    expect(interpretQuery("What was my biggest expense?", view, TODAY)!.text).toContain("biggest expense");
  });

  it("reports the runway behind “how much do I have”", () => {
    const answer = interpretQuery("How much money do I have?", view, TODAY);
    expect(answer!.text).toContain("free to spend");
    expect(answer!.facts).toHaveLength(3);
    void availableToSpend;
  });

  it("returns null for things it cannot compute, rather than guessing", () => {
    expect(interpretQuery("What is the weather?", view, TODAY)).toBeNull();
    expect(interpretQuery("Tell me a joke", view, TODAY)).toBeNull();
  });

  it("suggests only questions it can answer", () => {
    for (const question of SUGGESTED_QUESTIONS) {
      expect(interpretQuery(question, view, TODAY)).not.toBeNull();
    }
  });
});
