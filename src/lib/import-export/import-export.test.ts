import { beforeEach, describe, expect, it } from "vitest";
import type { Account } from "@/types/finance";
import { getDb } from "@/lib/db/schema";
import { updateSettings } from "@/lib/db/settings";
import { createTransaction } from "@/lib/transactions/service";
import { saveAccount } from "@/lib/finance/repos";
import { contributeToGoal, payBill } from "@/lib/finance/workflows";
import { computeBalances } from "@/lib/finance/ledger";
import { buildBackup, deleteAllData, publicSettings, restoreBackup, tableToCsv, transactionsToCsv, transactionsToJson, validateBackup } from "./backup";
import { buildImportCandidates, detectCsvColumns, EMPTY_MAPPING, importCandidates, listImportBatches, removeImportBatch } from "./import";
import { detectDelimiter, parseAmountToMinor, parseCsv, parseStatementDate, parseStatementTime, toCsv } from "./csv";

const account = (id: string, type: Account["type"], openingMinor = 0): Account => ({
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

async function seed() {
  const db = getDb();
  await db.accounts.bulkAdd([account("bank", "savings", 10000000), account("cash", "cash", 50000)]);
  await updateSettings({ paydayDay: 5 });
  await createTransaction({ amountMinor: 45000, currency: "INR", type: "expense", categoryId: "transport", subcategoryId: "fuel", merchant: "Indian Oil", description: "Petrol", date: "2026-03-18", accountId: "bank", source: "manual" });
  await createTransaction({ amountMinor: 8000000, currency: "INR", type: "income", categoryId: "income_salary", description: "March salary", date: "2026-03-01", accountId: "bank", source: "manual" });
  await createTransaction({ amountMinor: 1000, currency: "INR", type: "transfer", description: "ATM", date: "2026-03-10", accountId: "bank", counterAccountId: "cash", source: "manual" });
  const goal = await getDb().goals.add({ id: "goal", name: "Japan", kind: "travel", targetMinor: 1000000, currency: "INR", targetDate: null, accountId: null, note: null, archived: false, createdAt: 0, updatedAt: 0 });
  await contributeToGoal(goal, { amountMinor: 20000, date: "2026-03-12", accountId: "bank" });
  await getDb().bills.add({ id: "bill", name: "Rent", kind: "rent", amountMinor: 1800000, currency: "INR", frequency: "monthly", interval: 1, dueDay: 1, dueMonth: null, weekday: null, startDate: "2026-01-01", endDate: null, categoryId: "housing", accountId: "bank", active: true, note: null, createdAt: 0, updatedAt: 0 });
  await payBill("bill", { dueDate: "2026-03-01", paidOn: "2026-02-28" });
}

const balances = async () => {
  const db = getDb();
  const [accounts, txs] = await Promise.all([db.accounts.toArray(), db.transactions.toArray()]);
  return [...computeBalances(txs, accounts).entries()].sort((a, b) => a[0].localeCompare(b[0]));
};

describe("csv reader and writer", () => {
  it("parses quoted fields, escaped quotes and different line endings", () => {
    const rows = parseCsv('a,b,c\r\n"Petrol, full tank","He said ""hi""",\n\nlast,1,2');
    expect(rows).toEqual([
      ["a", "b", "c"],
      ["Petrol, full tank", 'He said "hi"', ""],
      ["last", "1", "2"]
    ]);
    expect(parseCsv("a\tb\n1\t2")).toEqual([
      ["a", "b"],
      ["1", "2"]
    ]);
  });

  it("detects the delimiter and round-trips through the writer", () => {
    expect(detectDelimiter("a;b;c\n1;2;3\n")).toBe(";");
    expect(detectDelimiter("a\tb\tc\n1\t2\t3\n")).toBe("\t");
    expect(detectDelimiter("a,b,c\n1,2,3\n")).toBe(",");
    const text = toCsv([["a,b", 'say "hi"', "line\nbreak"], ["1", "", "3"]]);
    expect(parseCsv(text)).toEqual([["a,b", 'say "hi"', "line\nbreak"], ["1", "", "3"]]);
    expect(text.endsWith("\r\n")).toBe(true);
  });

  it("reads amounts the way statements write them", () => {
    expect(parseAmountToMinor("1,234.50")).toBe(123450);
    expect(parseAmountToMinor("₹1,234.50")).toBe(123450);
    expect(parseAmountToMinor("(500)")).toBe(-50000);
    expect(parseAmountToMinor("500 DR")).toBe(-50000);
    expect(parseAmountToMinor("500.00 CR")).toBe(50000);
    expect(parseAmountToMinor("-1,000")).toBe(-100000);
    expect(parseAmountToMinor("12")).toBe(1200);
    expect(parseAmountToMinor("7.5")).toBe(750);
    expect(parseAmountToMinor("")).toBeNull();
    expect(parseAmountToMinor("N/A")).toBeNull();
  });

  it("reads dates day-first and rejects impossible dates", () => {
    expect(parseStatementDate("02/03/2026")).toBe("2026-03-02");
    expect(parseStatementDate("5-3-2026")).toBe("2026-03-05");
    expect(parseStatementDate("02-Mar-2026")).toBe("2026-03-02");
    expect(parseStatementDate("5 March 2026")).toBe("2026-03-05");
    expect(parseStatementDate("Mar 5, 2026")).toBe("2026-03-05");
    expect(parseStatementDate("2026-03-02 14:31:11")).toBe("2026-03-02");
    expect(parseStatementDate("31/02/2026")).toBeNull();
    expect(parseStatementDate("5/13/2026")).toBeNull();
    expect(parseStatementDate("")).toBeNull();
    expect(parseStatementTime("14:31:11")).toBe("14:31");
    expect(parseStatementTime("2:05 PM")).toBe("14:05");
    expect(parseStatementTime("09:30 AM")).toBe("09:30");
    expect(parseStatementTime("25:00")).toBeNull();
  });
});

describe("statement import", () => {
  it("maps common Indian statement headers", () => {
    const hdfc = detectCsvColumns(["Date", "Narration", "Value Date", "Debit Amount", "Credit Amount", "Chq./Ref. No.", "Closing Balance"]);
    expect(hdfc).toEqual({ ...EMPTY_MAPPING, date: 0, description: 1, debit: 3, credit: 4, reference: 5 });
    const sbi = detectCsvColumns(["Txn Date", "Value Date", "Description", "Ref No./Cheque No.", "Debit", "Credit", "Balance"]);
    expect(sbi).toEqual({ ...EMPTY_MAPPING, date: 0, description: 2, reference: 3, debit: 4, credit: 5 });
    const signed = detectCsvColumns(["Date", "Description", "Amount"]);
    expect(signed).toEqual({ ...EMPTY_MAPPING, date: 0, description: 1, amount: 2 });
    expect(detectCsvColumns(["Date", "Description", "Closing Balance"])).toEqual({ ...EMPTY_MAPPING, date: 0, description: 1 });
  });

  it("turns debit and credit rows into expenses and income", () => {
    const mapping = detectCsvColumns(["Date", "Narration", "Debit", "Credit", "Ref No."]);
    const rows = [
      ["02/03/2026", "UPI/P2M/GOOGLE INDIA", "450.00", "", "UPI123"],
      ["03/03/2026", "NEFT Cr-SALARY", "", "80,000.00", "NEFT456"],
      ["04/03/2026", "Empty row", "", "", ""],
      ["bad date", "Something", "100.00", "", ""]
    ];
    const candidates = buildImportCandidates(rows, mapping, { signedAmount: false, defaultType: "expense" });
    expect(candidates[0]).toMatchObject({ line: 2, date: "2026-03-02", amountMinor: 45000, type: "expense", description: "UPI/P2M/GOOGLE INDIA", reference: "UPI123", issues: [] });
    expect(candidates[1]).toMatchObject({ line: 3, date: "2026-03-03", amountMinor: 8000000, type: "income", issues: [] });
    expect(candidates[2]!.issues).toEqual(["No readable amount"]);
    expect(candidates[3]!.issues).toEqual(["No readable date"]);
  });

  it("treats a single amount column as signed or as one direction", () => {
    const mapping = { ...EMPTY_MAPPING, date: 0, description: 1, amount: 2 };
    const rows = [
      ["2026-03-02", "Swiggy", "-320.50"],
      ["2026-03-03", "Refund", "120.00"]
    ];
    expect(buildImportCandidates(rows, mapping, { signedAmount: true, defaultType: "expense" }).map((c) => c.type)).toEqual(["expense", "income"]);
    expect(buildImportCandidates(rows, mapping, { signedAmount: false, defaultType: "expense" }).map((c) => c.type)).toEqual(["expense", "expense"]);
  });

  describe("writing to the ledger", () => {
    beforeEach(seed);

    const file = ["Date,Narration,Debit,Credit,Ref No.", "02/03/2026,UPI/P2M/GOOGLE INDIA,450.00,,UPI123", "03/03/2026,NEFT Cr-SALARY,,80000.00,NEFT456", "02/03/2026,UPI/P2M/GOOGLE INDIA,450.00,,UPI123"];
    const candidates = () => buildImportCandidates(parseCsv(file.join("\n")).slice(1), detectCsvColumns(parseCsv(file.join("\n"))[0]!), { signedAmount: false, defaultType: "expense" });

    it("imports each distinct row once and records the batch", async () => {
      const outcome = await importCandidates(candidates(), { fileName: "hdfc-march.csv", accountId: "bank", currency: "INR" });
      expect(outcome).toMatchObject({ ok: true, created: 2, skipped: 0, duplicates: 1 });
      const imported = await getDb().transactions.where("importId").equals(outcome.batchId!).toArray();
      expect(
        imported
          .map((tx) => [tx.type, tx.amountMinor, tx.date, tx.note] as const)
          .sort((a, b) => a[2].localeCompare(b[2]))
      ).toEqual([
        ["expense", 45000, "2026-03-02", "Ref: UPI123"],
        ["income", 8000000, "2026-03-03", "Ref: NEFT456"]
      ]);
      const batches = await listImportBatches();
      expect(batches).toHaveLength(1);
      expect(batches[0]).toMatchObject({ fileName: "hdfc-march.csv", source: "csv", count: 2 });

      // Importing the same statement again, or part of it, adds nothing.
      const again = await importCandidates(candidates(), { fileName: "hdfc-march-again.csv", accountId: "bank", currency: "INR" });
      expect(again).toMatchObject({ ok: true, created: 0, duplicates: 3, batchId: null });
      expect(await getDb().transactions.count()).toBe(7);
    });

    it("removes an import with its rows", async () => {
      const before = await getDb().transactions.count();
      const outcome = await importCandidates(candidates(), { fileName: "hdfc-march.csv", accountId: "bank", currency: "INR" });
      expect(await removeImportBatch(outcome.batchId!)).toBe(2);
      expect(await getDb().transactions.count()).toBe(before);
      expect(await getDb().importBatches.count()).toBe(0);
      expect(await removeImportBatch("missing")).toBe(0);
    });

    it("refuses an unknown or archived account", async () => {
      expect((await importCandidates(candidates(), { fileName: "x.csv", accountId: "nope", currency: "INR" })).ok).toBe(false);
      await saveAccount({ id: "bank", name: "HDFC", type: "savings", currency: "INR", openingMinor: 0, includeInNetWorth: true, archived: true, valuationMode: "ledger" });
      expect((await importCandidates(candidates(), { fileName: "x.csv", accountId: "bank", currency: "INR" })).ok).toBe(false);
    });
  });
});

describe("backups", () => {
  beforeEach(seed);

  it("round-trips the ledger, balances, links and preferences", async () => {
    const backup = await buildBackup();
    const text = JSON.stringify(backup);
    expect(text).not.toContain("pinHash");
    expect(backup.settings).toMatchObject({ paydayDay: 5, baseCurrency: "INR" });

    const validation = validateBackup(JSON.parse(text));
    expect(validation).toMatchObject({ ok: true, counts: { accounts: 2, transactions: 5, bills: 1, billPayments: 1, goals: 1 } });
    expect(validation.issues).toEqual([]);

    const before = await balances();
    await deleteAllData();
    expect(await getDb().transactions.count()).toBe(0);

    const restored = await restoreBackup(JSON.parse(text), { mode: "replace" });
    expect(restored.ok).toBe(true);
    expect(restored.restored.transactions).toBe(5);
    expect(await balances()).toEqual(before);
    expect((await getDb().settings.get("app"))!.paydayDay).toBe(5);
    const payment = (await getDb().billPayments.toArray())[0]!;
    expect(await getDb().transactions.get(payment.transactionId)).toMatchObject({ billId: "bill", type: "expense" });
    const goalRows = await getDb().transactions.where("goalId").equals("goal").toArray();
    expect(goalRows).toHaveLength(1);
  });

  it("rejects files that are not ARTHA backups or that contain broken rows", async () => {
    expect(validateBackup({ hello: "world" })).toMatchObject({ ok: false });
    expect(validateBackup(null)).toMatchObject({ ok: false });

    const backup = await buildBackup();
    const brokenAccount = JSON.parse(JSON.stringify(backup)) as typeof backup;
    brokenAccount.data.transactions[0]!.accountId = "missing";
    const rejected = validateBackup(brokenAccount);
    expect(rejected.ok).toBe(false);
    expect(rejected.issues.join(" ")).toMatch(/account does not exist/);
    expect((await restoreBackup(brokenAccount, { mode: "replace" })).ok).toBe(false);

    const brokenType = JSON.parse(JSON.stringify(backup)) as typeof backup;
    brokenType.data.transactions[0]!.type = "donation";
    expect(validateBackup(brokenType).ok).toBe(false);

    const wrongVersion = { ...backup, version: 99 };
    expect(validateBackup(wrongVersion).ok).toBe(false);
  });

  it("merges without duplicating rows that already exist", async () => {
    const backup = await buildBackup();
    const result = await restoreBackup(JSON.parse(JSON.stringify(backup)), { mode: "merge" });
    expect(result).toMatchObject({ ok: true, restored: { accounts: 0, transactions: 0, bills: 0, billPayments: 0, goals: 0 }, skipped: 10 });

    await deleteAllData();
    await getDb().accounts.bulkAdd([account("bank", "savings", 10000000)]);
    const merged = await restoreBackup(JSON.parse(JSON.stringify(backup)), { mode: "merge" });
    expect(merged.restored.accounts).toBe(1);
    expect(await getDb().accounts.count()).toBe(2);
    expect(await getDb().transactions.count()).toBe(5);
  });

  it("deletes everything and leaves a purge entry in the audit log", async () => {
    await deleteAllData();
    const db = getDb();
    expect(await db.accounts.count()).toBe(0);
    expect(await db.transactions.count()).toBe(0);
    expect(await db.goals.count()).toBe(0);
    expect(await db.bills.count()).toBe(0);
    expect(await db.billPayments.count()).toBe(0);
    const audit = await db.audit.toArray();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "purge", entity: "backup" });
  });

  it("exports only portable preferences", () => {
    const exported = publicSettings({ baseCurrency: "INR", paydayDay: 1, pinHash: "secret", pinSalt: "salt", lockEnabled: true, locale: "en-IN" });
    expect(exported).toEqual({ baseCurrency: "INR", paydayDay: 1, locale: "en-IN" });
  });
});

describe("exports", () => {
  beforeEach(seed);

  it("writes a CSV that can be read back with exact amounts", async () => {
    const db = getDb();
    const [txs, accounts] = await Promise.all([db.transactions.toArray(), db.accounts.toArray()]);
    const csv = transactionsToCsv(txs, accounts);
    const rows = parseCsv(csv);
    expect(rows[0]).toEqual(["date", "time", "type", "amount", "amount_minor", "currency", "account", "counter_account", "category", "subcategory", "merchant", "description", "tags", "note", "source"]);
    expect(rows).toHaveLength(6);
    const petrol = rows.find((row) => row[11] === "Petrol")!;
    expect(petrol.slice(0, 11)).toEqual(["2026-03-18", "", "expense", "450.00", "45000", "INR", "bank", "", "Transport", "Fuel", "Indian Oil"]);
    const transfer = rows.find((row) => row[2] === "transfer")!;
    expect(transfer.slice(0, 9)).toEqual(["2026-03-10", "", "transfer", "10.00", "1000", "INR", "bank", "cash", ""]);
    expect(rows.map((row) => row[0])).toEqual([...rows.map((row) => row[0])].sort().reverse());
  });

  it("writes JSON with readable names and exact minor units", async () => {
    const db = getDb();
    const json = transactionsToJson(await db.transactions.toArray(), await db.accounts.toArray());
    expect(json.count).toBe(5);
    expect(json.transactions.find((row) => row.description === "ATM")).toMatchObject({ type: "transfer", amount: 10, amount_minor: 1000, account: "bank", counter_account: "cash", category: null });
  });

  it("escapes report tables", () => {
    expect(tableToCsv(["Category", "Amount"], [["Food, drink", 1250.5], [null, null]])).toBe('Category,Amount\r\n"Food, drink",1250.5\r\n,\r\n');
  });
});
