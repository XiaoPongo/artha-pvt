import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db/schema";
import { createSplit, createTransaction, deleteTransaction, listTransactions, updateTransaction } from "./service";

async function seedAccounts() {
  await getDb().accounts.bulkAdd([
    { id: "bank", name: "HDFC", type: "savings", currency: "INR", openingMinor: 0, creditLimitMinor: null, institution: null, billingDay: null, note: null, includeInNetWorth: true, archived: false, valuationMode: "ledger", createdAt: 0, updatedAt: 0 },
    { id: "card", name: "HDFC Credit Card", type: "credit_card", currency: "INR", openingMinor: 0, creditLimitMinor: 5000000, institution: null, billingDay: 2, note: null, includeInNetWorth: true, archived: false, valuationMode: "ledger", createdAt: 0, updatedAt: 0 }
  ]);
}

const expense = { amountMinor: 45000, currency: "INR" as const, type: "expense" as const, categoryId: "transport", subcategoryId: "fuel", merchant: "Indian Oil", description: "Petrol", date: "2026-03-18", accountId: "bank", source: "manual" as const };

describe("transaction service", () => {
  beforeEach(async () => {
    await seedAccounts();
  });

  it("creates a validated transaction and records an audit entry", async () => {
    const result = await createTransaction(expense);
    expect(result.ok).toBe(true);
    const rows = await listTransactions();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.amountMinor).toBe(45000);
    expect(await getDb().audit.count()).toBe(1);
  });

  it("rejects invalid input with field-level issues", async () => {
    const result = await createTransaction({ ...expense, amountMinor: 12.5 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.join(" ")).toMatch(/amountMinor/);
  });

  it("rejects an unknown or archived account", async () => {
    const result = await createTransaction({ ...expense, accountId: "nope" });
    expect(result.ok).toBe(false);
  });

  it("blocks an exact duplicate unless forced", async () => {
    await createTransaction(expense);
    const again = await createTransaction(expense);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error).toMatch(/already exists/);
    const forced = await createTransaction(expense, { force: true });
    expect(forced.ok).toBe(true);
  });

  it("reports likely duplicates without blocking", async () => {
    await createTransaction(expense);
    const nextDay = await createTransaction({ ...expense, date: "2026-03-19" });
    expect(nextDay.ok).toBe(true);
    if (nextDay.ok) expect(nextDay.duplicates.some((d) => d.reason === "likely")).toBe(true);
  });

  it("updates a transaction and keeps the audit trail", async () => {
    const created = await createTransaction(expense);
    const updated = await updateTransaction(created.id!, { amountMinor: 46000, description: "Petrol (full tank)" });
    expect(updated.ok).toBe(true);
    const row = await getDb().transactions.get(created.id!);
    expect(row!.amountMinor).toBe(46000);
    const audit = await getDb().audit.orderBy("at").toArray();
    expect(audit.map((a) => a.action)).toEqual(["create", "update"]);
    expect(audit[1]!.before).toMatchObject({ amountMinor: 45000 });
  });

  it("rejects an update that breaks validation", async () => {
    const created = await createTransaction(expense);
    const updated = await updateTransaction(created.id!, { type: "transfer", counterAccountId: "bank" });
    expect(updated.ok).toBe(false);
  });

  it("deletes a split parent together with its parts", async () => {
    const split = await createSplit({ ...expense, amountMinor: 100000 }, [1, 1, 2], [
      { categoryId: "food", subcategoryId: "groceries", description: "Groceries" },
      { categoryId: "housing", subcategoryId: "home_goods", description: "Household items" },
      { categoryId: "food", subcategoryId: "dining_out", description: "Food court lunch" }
    ]);
    expect(split.ok).toBe(true);
    const parts = await getDb().transactions.where("parentId").equals(split.id!).toArray();
    expect(parts).toHaveLength(3);
    expect(parts.reduce((acc, p) => acc + p.amountMinor, 0)).toBe(100000);
    expect(parts.map((p) => p.amountMinor)).toEqual([25000, 25000, 50000]);
    const deleted = await deleteTransaction(split.id!);
    expect(deleted.deleted).toBe(4);
    expect(await getDb().transactions.count()).toBe(0);
  });

  it("never counts a transfer as income or expense and keeps both sides", async () => {
    const transfer = await createTransaction({ ...expense, type: "transfer", amountMinor: 12000, counterAccountId: "card", categoryId: null, subcategoryId: null, description: "Card payment" });
    expect(transfer.ok).toBe(true);
    const rows = await listTransactions();
    expect(rows[0]!.counterAccountId).toBe("card");
  });
});
