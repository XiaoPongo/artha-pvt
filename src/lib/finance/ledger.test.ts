import { describe, expect, it } from "vitest";
import type { Account, Transaction } from "@/types/finance";
import { accountBalance, accountKind, balanceSeries, checkIntegrity, computeBalances, detectDuplicates, goalVaultTotal, ledgerRows, makeDedupeKey, netWorth, postingsFor } from "./ledger";

function account(id: string, type: Account["type"], openingMinor = 0): Account {
  return { id, name: id, type, currency: "INR", openingMinor, creditLimitMinor: null, institution: null, billingDay: null, note: null, includeInNetWorth: true, archived: false, valuationMode: "ledger", createdAt: 0, updatedAt: 0 };
}

const bank = account("bank", "savings");
const cash = account("cash", "cash");
const card = account("card", "credit_card");
const loan = account("loan", "loan");
const wallet = account("wallet", "wallet");
const accounts = new Map([bank, cash, card, loan, wallet].map((a) => [a.id, a]));

function tx(partial: Partial<Transaction> & { amountMinor: number; type: Transaction["type"] }): Transaction {
  return {
    id: partial.id ?? Math.random().toString(36).slice(2),
    currency: "INR",
    categoryId: null,
    subcategoryId: null,
    merchant: null,
    description: "test",
    date: "2026-03-10",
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

describe("ledger postings", () => {
  it("classifies liability accounts", () => {
    expect(accountKind("credit_card")).toBe("liability");
    expect(accountKind("loan")).toBe("liability");
    expect(accountKind("savings")).toBe("asset");
  });

  it("expenses reduce the paying account", () => {
    expect(postingsFor(tx({ type: "expense", amountMinor: 45000 }), accounts)).toEqual([{ accountId: "bank", deltaMinor: -45000 }]);
  });

  it("income and refunds add to the receiving account", () => {
    expect(postingsFor(tx({ type: "income", amountMinor: 100 }), accounts)[0]!.deltaMinor).toBe(100);
    expect(postingsFor(tx({ type: "refund", amountMinor: 100 }), accounts)[0]!.deltaMinor).toBe(100);
    expect(postingsFor(tx({ type: "reimbursement", amountMinor: 100 }), accounts)[0]!.deltaMinor).toBe(100);
  });

  it("transfers move money between own accounts without touching income or expense", () => {
    const postings = postingsFor(tx({ type: "transfer", amountMinor: 5000, counterAccountId: "wallet" }), accounts);
    expect(postings).toEqual([
      { accountId: "bank", deltaMinor: -5000 },
      { accountId: "wallet", deltaMinor: 5000 }
    ]);
  });

  it("paying a credit card reduces what is owed", () => {
    const postings = postingsFor(tx({ type: "transfer", amountMinor: 12000, counterAccountId: "card" }), accounts);
    expect(postings[1]).toEqual({ accountId: "card", deltaMinor: -12000 });
  });

  it("a purchase on a credit card adds to what is owed", () => {
    expect(postingsFor(tx({ type: "expense", amountMinor: 2499, accountId: "card" }), accounts)).toEqual([{ accountId: "card", deltaMinor: 2499 }]);
  });

  it("a refund on a credit card reduces what is owed", () => {
    expect(postingsFor(tx({ type: "refund", amountMinor: 2499, accountId: "card" }), accounts)).toEqual([{ accountId: "card", deltaMinor: -2499 }]);
  });

  it("card dues add up across purchases, refunds and a payment", () => {
    const history = [
      tx({ type: "expense", amountMinor: 2499, accountId: "card", date: "2026-03-02" }),
      tx({ type: "expense", amountMinor: 1200, accountId: "card", date: "2026-03-05" }),
      tx({ type: "refund", amountMinor: 1200, accountId: "card", date: "2026-03-06" }),
      tx({ type: "transfer", amountMinor: 20000, counterAccountId: "card", date: "2026-03-10" })
    ];
    expect(accountBalance({ ...card, openingMinor: 18640 }, history)).toBe(18640 + 2499 + 1200 - 1200 - 20000);
  });

  it("a loan disbursement adds cash and adds debt", () => {
    const postings = postingsFor(tx({ type: "loan_disbursement", amountMinor: 500000, counterAccountId: "loan" }), accounts);
    expect(postings).toEqual([
      { accountId: "bank", deltaMinor: 500000 },
      { accountId: "loan", deltaMinor: 500000 }
    ]);
  });

  it("a loan repayment reduces cash and reduces debt", () => {
    const postings = postingsFor(tx({ type: "loan_repayment", amountMinor: 15000, counterAccountId: "loan" }), accounts);
    expect(postings).toEqual([
      { accountId: "bank", deltaMinor: -15000 },
      { accountId: "loan", deltaMinor: -15000 }
    ]);
  });

  it("goal contributions either move to a linked account or reserve money in a virtual vault", () => {
    expect(postingsFor(tx({ type: "goal_contribution", amountMinor: 2000, counterAccountId: "wallet" }), accounts)).toHaveLength(2);
    expect(postingsFor(tx({ type: "goal_contribution", amountMinor: 2000, goalId: "g1" }), accounts)).toEqual([{ accountId: "bank", deltaMinor: -2000 }]);
  });

  it("adjustments move the balance in the chosen direction", () => {
    expect(postingsFor(tx({ type: "adjustment", amountMinor: 75, direction: "in" }), accounts)[0]!.deltaMinor).toBe(75);
    expect(postingsFor(tx({ type: "adjustment", amountMinor: 75, direction: "out" }), accounts)[0]!.deltaMinor).toBe(-75);
  });

  it("split children never post; only the parent moves money", () => {
    const parent = tx({ id: "p", type: "expense", amountMinor: 1000 });
    const child = tx({ id: "c", type: "expense", amountMinor: 600, parentId: "p" });
    expect(postingsFor(child, accounts)).toEqual([]);
    expect(ledgerRows([parent, child])).toEqual([parent]);
  });
});

describe("balances and net worth", () => {
  const rows = [
    tx({ type: "income", amountMinor: 100000, date: "2026-03-01" }),
    tx({ type: "expense", amountMinor: 20000, date: "2026-03-05" }),
    tx({ type: "transfer", amountMinor: 10000, counterAccountId: "wallet", date: "2026-03-06" }),
    tx({ type: "expense", amountMinor: 5000, accountId: "card", date: "2026-03-07" })
  ];

  it("derives balances from opening balances plus postings", () => {
    const balances = computeBalances(rows, [bank, cash, card, loan, wallet]);
    expect(balances.get("bank")).toBe(70000);
    expect(balances.get("wallet")).toBe(10000);
    // A card purchase is money owed: the card's balance goes up.
    expect(balances.get("card")).toBe(5000);
  });

  it("respects an as-of date for history", () => {
    expect(computeBalances(rows, [bank], { through: "2026-03-04" }).get("bank")).toBe(100000);
    expect(accountBalance(bank, rows, [], { through: "2026-03-07" })).toBe(70000);
  });

  it("uses the latest manual valuation for manual accounts", () => {
    const property = account("prop", "other_asset", 0);
    property.valuationMode = "manual";
    const valuations = [{ date: "2026-01-31", valueMinor: 50000000 }, { date: "2026-03-31", valueMinor: 52000000 }];
    expect(accountBalance(property, [], valuations, { through: "2026-02-28" })).toBe(50000000);
    expect(accountBalance(property, [], valuations)).toBe(52000000);
  });

  it("computes assets, liabilities and liquid money", () => {
    const balances = new Map([
      ["bank", 70000],
      ["wallet", 10000],
      ["card", -5000],
      ["loan", 500000]
    ]);
    const nw = netWorth(balances, [bank, cash, card, loan, wallet], 2000);
    expect(nw.liabilitiesMinor).toBe(500000);
    // The vault is added as its own asset; the balances were given net of it.
    expect(nw.assetsMinor).toBe(80000 + 5000 + 2000);
    expect(nw.netWorthMinor).toBe(nw.assetsMinor - nw.liabilitiesMinor);
    expect(nw.liquidMinor).toBe(80000);
  });

  it("reserves goal money once: out of the bank balance and into the vault", () => {
    const history = [tx({ type: "income", amountMinor: 100000, date: "2026-03-01" }), tx({ type: "goal_contribution", amountMinor: 5000, goalId: "holiday", date: "2026-03-10" })];
    const balances = computeBalances(history, [bank]);
    expect(balances.get("bank")).toBe(95000);
    const vault = goalVaultTotal(history, new Set());
    const nw = netWorth(balances, [bank], vault);
    expect(vault).toBe(5000);
    expect(nw.assetsMinor).toBe(100000);
    expect(nw.liquidMinor).toBe(95000);
  });

  it("builds a daily balance series", () => {
    const series = balanceSeries(bank, rows, "2026-03-04", "2026-03-06");
    expect(series.map((p) => p.balanceMinor)).toEqual([100000, 80000, 70000]);
  });

  it("sums virtual goal vaults only for goals without a linked account", () => {
    const rows2 = [
      tx({ type: "goal_contribution", amountMinor: 1000, goalId: "virtual" }),
      tx({ type: "goal_contribution", amountMinor: 500, goalId: "linked", counterAccountId: "wallet" })
    ];
    expect(goalVaultTotal(rows2, new Set(["linked"]))).toBe(1000);
  });
});

describe("duplicates and integrity", () => {
  const base = { type: "expense" as const, accountId: "bank", amountMinor: 45000, date: "2026-03-10", description: "Petrol", merchant: "Indian Oil" };

  it("flags an exact duplicate by dedupe key", () => {
    const key = makeDedupeKey(base);
    const existing = tx({ ...base, dedupeKey: key });
    expect(detectDuplicates({ ...base, dedupeKey: key }, [existing])[0]!.reason).toBe("exact");
  });

  it("flags a likely duplicate within the day window and ignores older rows", () => {
    const near = tx({ ...base, date: "2026-03-12" });
    const far = tx({ ...base, date: "2026-03-20" });
    expect(detectDuplicates(base, [near])[0]!.reason).toBe("likely");
    expect(detectDuplicates(base, [far])).toEqual([]);
  });

  it("does not treat different amounts as duplicates", () => {
    const other = tx({ ...base, amountMinor: 46000 });
    expect(detectDuplicates(base, [other])).toEqual([]);
  });

  it("reports integrity problems", () => {
    const issues = checkIntegrity(
      [tx({ id: "a", type: "expense", amountMinor: 100, accountId: "ghost" }), tx({ id: "c", type: "expense", amountMinor: 60, parentId: "a" }), tx({ id: "o", type: "expense", amountMinor: 5, parentId: "missing" })],
      accounts
    );
    expect(issues.map((i) => i.code)).toContain("unknown_account");
    expect(issues.map((i) => i.code)).toContain("split_sum_mismatch");
    expect(issues.map((i) => i.code)).toContain("orphan_child");
  });

  it("passes a consistent ledger", () => {
    expect(checkIntegrity([tx({ id: "p", type: "expense", amountMinor: 100 }), tx({ id: "c", type: "expense", amountMinor: 100, parentId: "p" })], accounts)).toEqual([]);
  });
});
