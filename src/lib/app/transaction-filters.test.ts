import { describe, expect, it } from "vitest";
import type { Transaction } from "@/types/finance";
import { directionOf, filterTransactions, flowTotals, groupByDay, isFiltered, merchantOptions, NO_FILTERS } from "./transaction-filters";

let clock = 1;
function tx(patch: Partial<Transaction> & Pick<Transaction, "id" | "type" | "amountMinor" | "date" | "description">): Transaction {
  return {
    currency: "INR",
    categoryId: null,
    subcategoryId: null,
    merchant: null,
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
    createdAt: clock++,
    updatedAt: 1,
    ...patch
  } as Transaction;
}

const accounts = [
  { id: "bank", name: "HDFC Savings" },
  { id: "card", name: "SBI Credit Card" }
];
const rows = [
  tx({ id: "1", type: "expense", amountMinor: 45000, date: "2026-12-24", description: "Petrol", merchant: "Indian Oil", categoryId: "transport", subcategoryId: "fuel" }),
  tx({ id: "2", type: "income", amountMinor: 12800000, date: "2026-12-24", description: "Salary", categoryId: "income_salary" }),
  tx({ id: "3", type: "transfer", amountMinor: 500000, date: "2026-12-23", description: "Card payment", counterAccountId: "card" }),
  tx({ id: "4", type: "expense", amountMinor: 548900, date: "2026-12-22", description: "Amazon festive sale" }),
  tx({ id: "5", type: "expense", amountMinor: 128900, date: "2026-12-22", description: "Books", categoryId: "shopping", parentId: "4" }),
  tx({ id: "6", type: "expense", amountMinor: 260000, date: "2026-12-22", description: "Shoes", categoryId: "shopping", parentId: "4" }),
  tx({ id: "7", type: "expense", amountMinor: 160000, date: "2026-12-22", description: "Kitchen jars", categoryId: "housing", parentId: "4" }),
  tx({ id: "8", type: "refund", amountMinor: 99900, date: "2026-12-21", description: "Myntra refund", merchant: "Myntra" }),
  tx({ id: "9", type: "goal_contribution", amountMinor: 500000, date: "2026-12-20", description: "Emergency fund" })
];

describe("transaction filters", () => {
  it("matches every search word against the entry, its category or its account", () => {
    const names = filterTransactions(rows, { ...NO_FILTERS, query: "petrol indian oil" }, accounts).map((row) => row.id);
    expect(names).toEqual(["1"]);
    expect(filterTransactions(rows, { ...NO_FILTERS, query: "5489" }, accounts).map((row) => row.id)).toEqual(["4"]);
    expect(filterTransactions(rows, { ...NO_FILTERS, query: "sbi card" }, accounts).map((row) => row.id)).toEqual(["3"]);
    expect(filterTransactions(rows, { ...NO_FILTERS, query: "salary petrol" }, accounts)).toEqual([]);
    expect(isFiltered({ ...NO_FILTERS, query: "  " })).toBe(false);
    expect(isFiltered({ ...NO_FILTERS, types: ["income"] })).toBe(true);
  });

  it("filters by type, account, category and merchant, counting both sides of a transfer", () => {
    const ids = (list: Transaction[]) => list.map((row) => row.id).sort();
    expect(ids(filterTransactions(rows, { ...NO_FILTERS, types: ["income", "refund"] }, accounts))).toEqual(["2", "8"]);
    expect(ids(filterTransactions(rows, { ...NO_FILTERS, accountId: "card" }, accounts))).toEqual(["3"]);
    // Only parts of the split are shopping, so the split and those parts are shown.
    expect(ids(filterTransactions(rows, { ...NO_FILTERS, categoryId: "shopping" }, accounts))).toEqual(["4", "5", "6"]);
    expect(ids(filterTransactions(rows, { ...NO_FILTERS, categoryId: "food" }, accounts))).toEqual([]);
    expect(ids(filterTransactions(rows, { ...NO_FILTERS, merchant: "myntra" }, accounts))).toEqual(["8"]);
  });

  it("groups entries by day with money in and money out, ignoring transfers and split parts", () => {
    const days = groupByDay(rows);
    expect(days.map((day) => day.date)).toEqual(["2026-12-24", "2026-12-23", "2026-12-22", "2026-12-21", "2026-12-20"]);
    expect(days[0]).toMatchObject({ inMinor: 12800000, outMinor: 45000 });
    expect(days[1]).toMatchObject({ inMinor: 0, outMinor: 0 });
    expect(days[2]).toMatchObject({ outMinor: 548900 });
    expect(days[2]!.items.map((row) => row.id)).toEqual(["4"]);
    expect(days[4]).toMatchObject({ outMinor: 500000 });
    expect(flowTotals(rows)).toEqual({ count: 6, inMinor: 12899900, outMinor: 45000 + 548900 + 500000 });
    expect(directionOf({ type: "adjustment", direction: "in" })).toBe("in");
    expect(directionOf({ type: "adjustment", direction: null })).toBe("neutral");
  });

  it("lists merchants by how often they appear", () => {
    const list = merchantOptions([...rows, tx({ id: "10", type: "expense", amountMinor: 100, date: "2026-12-19", description: "Refuel", merchant: "Indian Oil" })]);
    expect(list).toEqual([
      { merchant: "Indian Oil", count: 2 },
      { merchant: "Myntra", count: 1 }
    ]);
  });
});
