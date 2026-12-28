/**
 * Live data hooks. Each hook re-reads IndexedDB through Dexie's live query,
 * so every screen updates itself after a write without manual refreshes.
 * `useLedger` reads all financial tables in one query so derived figures on
 * a screen always come from the same snapshot.
 */
import { useLiveQuery } from "dexie-react-hooks";
import type { Account, Bill, BillPayment, Budget, Goal, RecurringSeries, Transaction, ValuationEntry } from "@/types/finance";
import type { SettingsPatch } from "@/lib/validation/schemas";
import { getDb, getMeta } from "./schema";
import { getSettings, updateSettings } from "./settings";

export interface LedgerSnapshot {
  accounts: Account[];
  valuations: ValuationEntry[];
  transactions: Transaction[];
  recurring: RecurringSeries[];
  budgets: Budget[];
  goals: Goal[];
  bills: Bill[];
  payments: BillPayment[];
}

const emptySnapshot: LedgerSnapshot = { accounts: [], valuations: [], transactions: [], recurring: [], budgets: [], goals: [], bills: [], payments: [] };

export function useLedger(): { ready: boolean; data: LedgerSnapshot } {
  const data = useLiveQuery(async () => {
    const db = getDb();
    const [accounts, valuations, transactions, recurring, budgets, goals, bills, payments] = await Promise.all([
      db.accounts.toArray(),
      db.valuations.toArray(),
      db.transactions.toArray(),
      db.recurringSeries.toArray(),
      db.budgets.toArray(),
      db.goals.toArray(),
      db.bills.toArray(),
      db.billPayments.toArray()
    ]);
    return { accounts, valuations, transactions, recurring, budgets, goals, bills, payments } satisfies LedgerSnapshot;
  }, []);
  return { ready: data !== undefined, data: data ?? emptySnapshot };
}

export function useSettingsValue() {
  const settings = useLiveQuery(() => getSettings(), []);
  return { settings, update: (patch: SettingsPatch) => updateSettings(patch) };
}

/** Live value from the key-value table (preferences that are neither settings nor financial data). */
export function useMetaValue<T>(key: string, fallback: T): T {
  const value = useLiveQuery(() => getMeta<T>(key, fallback), [key, fallback]);
  return value ?? fallback;
}

export function useAccountMap(accounts: Account[]): Map<string, Account> {
  return new Map(accounts.map((account) => [account.id, account]));
}

/** The account new entries land in when none is named: the main bank account, then cash. */
export function defaultAccount(accounts: Account[]): Account | null {
  const active = accounts.filter((account) => !account.archived);
  const order: Account["type"][] = ["savings", "current", "wallet", "cash"];
  for (const type of order) {
    const found = active.find((account) => account.type === type);
    if (found) return found;
  }
  return active[0] ?? null;
}
