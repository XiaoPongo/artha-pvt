/**
 * Atomicity and referential-integrity regression tests.
 *
 * Each test forces a failure in the middle of a multi-table write and asserts
 * that nothing was committed — no half splits, no paid bills without ledger
 * rows, no rows pointing at accounts that do not exist.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Account, Bill } from "@/types/finance";
import { getDb } from "@/lib/db/schema";
import { createSplit, createTransaction, deleteTransaction, reverseTransaction, updateTransaction } from "@/lib/transactions/service";
import { payBill, unpayBill, recordTransfer, contributeToGoal } from "@/lib/finance/workflows";
import { saveBill, saveGoal } from "@/lib/finance/repos";
import { importCandidates, buildImportCandidates, EMPTY_MAPPING, removeImportBatch } from "@/lib/import-export/import";
import { checkIntegrity, computeBalances } from "@/lib/finance/ledger";

/** Error text of a failed write (typed for the not-ok branch). */
function errorOf(result: { ok: boolean; error?: string; issues?: string[] }): string {
  return result.ok ? "" : `${result.error ?? ""} ${result.issues?.join(" ") ?? ""}`.trim();
}

const account = (id: string, type: Account["type"] = "savings", openingMinor = 0): Account => ({
  id,
  name: id,
  type,
  currency: "INR",
  openingMinor,
  creditLimitMinor: null,
  institution: null,
  billingDay: null,
  note: null,
  includeInNetWorth: true,
  archived: false,
  valuationMode: "ledger",
  createdAt: 0,
  updatedAt: 0
});

const baseInput = {
  amountMinor: 100000,
  currency: "INR" as const,
  type: "expense" as const,
  categoryId: "food" as string | null,
  description: "Groceries",
  date: "2026-03-10",
  accountId: "bank",
  tags: [],
  note: null,
  source: "manual" as const
};

async function seed() {
  await getDb().accounts.bulkAdd([account("bank", "savings", 500000), account("cash", "cash", 50000), account("card", "credit_card")]);
}

const billRow = (over: Partial<Bill> = {}): Omit<Bill, "id" | "createdAt" | "updatedAt"> => ({
  name: "Rent",
  kind: "rent",
  amountMinor: 2000000,
  currency: "INR",
  frequency: "monthly",
  interval: 1,
  dueDay: 5,
  dueMonth: null,
  weekday: null,
  startDate: "2026-01-05",
  endDate: null,
  categoryId: "housing",
  accountId: "bank",
  active: true,
  note: null,
  ...over
});

describe("atomicity: splits", () => {
  beforeEach(seed);

  it("writes parent and parts together, and rolls back the parent when a part fails", async () => {
    const ok = await createSplit({ ...baseInput, amountMinor: 30000 }, [1, 1], [
      { categoryId: "food", subcategoryId: null, description: "Food part" },
      { categoryId: "transport", subcategoryId: null, description: "Ride part" }
    ]);
    expect(ok.ok).toBe(true);
    const db = getDb();
    expect(await db.transactions.count()).toBe(3);
    const parts = await db.transactions.where("parentId").equals(ok.id!).toArray();
    expect(parts.reduce((acc, part) => acc + part.amountMinor, 0)).toBe(30000);

    // Force a failure on the children write: the parent must roll back too.
    const originalBulkAdd = db.transactions.bulkAdd.bind(db.transactions);
    db.transactions.bulkAdd = (async () => {
      throw new Error("simulated quota exceeded");
    }) as unknown as typeof db.transactions.bulkAdd;
    const countBefore = await db.transactions.count();
    await expect(
      createSplit({ ...baseInput, amountMinor: 50000, description: "Should not persist" }, [1, 1], [
        { categoryId: "food", subcategoryId: null, description: "A" },
        { categoryId: "food", subcategoryId: null, description: "B" }
      ])
    ).rejects.toThrow("simulated quota exceeded");
    db.transactions.bulkAdd = originalBulkAdd;
    expect(await db.transactions.count()).toBe(countBefore);
    const all = await db.transactions.toArray();
    expect(all.some((row) => row.description === "Should not persist")).toBe(false);
  });

  it("refuses a split whose parts cannot be allocated (bad weights) without writing a parent", async () => {
    const bad = await createSplit({ ...baseInput, amountMinor: 50000 }, [1, -2], [
      { categoryId: "food", subcategoryId: null, description: "A" },
      { categoryId: "food", subcategoryId: null, description: "B" }
    ]);
    expect(bad.ok).toBe(false);
    expect(await getDb().transactions.count()).toBe(0);
  });

  it("validates split parts through the same schema as any row (invalid category refused)", async () => {
    const bad = await createSplit({ ...baseInput, amountMinor: 50000 }, [1, 1], [
      { categoryId: "not-a-category", subcategoryId: null, description: "A" },
      { categoryId: "food", subcategoryId: null, description: "B" }
    ]);
    expect(bad.ok).toBe(false);
    expect(errorOf(bad)).toContain("part 1");
    expect(await getDb().transactions.count()).toBe(0);
  });

  it("refuses a split whose parent is invalid (unknown account) without writing anything", async () => {
    const bad = await createSplit({ ...baseInput, accountId: "ghost" }, [1, 1], [
      { categoryId: "food", subcategoryId: null, description: "A" },
      { categoryId: "food", subcategoryId: null, description: "B" }
    ]);
    expect(bad.ok).toBe(false);
    expect(await getDb().transactions.count()).toBe(0);
  });
});

describe("atomicity: bill payments", () => {
  beforeEach(seed);

  it("writes the ledger row and the payment record together", async () => {
    const bill = await saveBill(billRow());
    expect(bill.ok).toBe(true);
    const result = await payBill(bill.id!, { dueDate: "2026-03-05", paidOn: "2026-03-05" });
    expect(result.ok).toBe(true);
    const db = getDb();
    expect(await db.billPayments.count()).toBe(1);
    const payment = (await db.billPayments.toArray())[0]!;
    expect((await db.transactions.get(payment.transactionId))!.billId).toBe(bill.id!);
    // The bill occurrence is settled, and balances moved once.
    const settled = await payBill(bill.id!, { dueDate: "2026-03-05", paidOn: "2026-03-06" });
    expect(settled.ok).toBe(false);
    expect(errorOf(settled)).toContain("already marked paid");
    expect(await db.transactions.count()).toBe(1);
  });

  it("concurrent payments for one due date commit exactly once", async () => {
    const bill = await saveBill(billRow());
    expect(bill.ok).toBe(true);
    const [a, b] = await Promise.all([
      payBill(bill.id!, { dueDate: "2026-03-05", paidOn: "2026-03-05" }),
      payBill(bill.id!, { dueDate: "2026-03-05", paidOn: "2026-03-05" })
    ]);
    const successes = [a, b].filter((r) => r.ok).length;
    expect(successes).toBe(1);
    const db = getDb();
    expect(await db.billPayments.count()).toBe(1);
    expect(await db.transactions.count()).toBe(1);
  });

  it("unpay removes the ledger row and the payment record together", async () => {
    const bill = await saveBill(billRow());
    expect(bill.ok).toBe(true);
    const paid = await payBill(bill.id!, { dueDate: "2026-03-05", paidOn: "2026-03-05" });
    expect(paid.ok).toBe(true);
    const db = getDb();
    const paymentId = (await db.billPayments.toArray())[0]!.id;
    // Force the transaction delete to fail: unpay must not leave the payment
    // record behind when the ledger row is gone (and vice versa).
    const originalDelete = db.transactions.delete.bind(db.transactions);
    db.transactions.delete = (async () => {
      throw new Error("simulated failure");
    }) as unknown as typeof db.transactions.delete;
    await expect(unpayBill(paymentId)).rejects.toThrow();
    db.transactions.delete = originalDelete;
    // Nothing was committed: both the payment and the row survive.
    expect(await db.billPayments.count()).toBe(1);
    expect(await db.transactions.count()).toBe(1);
    // Now the clean path removes both.
    await unpayBill(paymentId);
    expect(await db.billPayments.count()).toBe(0);
    expect(await db.transactions.count()).toBe(0);
  });
});

describe("atomicity: imports", () => {
  beforeEach(seed);

  function candidates(overrides: Array<Partial<{ date: string; description: string; amountMinor: number; type: "expense" | "income" }>>) {
    const rows = [
      ["2026-03-01", "UPI/Swiggy", "-549.00"],
      ["2026-03-02", "UPI/Zomato", "-1200.00"],
      ["2026-03-03", "Salary credit", "50000.00"],
      ...overrides.map((o) => [o.date ?? "2026-03-04", o.description ?? "Extra", String(-((o.amountMinor ?? 100) / 100).toFixed(2))])
    ];
    const header = ["date", "description", "amount"];
    const csv = [header, ...rows];
    const mapping = { ...EMPTY_MAPPING, date: 0, description: 1, amount: 2 };
    return buildImportCandidates(csv.slice(1), mapping, { signedAmount: true, defaultType: "expense" });
  }

  it("imports a batch atomically: a failure writes nothing", async () => {
    // First a successful import of three rows.
    const first = await importCandidates(candidates([]), { fileName: "a.csv", accountId: "bank", currency: "INR" });
    expect(first.created).toBe(3);
    const db = getDb();
    const count = await db.transactions.count();
    expect(count).toBe(3);

    // Now a batch whose bulkAdd fails mid-write: the whole batch aborts.
    const originalBulkAdd = db.transactions.bulkAdd.bind(db.transactions);
    db.transactions.bulkAdd = (async () => {
      throw new Error("simulated quota exceeded");
    }) as unknown as typeof db.transactions.bulkAdd;
    await expect(
      importCandidates(candidates([{ date: "2026-03-10", description: "Other", amountMinor: 700 }]), {
        fileName: "b.csv",
        accountId: "bank",
        currency: "INR"
      })
    ).rejects.toThrow("simulated quota exceeded");
    db.transactions.bulkAdd = originalBulkAdd;
    expect(await db.transactions.count()).toBe(count);
    expect(await db.importBatches.count()).toBe(1);
  });

  it("removing a batch removes its rows and any payment records pointing at them", async () => {
    const result = await importCandidates(candidates([]), { fileName: "a.csv", accountId: "bank", currency: "INR" });
    expect(result.created).toBe(3);
    // Simulate a stray payment record referencing an imported transaction.
    const db = getDb();
    const txId = (await db.transactions.where("importId").equals(result.batchId!).toArray())[0]!.id;
    await db.billPayments.add({ id: "pay_x", billId: "b1", transactionId: txId, dueDate: "2026-03-01", paidOn: "2026-03-01", amountMinor: 54900 });
    const removed = await removeImportBatch(result.batchId!);
    expect(removed).toBe(3);
    expect(await db.transactions.count()).toBe(0);
    expect(await db.billPayments.count()).toBe(0);
    expect(await db.importBatches.count()).toBe(0);
  });
});

describe("referential integrity", () => {
  beforeEach(seed);

  it("rejects a transfer whose destination account does not exist", async () => {
    const result = await recordTransfer("bank", "ghost", 1000, "2026-03-10");
    expect(result.ok).toBe(false);
    expect(errorOf(result)).toContain("does not exist");
    expect(await getDb().transactions.count()).toBe(0);
  });

  it("rejects a self-transfer at the schema boundary", async () => {
    const result = await createTransaction({ ...baseInput, type: "transfer", counterAccountId: "bank", categoryId: null });
    expect(result.ok).toBe(false);
    expect(errorOf(result)).toContain("Source and destination must differ");
    expect(await getDb().transactions.count()).toBe(0);
  });

  it("rejects a goal contribution pointing at a missing goal", async () => {
    const result = await createTransaction({ ...baseInput, type: "goal_contribution", goalId: "ghost", categoryId: null });
    expect(result.ok).toBe(false);
  });

  it("rejects contributions to an archived goal", async () => {
    const goal = await saveGoal({ name: "Bike", kind: "custom", targetMinor: 100000, currency: "INR", archived: false });
    expect(goal.ok).toBe(true);
    await getDb().goals.update(goal.id!, { archived: true });
    const result = await contributeToGoal(goal.id!, { amountMinor: 5000, date: "2026-03-10", accountId: "bank" });
    expect(result.ok).toBe(false);
    expect(errorOf(result)).toContain("archived");
  });

  it("update applies the same referential rules as create", async () => {
    const created = await createTransaction(baseInput);
    expect(created.ok).toBe(true);
    const moved = await updateTransaction(created.id!, { accountId: "ghost" });
    expect(moved.ok).toBe(false);
    expect(errorOf(moved)).toContain("exist");
    // The original row is untouched.
    expect((await getDb().transactions.get(created.id!))!.accountId).toBe("bank");
  });

  it("reports nothing twice: editing a split parent keeps the parts summing to the parent", async () => {
    const split = await createSplit({ ...baseInput, amountMinor: 30000 }, [1, 1, 1], [
      { categoryId: "food", subcategoryId: null, description: "A" },
      { categoryId: "transport", subcategoryId: null, description: "B" },
      { categoryId: "food", subcategoryId: null, description: "C" }
    ]);
    expect(split.ok).toBe(true);
    const edited = await updateTransaction(split.id!, { amountMinor: 60000, date: "2026-03-12" });
    expect(edited.ok).toBe(true);
    const db = getDb();
    const parent = (await db.transactions.get(split.id!))!;
    const parts = await db.transactions.where("parentId").equals(split.id!).toArray();
    expect(parts).toHaveLength(3);
    expect(parts.reduce((acc, part) => acc + part.amountMinor, 0)).toBe(parent.amountMinor);
    expect(parts.every((part) => part.date === parent.date)).toBe(true);
    // Integrity checker agrees.
    const issues = checkIntegrity(await db.transactions.toArray(), new Map((await db.accounts.toArray()).map((a) => [a.id, a])));
    expect(issues).toEqual([]);
  });

  it("refuses edits that would let a split part drift from its parent", async () => {
    const split = await createSplit({ ...baseInput, amountMinor: 30000 }, [1, 1], [
      { categoryId: "food", subcategoryId: null, description: "A" },
      { categoryId: "transport", subcategoryId: null, description: "B" }
    ]);
    expect(split.ok).toBe(true);
    const partId = (await getDb().transactions.where("parentId").equals(split.id!).toArray())[0]!.id;
    const bad = await updateTransaction(partId, { amountMinor: 99000 });
    expect(bad.ok).toBe(false);
    expect(errorOf(bad)).toContain("split part");
    // Category edits on a part remain allowed (that is what parts are for).
    const good = await updateTransaction(partId, { categoryId: "transport" });
    expect(good.ok).toBe(true);
  });

  it("deleting a split part removes the whole family", async () => {
    const split = await createSplit({ ...baseInput, amountMinor: 30000 }, [1, 1], [
      { categoryId: "food", subcategoryId: null, description: "A" },
      { categoryId: "transport", subcategoryId: null, description: "B" }
    ]);
    expect(split.ok).toBe(true);
    const partId = (await getDb().transactions.where("parentId").equals(split.id!).toArray())[0]!.id;
    const result = await deleteTransaction(partId);
    expect(result.deleted).toBe(3);
    expect(await getDb().transactions.count()).toBe(0);
  });
});

describe("reversal correctness", () => {
  beforeEach(seed);

  it("reversing an expense writes a refund that restores the balance exactly", async () => {
    const expense = await createTransaction(baseInput);
    expect(expense.ok).toBe(true);
    const before = computeBalances(await getDb().transactions.toArray(), await getDb().accounts.toArray()).get("bank")!;
    const reversal = await reverseTransaction(expense.id!);
    expect(reversal.ok).toBe(true);
    const after = computeBalances(await getDb().transactions.toArray(), await getDb().accounts.toArray()).get("bank")!;
    expect(after - before).toBe(baseInput.amountMinor);
  });

  it("reversing an income REDUCES the balance (regression: it used to add)", async () => {
    const income = await createTransaction({ ...baseInput, type: "income", categoryId: null, description: "Freelance" });
    expect(income.ok).toBe(true);
    const before = computeBalances(await getDb().transactions.toArray(), await getDb().accounts.toArray()).get("bank")!;
    const reversal = await reverseTransaction(income.id!);
    expect(reversal.ok).toBe(true);
    const rows = await getDb().transactions.toArray();
    const after = computeBalances(rows, await getDb().accounts.toArray()).get("bank")!;
    expect(after - before).toBe(-baseInput.amountMinor);
    // The reversal is an outward adjustment, not a credit.
    const reversalRow = rows.find((row) => row.id === reversal.id)!;
    expect(reversalRow.type).toBe("adjustment");
    expect(reversalRow.direction).toBe("out");
  });

  it("reversing a transfer sends the money back the other way", async () => {
    const transfer = await recordTransfer("bank", "cash", 20000, "2026-03-10");
    expect(transfer.ok).toBe(true);
    const before = computeBalances(await getDb().transactions.toArray(), await getDb().accounts.toArray());
    const reversal = await reverseTransaction(transfer.id!);
    expect(reversal.ok).toBe(true);
    const after = computeBalances(await getDb().transactions.toArray(), await getDb().accounts.toArray());
    expect(after.get("bank")! - before.get("bank")!).toBe(20000);
    expect(after.get("cash")! - before.get("cash")!).toBe(-20000);
  });

  it("refuses to reverse a split part", async () => {
    const split = await createSplit({ ...baseInput, amountMinor: 30000 }, [1, 1], [
      { categoryId: "food", subcategoryId: null, description: "A" },
      { categoryId: "transport", subcategoryId: null, description: "B" }
    ]);
    const partId = (await getDb().transactions.where("parentId").equals(split.id!).toArray())[0]!.id;
    const result = await reverseTransaction(partId);
    expect(result.ok).toBe(false);
    expect(errorOf(result)).toContain("whole split");
  });
});
