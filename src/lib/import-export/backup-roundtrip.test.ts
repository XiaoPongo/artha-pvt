/**
 * Backup round-trip integrity tests: export → clear → restore → compare
 * every row and every computed financial result. Also covers corrupted
 * files, merge mode and atomicity of the restore write.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Account } from "@/types/finance";
import { getDb, resetDbForTests } from "@/lib/db/schema";
import { getSettings, updateSettings } from "@/lib/db/settings";
import { createSplit, createTransaction } from "@/lib/transactions/service";
import { contributeToGoal, payBill, recordTransfer } from "@/lib/finance/workflows";
import { saveBill, saveGoal } from "@/lib/finance/repos";
import { buildBackup, deleteAllData, restoreBackup, validateBackup } from "./backup";
import type { BackupFile, TransactionInput } from "@/lib/validation/schemas";
import { checkIntegrity, computeBalances, netWorth } from "@/lib/finance/ledger";
import { totals, leafRows } from "@/lib/reporting/engine";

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

const expense = (over: Partial<TransactionInput> = {}): TransactionInput => ({
  amountMinor: 45000,
  currency: "INR",
  type: "expense",
  categoryId: "food",
  description: "Lunch",
  date: "2026-03-05",
  accountId: "bank",
  tags: [],
  note: null,
  source: "manual",
  ...over
});

async function seedRich() {
  await getDb().accounts.bulkAdd([account("bank", "savings", 1000000), account("cash", "cash", 20000), account("card", "credit_card", 0)]);
  await createTransaction(expense());
  await createTransaction({ ...expense(), type: "income", categoryId: null, description: "Salary", amountMinor: 900000, date: "2026-03-01" });
  await createTransaction({ ...expense(), type: "refund", categoryId: null, description: "Refund", amountMinor: 5000, date: "2026-03-06" });
  const transfer = await recordTransfer("bank", "cash", 30000, "2026-03-07");
  expect(transfer.ok).toBe(true);
  const split = await createSplit({ ...expense(), amountMinor: 120000, description: "Bigbasket", date: "2026-03-08" }, [2, 1], [
    { categoryId: "food", subcategoryId: null, description: "Groceries" },
    { categoryId: "shopping", subcategoryId: null, description: "Supplies" }
  ]);
  expect(split.ok).toBe(true);
  const goal = await saveGoal({ name: "Emergency fund", kind: "emergency_fund", targetMinor: 500000, currency: "INR", archived: false });
  expect(goal.ok).toBe(true);
  const contributed = await contributeToGoal(goal.id!, { amountMinor: 100000, date: "2026-03-09", accountId: "bank" });
  expect(contributed.ok).toBe(true);
  const bill = await saveBill({ name: "Netflix", kind: "subscription", amountMinor: 79900, currency: "INR", frequency: "monthly", interval: 1, dueDay: 10, dueMonth: null, weekday: null, startDate: "2026-01-10", endDate: null, categoryId: "entertainment", accountId: "bank", active: true, note: null });
  expect(bill.ok).toBe(true);
  const paid = await payBill(bill.id!, { dueDate: "2026-03-10", paidOn: "2026-03-10" });
  expect(paid.ok).toBe(true);
  await updateSettings({ monthlyIncomeMinor: 900000, country: "IN" });
}

async function financialFingerprint() {
  const db = getDb();
  const [accounts, txs, goals, bills, billPayments] = await Promise.all([db.accounts.toArray(), db.transactions.toArray(), db.goals.toArray(), db.bills.toArray(), db.billPayments.toArray()]);
  const balances = computeBalances(txs, accounts);
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const vault = 0;
  const periodTotals = totals(leafRows(txs.filter((tx) => tx.date >= "2026-03-01" && tx.date <= "2026-03-31")));
  return {
    counts: { accounts: accounts.length, transactions: txs.length, goals: goals.length, bills: bills.length, billPayments: billPayments.length },
    balances: [...balances.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, balance]) => `${id}:${balance}`),
    netWorth: netWorth(balances, accounts, vault).netWorthMinor,
    income: periodTotals.incomeMinor,
    expense: periodTotals.expenseMinor,
    refund: periodTotals.refundsMinor,
    transfer: periodTotals.transferMinor,
    integrity: checkIntegrity(txs, accountMap).length,
    sortedRows: txs.map((tx) => `${tx.id}|${tx.amountMinor}|${tx.date}|${tx.type}|${tx.parentId ?? ""}|${tx.dedupeKey ?? ""}`).sort()
  };
}

describe("backup and restore", () => {
  beforeEach(seedRich);

  it("round-trips every record and every computed result", async () => {
    const backup = await buildBackup();
    const before = await financialFingerprint();

    await deleteAllData();
    expect((await financialFingerprint()).counts.transactions).toBe(0);

    const restore = await restoreBackup(JSON.parse(JSON.stringify(backup)), { mode: "replace" });
    expect(restore.ok).toBe(true);
    expect(restore.restored.transactions).toBe(before.counts.transactions);
    expect(restore.skipped).toBe(0);

    const after = await financialFingerprint();
    expect(after.counts).toEqual(before.counts);
    expect(after.balances).toEqual(before.balances);
    expect(after.netWorth).toBe(before.netWorth);
    expect(after.income).toBe(before.income);
    expect(after.expense).toBe(before.expense);
    expect(after.refund).toBe(before.refund);
    expect(after.transfer).toBe(before.transfer);
    expect(after.integrity).toBe(0);
    expect(after.sortedRows).toEqual(before.sortedRows);
    // Preferences travelled with the backup; secrets did not.
    expect((await getSettings()).monthlyIncomeMinor).toBe(900000);
    expect((await getSettings()).pinHash ?? null).toBeNull();
  });

  it("refuses a damaged or foreign file and leaves the ledger untouched", async () => {
    const before = await financialFingerprint();
    const cases: unknown[] = [
      null,
      { format: "someone-elses-backup", version: 1, data: {} },
      { ...await buildBackup(), version: 99 },
      "not json at all"
    ];
    for (const bad of cases) {
      const validation = validateBackup(bad);
      expect(validation.ok).toBe(false);
      const restore = await restoreBackup(bad, { mode: "replace" });
      expect(restore.ok).toBe(false);
    }
    expect((await financialFingerprint()).sortedRows).toEqual(before.sortedRows);
  });

  it("refuses a backup with broken references between rows", async () => {
    const backup = await buildBackup();
    // Remove an account that transactions point at.
    backup.data.accounts = backup.data.accounts.filter((row) => row.id !== "cash");
    const validation = validateBackup(backup);
    expect(validation.ok).toBe(false);
    expect(validation.issues.some((issue) => issue.includes("account does not exist"))).toBe(true);
  });

  it("merge mode keeps existing rows and skips ids that already exist", async () => {
    const backup = await buildBackup();
    const before = await financialFingerprint();
    const restore = await restoreBackup(JSON.parse(JSON.stringify(backup)), { mode: "merge" });
    expect(restore.ok).toBe(true);
    // Everything already existed, so nothing was re-added.
    expect(restore.skipped).toBeGreaterThan(0);
    expect(restore.restored.transactions).toBe(0);
    const after = await financialFingerprint();
    expect(after.sortedRows).toEqual(before.sortedRows);
    expect(after.balances).toEqual(before.balances);
  });

  it("a restore that fails mid-write leaves the previous database intact", async () => {
    const backup: BackupFile = await buildBackup();
    const before = await financialFingerprint();
    const db = getDb();
    const originalBulkAdd = db.transactions.bulkAdd.bind(db.transactions);
    db.transactions.bulkAdd = (async () => {
      throw new Error("simulated failure");
    }) as unknown as typeof db.transactions.bulkAdd;
    await expect(restoreBackup(JSON.parse(JSON.stringify(backup)), { mode: "replace" })).rejects.toThrow("simulated failure");
    db.transactions.bulkAdd = originalBulkAdd;
    // The database is exactly as it was: replace-mode clearing is part of
    // the same transaction and was rolled back.
    const after = await financialFingerprint();
    expect(after.sortedRows).toEqual(before.sortedRows);
    expect(after.balances).toEqual(before.balances);
  });
});

describe("database reset", () => {
  beforeEach(seedRich);

  it("delete-all removes every financial table but keeps the lock settings", async () => {
    await updateSettings({ pinHash: "x", pinSalt: "y", lockEnabled: true });
    await deleteAllData();
    const db = getDb();
    for (const table of ["accounts", "transactions", "goals", "bills", "billPayments", "valuations", "budgets", "recurringSeries", "conversations", "messages"] as const) {
      expect(await db.table(table).count()).toBe(0);
    }
    const settings = await getSettings();
    expect(settings.pinHash).toBe("x");
    expect(settings.lockEnabled).toBe(true);
  });
});
