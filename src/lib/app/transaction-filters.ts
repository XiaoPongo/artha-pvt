/**
 * Filtering, sorting and grouping for the Transactions screen. Pure functions
 * over ledger rows, so they are tested without a database and every total on
 * that screen comes from the same classification as everywhere else.
 */
import type { Account, Transaction, TxType } from "@/types/finance";
import { categoryById, subcategoryById } from "@/config/categories";

export interface TransactionFilters {
  /** Free text: every word must appear in the entry or its account. */
  query: string;
  /** Empty means every type. */
  types: TxType[];
  /** Matches either side of a transfer or repayment. */
  accountId: string | null;
  categoryId: string | null;
  merchant: string | null;
}

export const NO_FILTERS: TransactionFilters = { query: "", types: [], accountId: null, categoryId: null, merchant: null };

export function isFiltered(filters: TransactionFilters): boolean {
  return filters.query.trim() !== "" || filters.types.length > 0 || filters.accountId !== null || filters.categoryId !== null || filters.merchant !== null;
}

const OUT = new Set<TxType>(["expense", "loan_repayment", "goal_contribution"]);
const IN = new Set<TxType>(["income", "refund", "reimbursement", "loan_disbursement", "goal_withdrawal"]);

/** Which way the money moved for the entry's main account. */
export function directionOf(tx: Pick<Transaction, "type" | "direction">): "in" | "out" | "neutral" {
  if (tx.type === "adjustment") return tx.direction === "in" ? "in" : tx.direction === "out" ? "out" : "neutral";
  return OUT.has(tx.type) ? "out" : IN.has(tx.type) ? "in" : "neutral";
}

/** Newest first; entries on the same day keep the order they were recorded in. */
export function newestFirst(txs: Transaction[]): Transaction[] {
  return [...txs].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    if ((a.time ?? "") !== (b.time ?? "")) return (a.time ?? "") < (b.time ?? "") ? 1 : -1;
    return b.createdAt - a.createdAt;
  });
}

/**
 * Applies the filters. A split is shown when the entry it came from or any of
 * its parts matches, so filtering by a category still finds a split bill.
 */
export function filterTransactions(txs: Transaction[], filters: TransactionFilters, accounts: Pick<Account, "id" | "name">[]): Transaction[] {
  const names = new Map(accounts.map((account) => [account.id, account.name.toLowerCase()]));
  const terms = filters.query.toLowerCase().split(/\s+/).filter(Boolean);
  const childCategories = new Map<string, Set<string>>();
  for (const tx of txs) {
    if (!tx.parentId || !tx.categoryId) continue;
    const set = childCategories.get(tx.parentId);
    if (set) set.add(tx.categoryId);
    else childCategories.set(tx.parentId, new Set([tx.categoryId]));
  }

  const matches = (tx: Transaction): boolean => {
    if (filters.types.length && !filters.types.includes(tx.type)) return false;
    if (filters.accountId && tx.accountId !== filters.accountId && tx.counterAccountId !== filters.accountId) return false;
    if (filters.categoryId && tx.categoryId !== filters.categoryId && !childCategories.get(tx.id)?.has(filters.categoryId)) return false;
    if (filters.merchant && (tx.merchant ?? "").toLowerCase() !== filters.merchant) return false;
    if (!terms.length) return true;
    const haystack = [
      tx.description,
      tx.merchant,
      tx.note,
      names.get(tx.accountId),
      names.get(tx.counterAccountId ?? ""),
      tx.categoryId ? categoryById(tx.categoryId)?.label : null,
      tx.subcategoryId ? subcategoryById(tx.subcategoryId)?.sub.label : null,
      ...tx.tags,
      tx.date,
      (tx.amountMinor / 100).toString(),
      String(Math.round(tx.amountMinor / 100)),
      // Searching the exact stored value ("450.50" or "45050") also matches.
      String(tx.amountMinor)
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return terms.every((term) => haystack.includes(term));
  };

  return txs.filter((tx) => {
    if (matches(tx)) return true;
    // A split parent passes when one of its parts does.
    return !tx.parentId && txs.some((child) => child.parentId === tx.id && matches(child));
  });
}

export interface DayGroup {
  date: string;
  items: Transaction[];
  inMinor: number;
  outMinor: number;
}

/**
 * Groups entries by day, newest day first. Transfers count on neither side,
 * and the parts of a split are left out because the entry they belong to
 * already carries their total.
 */
export function groupByDay(txs: Transaction[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const tx of newestFirst(txs)) {
    if (tx.parentId) continue;
    let group = groups.at(-1);
    if (!group || group.date !== tx.date) {
      group = { date: tx.date, items: [], inMinor: 0, outMinor: 0 };
      groups.push(group);
    }
    group.items.push(tx);
    const way = directionOf(tx);
    if (way === "in") group.inMinor += tx.amountMinor;
    if (way === "out") group.outMinor += tx.amountMinor;
  }
  return groups;
}

export interface FlowTotals {
  /** Entries counted, with a split counted once. */
  count: number;
  inMinor: number;
  outMinor: number;
}

/** Money in and money out across a set of entries. Transfers and split parts are excluded. */
export function flowTotals(txs: Transaction[]): FlowTotals {
  const totals: FlowTotals = { count: 0, inMinor: 0, outMinor: 0 };
  for (const tx of txs) {
    if (tx.parentId) continue;
    totals.count += 1;
    const way = directionOf(tx);
    if (way === "in") totals.inMinor += tx.amountMinor;
    if (way === "out") totals.outMinor += tx.amountMinor;
  }
  return totals;
}

/** Distinct merchants with how often they appear, most frequent first. */
export function merchantOptions(txs: Transaction[], limit = 24): Array<{ merchant: string; count: number }> {
  const counts = new Map<string, number>();
  for (const tx of txs) {
    const merchant = tx.merchant?.trim();
    if (merchant) counts.set(merchant, (counts.get(merchant) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([merchant, count]) => ({ merchant, count }));
}
