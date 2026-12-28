/**
 * Reference-integrity regression tests for the second remediation pass:
 * archived accounts, currency compatibility, split adoption, goal/bill/
 * recurring account links, account deletion guards, CSV import currency and
 * backup cross-checks. Each operation must be rejected with an explanation,
 * never silently repaired.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { Account, CurrencyCode } from "@/types/finance";
import type { TransactionInput } from "@/lib/validation/schemas";
import { getDb } from "@/lib/db/schema";
import { createTransaction, updateTransaction, type WriteResult } from "@/lib/transactions/service";
import { recordTransfer } from "@/lib/finance/workflows";
import { deleteBill, removeAccount, saveAccount, saveBill, saveGoal, saveRecurring } from "@/lib/finance/repos";
import { importCandidates, type ImportCandidate } from "@/lib/import-export/import";
import { buildBackup, validateBackup } from "@/lib/import-export/backup";
import type { BackupFile } from "@/lib/validation/schemas";

const account = (id: string, type: Account["type"], currency: CurrencyCode = "INR", over: Partial<Account> = {}): Account => ({
  id,
  name: id,
  type,
  currency,
  openingMinor: 0,
  creditLimitMinor: null,
  institution: null,
  billingDay: null,
  note: null,
  includeInNetWorth: true,
  archived: false,
  valuationMode: "ledger",
  createdAt: 0,
  updatedAt: 0,
  ...over
});

const anchor = "2026-03-18";

async function seed() {
  await getDb().accounts.bulkAdd([
    account("bank", "savings"),
    account("cash", "cash"),
    account("dollar", "savings", "USD"),
    account("oldcard", "credit_card", "INR", { archived: true })
  ]);
}

const expense = (over: Partial<TransactionInput> = {}): Omit<TransactionInput, "parentId"> => ({
  amountMinor: 50000,
  currency: "INR",
  type: "expense",
  categoryId: "food",
  description: "Groceries",
  date: anchor,
  accountId: "bank",
  source: "manual",
  ...over
});

/** The error text of a failed write (empty when it unexpectedly succeeded). */
const errorOf = (result: WriteResult): string => (result.ok ? "" : result.error);

const candidate = (over: Partial<ImportCandidate> = {}): ImportCandidate => ({
  line: 2,
  date: anchor,
  time: null,
  amountMinor: 10000,
  type: "expense",
  description: "Statement row",
  merchant: null,
  reference: null,
  issues: [],
  ...over
});

describe("reference integrity", () => {
  beforeEach(seed);

  it("rejects entries that move an archived account, on either side", async () => {
    const from = await createTransaction(expense({ accountId: "oldcard" }));
    expect(from.ok).toBe(false);
    expect(errorOf(from)).toContain("active account");
    const asCounter = await recordTransfer("bank", "oldcard", 1000, anchor);
    expect(asCounter.ok).toBe(false);
    expect(errorOf(asCounter)).toContain("archived");
  });

  it("rejects entries whose currency differs from the account's", async () => {
    const wrong = await createTransaction(expense({ accountId: "dollar" }));
    expect(wrong.ok).toBe(false);
    expect(errorOf(wrong)).toContain("USD");
    const transfer = await recordTransfer("bank", "dollar", 1000, anchor);
    expect(transfer.ok).toBe(false);
    expect(errorOf(transfer)).toContain("USD");
    // A matching-currency transfer still works.
    expect((await recordTransfer("bank", "cash", 1000, anchor)).ok).toBe(true);
  });

  it("refuses to turn a standalone entry into a split part by patching parentId", async () => {
    const created = await createTransaction(expense());
    expect(created.ok).toBe(true);
    const patched = await updateTransaction(created.id!, { parentId: "tx-other" });
    expect(patched.ok).toBe(false);
    expect(errorOf(patched)).toContain("split part");
    // Nothing was written: the row is unchanged.
    expect((await getDb().transactions.get(created.id!))!.parentId).toBeNull();
  });

  it("rejects split re-allocation that would produce a non-positive part", async () => {
    const { createSplit } = await import("@/lib/transactions/service");
    const created = await createSplit(expense({ amountMinor: 1000, description: "Split" }), [1, 1], [
      { categoryId: "food", subcategoryId: null, description: "A" },
      { categoryId: "travel", subcategoryId: null, description: "B" }
    ]);
    expect(created.ok).toBe(true);
    const shrunk = await updateTransaction(created.id!, { amountMinor: 1 });
    expect(shrunk.ok).toBe(false);
    expect(errorOf(shrunk)).toContain("too small");
    // The original family is untouched.
    const children = await getDb().transactions.where("parentId").equals(created.id!).toArray();
    expect(children.reduce((acc, child) => acc + child.amountMinor, 0)).toBe(1000);
  });

  it("validates the linked account of a goal (existence, archive, currency)", async () => {
    const missing = await saveGoal({ name: "G1", kind: "custom", targetMinor: 100000, currency: "INR", accountId: "ghost" });
    expect(missing.ok).toBe(false);
    expect(errorOf(missing)).toContain("exist");
    const archived = await saveGoal({ name: "G2", kind: "custom", targetMinor: 100000, currency: "INR", accountId: "oldcard" });
    expect(archived.ok).toBe(false);
    expect(errorOf(archived)).toContain("archived");
    const mismatched = await saveGoal({ name: "G3", kind: "custom", targetMinor: 100000, currency: "INR", accountId: "dollar" });
    expect(mismatched.ok).toBe(false);
    expect(errorOf(mismatched)).toContain("USD");
    const fine = await saveGoal({ name: "G4", kind: "custom", targetMinor: 100000, currency: "INR", accountId: "bank" });
    expect(fine.ok).toBe(true);
  });

  it("validates the paying account of a bill (existence, archive, currency)", async () => {
    const base = { name: "Rent", kind: "rent", amountMinor: 100000, currency: "INR", frequency: "monthly" as const, interval: 1, dueDay: 1, startDate: "2026-01-01", active: true };
    expect((await saveBill({ ...base, accountId: "ghost" })).ok).toBe(false);
    expect((await saveBill({ ...base, accountId: "oldcard" })).ok).toBe(false);
    expect((await saveBill({ ...base, accountId: "dollar" })).ok).toBe(false);
    expect((await saveBill({ ...base, accountId: "bank" })).ok).toBe(true);
  });

  it("validates recurring series accounts and requires the other account for moving money", async () => {
    const base = { name: "SIP", amountMinor: 50000, currency: "INR", description: "Monthly SIP", frequency: "monthly" as const, interval: 1, startDate: "2026-01-01", active: true };
    expect((await saveRecurring({ ...base, type: "transfer", accountId: "bank" })).ok).toBe(false);
    expect((await saveRecurring({ ...base, type: "transfer", accountId: "bank", counterAccountId: "bank" })).ok).toBe(false);
    expect((await saveRecurring({ ...base, type: "expense", accountId: "ghost" })).ok).toBe(false);
    expect((await saveRecurring({ ...base, type: "expense", accountId: "oldcard" })).ok).toBe(false);
    expect((await saveRecurring({ ...base, type: "expense", accountId: "dollar" })).ok).toBe(false);
    expect((await saveRecurring({ ...base, type: "transfer", accountId: "bank", counterAccountId: "dollar" })).ok).toBe(false);
    expect((await saveRecurring({ ...base, type: "expense", accountId: "bank" })).ok).toBe(true);
  });

  it("archives an account that is referenced only by a bill or a goal", async () => {
    const bill = await saveBill({ name: "Rent", kind: "rent", amountMinor: 100000, currency: "INR", frequency: "monthly", interval: 1, dueDay: 1, startDate: "2026-01-01", accountId: "cash", active: true });
    expect(bill.ok).toBe(true);
    const goal = await saveGoal({ name: "Fund", kind: "custom", targetMinor: 100000, currency: "INR", accountId: "dollar" });
    expect(goal.ok).toBe(false); // currency mismatch: INR goal against a USD account
    const dollarGoal = await saveGoal({ name: "Fund", kind: "custom", targetMinor: 100000, currency: "USD", accountId: "dollar" });
    expect(dollarGoal.ok).toBe(true);

    const onlyBill = await removeAccount("cash");
    expect(onlyBill).toMatchObject({ ok: true, archived: true });
    expect((await getDb().accounts.get("cash"))!.archived).toBe(true);

    const onlyGoal = await removeAccount("dollar");
    expect(onlyGoal).toMatchObject({ ok: true, archived: true });
    expect((await getDb().accounts.get("dollar"))!.archived).toBe(true);

    // A truly unused account is deleted; history is never destroyed.
    const unused = await saveAccount({ name: "Empty", type: "savings", currency: "INR", openingMinor: 0, includeInNetWorth: true, archived: false, valuationMode: "ledger" });
    expect((await removeAccount(unused.id!))).toMatchObject({ ok: true, archived: false });
    expect(await getDb().accounts.get(unused.id!)).toBeUndefined();
  });

  it("refuses a CSV import whose currency differs from the account's", async () => {
    const okImport = await importCandidates([candidate()], { fileName: "s.csv", accountId: "bank", currency: "INR" });
    expect(okImport.ok).toBe(true);
    expect(okImport.created).toBe(1);
    const wrongCurrency = await importCandidates([candidate()], { fileName: "s.csv", accountId: "dollar", currency: "USD" });
    // A USD account with USD rows works; an INR account with USD rows does not.
    expect(wrongCurrency.ok).toBe(true);
    const mismatch = await importCandidates([candidate()], { fileName: "s.csv", accountId: "bank", currency: "USD" });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.error).toContain("read as USD");
  });

  it("backup validation rejects broken splits, missing goal references and payment mismatches", async () => {
    expect((await createTransaction(expense())).ok).toBe(true);
    const backup = await buildBackup();
    const good = validateBackup(backup);
    expect(good.ok).toBe(true);

    // Break the split sum: children that no longer add up to the parent.
    const { createSplit } = await import("@/lib/transactions/service");
    const split = await createSplit(expense({ amountMinor: 1000, description: "Split" }), [1, 1], [
      { categoryId: "food", subcategoryId: null, description: "A" },
      { categoryId: "travel", subcategoryId: null, description: "B" }
    ]);
    expect(split.ok).toBe(true);
    const withSplit = await buildBackup();
    const tampered = JSON.parse(JSON.stringify(withSplit)) as unknown as BackupFile;
    const child = tampered.data.transactions.find((row) => typeof row.parentId === "string");
    child!.amountMinor = 999;
    const splitIssues = validateBackup(tampered);
    expect(splitIssues.ok).toBe(false);
    expect(splitIssues.issues.some((issue) => issue.includes("parent is 1000"))).toBe(true);

    // A transaction pointing at a goal that is not in the file.
    const orphanGoal = JSON.parse(JSON.stringify(backup)) as unknown as BackupFile;
    orphanGoal.data.transactions[0]!.goalId = "goal-missing";
    const goalIssues = validateBackup(orphanGoal);
    expect(goalIssues.ok).toBe(false);
    expect(goalIssues.issues.some((issue) => issue.includes("goal"))).toBe(true);

    // A bill payment whose amount no longer mirrors its transaction.
    const { payBill } = await import("@/lib/finance/workflows");
    const bill = await saveBill({ name: "Rent", kind: "rent", amountMinor: 100000, currency: "INR", frequency: "monthly", interval: 1, dueDay: 1, startDate: "2026-01-01", accountId: "bank", active: true });
    expect(bill.ok).toBe(true);
    expect((await payBill(bill.id!, { dueDate: "2026-03-01", paidOn: "2026-02-28" })).ok).toBe(true);
    const withPayment = await buildBackup();
    const tamperedPayment = JSON.parse(JSON.stringify(withPayment)) as unknown as BackupFile;
    tamperedPayment.data.billPayments[0]!.amountMinor = 12345;
    const paymentIssues = validateBackup(tamperedPayment);
    expect(paymentIssues.ok).toBe(false);
    expect(paymentIssues.issues.some((issue) => issue.includes("does not match"))).toBe(true);
  });
});
