/**
 * Ledger engine.
 *
 * ARTHA is a ledger: every transaction produces zero or more balance postings
 * and every account balance is derived from its opening balance plus those
 * postings. Nothing is stored twice, so reports and balances can never drift
 * apart. The engine is pure (arrays in, numbers out) and has no dependency on
 * the database, the UI or any AI model.
 */
import type { Account, AccountKind, AccountType, Transaction } from "@/types/finance";
import { addDays } from "@/lib/utils/date";
import { add, sum } from "./money";

export interface Posting {
  accountId: string;
  /** Signed change to the account balance in minor units. */
  deltaMinor: number;
}

export function accountKind(type: AccountType): AccountKind {
  return type === "credit_card" || type === "loan" || type === "liability" ? "liability" : "asset";
}

/**
 * Balance postings for one transaction.
 *
 * expense               account − (a card purchase adds to what is owed on the card)
 * income / refund /
 * reimbursement         account + (a refund on a card reduces what is owed)
 * transfer              source −, destination + (paying a card or loan reduces what is owed)
 * loan_disbursement     bank +, loan liability + (you owe more)
 * loan_repayment        bank −, loan liability −
 * goal_contribution     account −, linked goal account + (or a virtual vault)
 * goal_withdrawal       account +, linked goal account − (the vault releases money)
 * adjustment            account ±
 *
 * Split children carry no postings of their own: the parent row moves the
 * money and the children only allocate it across categories.
 */
export function postingsFor(tx: Transaction, accounts: Map<string, Account>, splitParts: Transaction[] = []): Posting[] {
  if (tx.parentId) return [];
  const amount = tx.amountMinor;
  const kindOf = (accountId: string): AccountKind => accounts.get(accountId)?.type ? accountKind(accounts.get(accountId)!.type) : "asset";
  // Money leaving a liability account (a card purchase) increases what is
  // owed; money arriving (a refund) reduces it.
  const moneyOut = (accountId: string): number => (kindOf(accountId) === "liability" ? amount : -amount);
  const moneyIn = (accountId: string): number => -moneyOut(accountId);
  switch (tx.type) {
    case "expense":
      return [{ accountId: tx.accountId, deltaMinor: moneyOut(tx.accountId) }];
    case "income":
    case "refund":
    case "reimbursement":
      return [{ accountId: tx.accountId, deltaMinor: moneyIn(tx.accountId) }];
    case "transfer": {
      if (!tx.counterAccountId) return [{ accountId: tx.accountId, deltaMinor: -amount }];
      return [
        { accountId: tx.accountId, deltaMinor: -amount },
        { accountId: tx.counterAccountId, deltaMinor: kindOf(tx.counterAccountId) === "liability" ? -amount : amount }
      ];
    }
    case "loan_disbursement":
      return [
        { accountId: tx.accountId, deltaMinor: amount },
        ...(tx.counterAccountId ? [{ accountId: tx.counterAccountId, deltaMinor: amount }] : [])
      ];
    case "loan_repayment": {
      // A repayment split into principal and interest only reduces the loan
      // by the parts that carry no expense category (the rest is a cost).
      const costMinor = sum(splitParts.filter((part) => part.categoryId).map((part) => part.amountMinor));
      const principal = amount - costMinor; // both safe: the difference cannot exceed the larger magnitude
      return [
        { accountId: tx.accountId, deltaMinor: -amount },
        ...(tx.counterAccountId && principal > 0 ? [{ accountId: tx.counterAccountId, deltaMinor: -principal }] : [])
      ];
    }
    case "goal_contribution":
      return [
        { accountId: tx.accountId, deltaMinor: -amount },
        ...(tx.counterAccountId ? [{ accountId: tx.counterAccountId, deltaMinor: amount }] : [])
      ];
    case "goal_withdrawal":
      return [
        { accountId: tx.accountId, deltaMinor: amount },
        ...(tx.counterAccountId ? [{ accountId: tx.counterAccountId, deltaMinor: -amount }] : [])
      ];
    case "adjustment":
      return [{ accountId: tx.accountId, deltaMinor: tx.direction === "in" ? amount : -amount }];
    default:
      return [];
  }
}

export interface BalanceOptions {
  /** Only count transactions dated on or before this date (`YYYY-MM-DD`). */
  through?: string;
  /** Only count transactions dated on or after this date. */
  from?: string;
}

export function filterByPeriod(txs: Transaction[], opts: BalanceOptions = {}): Transaction[] {
  return txs.filter((tx) => (!opts.through || tx.date <= opts.through) && (!opts.from || tx.date >= opts.from));
}

/** Current (or historical) ledger balance for every account that has activity. */
export function splitPartsByParent(txs: Transaction[]): Map<string, Transaction[]> {
  const map = new Map<string, Transaction[]>();
  for (const tx of txs) {
    if (!tx.parentId) continue;
    const list = map.get(tx.parentId);
    if (list) list.push(tx);
    else map.set(tx.parentId, [tx]);
  }
  return map;
}

export function computeBalances(txs: Transaction[], accounts: Account[] | Map<string, Account>, opts: BalanceOptions = {}): Map<string, number> {
  const map = Array.isArray(accounts) ? new Map(accounts.map((a) => [a.id, a])) : accounts;
  const balances = new Map<string, number>();
  for (const account of map.values()) balances.set(account.id, account.openingMinor);
  const parts = splitPartsByParent(txs);
  for (const tx of filterByPeriod(txs, opts)) {
    for (const posting of postingsFor(tx, map, parts.get(tx.id) ?? [])) {
      // Checked arithmetic: an overflow (balance beyond 2^53 paise) throws
      // instead of silently losing paise.
      balances.set(posting.accountId, add(balances.get(posting.accountId) ?? 0, posting.deltaMinor));
    }
  }
  return balances;
}

/** Ledger balance of one account, or its latest manual valuation for `manual` accounts. */
export function accountBalance(
  account: Account,
  txs: Transaction[],
  valuations: Array<{ date: string; valueMinor: number }> = [],
  opts: BalanceOptions = {}
): number {
  if (account.valuationMode === "manual") {
    const eligible = valuations.filter((v) => !opts.through || v.date <= opts.through).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    return eligible.length ? eligible[eligible.length - 1]!.valueMinor : account.openingMinor;
  }
  return computeBalances(txs, [account], opts).get(account.id) ?? account.openingMinor;
}

export interface NetWorthBreakdown {
  assetsMinor: number;
  liabilitiesMinor: number;
  netWorthMinor: number;
  /** Liquid = cash, bank and wallet at ledger balance, which already excludes money reserved in virtual goals. */
  liquidMinor: number;
  /** Money reserved in virtual goals (not in a dedicated account). */
  goalVaultMinor: number;
}

export function netWorth(balances: Map<string, number>, accounts: Account[], goalVaultMinor = 0): NetWorthBreakdown {
  let assetsMinor = goalVaultMinor;
  let liabilitiesMinor = 0;
  let liquidMinor = 0;
  for (const account of accounts) {
    if (account.archived || !account.includeInNetWorth) continue;
    const balance = balances.get(account.id) ?? account.openingMinor;
    if (accountKind(account.type) === "liability") {
      liabilitiesMinor = add(liabilitiesMinor, Math.max(0, balance));
      if (balance < 0) assetsMinor = add(assetsMinor, -balance);
      continue;
    }
    assetsMinor = add(assetsMinor, balance);
    if (account.type === "cash" || account.type === "savings" || account.type === "current" || account.type === "wallet") liquidMinor = add(liquidMinor, balance);
  }
  // Ledger balances already exclude money reserved in virtual goals, so the
  // liquid total needs no further adjustment.
  return { assetsMinor, liabilitiesMinor, netWorthMinor: add(assetsMinor, -liabilitiesMinor), liquidMinor, goalVaultMinor };
}

/** Transactions that move money (split children and their parents are not double counted). */
export function ledgerRows(txs: Transaction[]): Transaction[] {
  return txs.filter((tx) => !tx.parentId);
}

/* ------------------------------------------------------------------ */
/* Duplicate detection                                                 */
/* ------------------------------------------------------------------ */

export interface DuplicateMatch {
  transaction: Transaction;
  reason: "exact" | "likely";
}

function normalise(text: string | null): string {
  return (text ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/**
 * `exact` matches share the dedupe key (same submission twice). `likely`
 * matches share type, account and amount within a few days and have the same
 * merchant or description, which usually means the entry was typed twice.
 */
export function detectDuplicates(
  candidate: Pick<Transaction, "type" | "accountId" | "amountMinor" | "date" | "description" | "merchant"> & { dedupeKey?: string | null },
  existing: Transaction[],
  windowDays = 3
): DuplicateMatch[] {
  const matches: DuplicateMatch[] = [];
  for (const tx of existing) {
    if (candidate.dedupeKey && tx.dedupeKey === candidate.dedupeKey) {
      matches.push({ transaction: tx, reason: "exact" });
      continue;
    }
    if (tx.type !== candidate.type || tx.accountId !== candidate.accountId || tx.amountMinor !== candidate.amountMinor) continue;
    const dayDiff = Math.abs(dateOrdinal(tx.date) - dateOrdinal(candidate.date));
    if (dayDiff > windowDays) continue;
    const sameLabel = normalise(tx.merchant) === normalise(candidate.merchant) && normalise(tx.merchant) !== "";
    const sameDescription = normalise(tx.description) === normalise(candidate.description) && normalise(tx.description) !== "";
    if (sameLabel || sameDescription) matches.push({ transaction: tx, reason: "likely" });
  }
  return matches;
}

export function dateOrdinal(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) / 86_400_000;
}

export function makeDedupeKey(tx: Pick<Transaction, "type" | "accountId" | "amountMinor" | "date" | "description">): string {
  return [tx.type, tx.accountId, tx.amountMinor, tx.date, normalise(tx.description)].join("|");
}

/* ------------------------------------------------------------------ */
/* Integrity                                                           */
/* ------------------------------------------------------------------ */

export type IntegrityIssue =
  | { code: "unknown_account"; txId: string; message: string }
  | { code: "non_positive_amount"; txId: string; message: string }
  | { code: "split_sum_mismatch"; txId: string; message: string }
  | { code: "orphan_child"; txId: string; message: string }
  | { code: "self_transfer"; txId: string; message: string };

/** Consistency checks that run after imports and restores, and from Settings. */
export function checkIntegrity(txs: Transaction[], accounts: Map<string, Account>): IntegrityIssue[] {
  const issues: IntegrityIssue[] = [];
  const byId = new Map(txs.map((tx) => [tx.id, tx]));
  const childTotals = new Map<string, number>();
  for (const tx of txs) {
    if (!accounts.has(tx.accountId) || (tx.counterAccountId && !accounts.has(tx.counterAccountId))) {
      issues.push({ code: "unknown_account", txId: tx.id, message: "Transaction references an account that does not exist" });
    }
    if (!Number.isSafeInteger(tx.amountMinor) || tx.amountMinor <= 0) {
      issues.push({ code: "non_positive_amount", txId: tx.id, message: "Amount must be a positive safe integer in minor units" });
    }
    if (tx.type === "transfer" && tx.counterAccountId === tx.accountId) {
      issues.push({ code: "self_transfer", txId: tx.id, message: "Transfer source and destination are the same account" });
    }
    if (tx.parentId) {
      if (!byId.has(tx.parentId)) issues.push({ code: "orphan_child", txId: tx.id, message: "Split part references a missing parent" });
      childTotals.set(tx.parentId, add(childTotals.get(tx.parentId) ?? 0, tx.amountMinor));
    }
  }
  for (const [parentId, total] of childTotals) {
    const parent = byId.get(parentId);
    if (parent && parent.amountMinor !== total) {
      issues.push({ code: "split_sum_mismatch", txId: parentId, message: `Split parts add up to ${total} but the parent is ${parent.amountMinor}` });
    }
  }
  return issues;
}

/** Daily running balance for one account between two dates (inclusive). */
export function balanceSeries(account: Account, txs: Transaction[], start: string, end: string): Array<{ date: string; balanceMinor: number }> {
  const opening = computeBalances(txs, [account], { through: addDays(start, -1) }).get(account.id) ?? account.openingMinor;
  const map = new Map([[account.id, account]]);
  const byDate = new Map<string, number>();
  const parts = splitPartsByParent(txs);
  for (const tx of txs) {
    if (tx.date < start || tx.date > end) continue;
    for (const posting of postingsFor(tx, map, parts.get(tx.id) ?? []))
      if (posting.accountId === account.id) byDate.set(tx.date, add(byDate.get(tx.date) ?? 0, posting.deltaMinor));
  }
  const out: Array<{ date: string; balanceMinor: number }> = [];
  let balance = opening;
  for (let key = start; key <= end; key = addDays(key, 1)) {
    balance = add(balance, byDate.get(key) ?? 0);
    out.push({ date: key, balanceMinor: balance });
  }
  return out;
}

/** Sum of virtual (no linked account) goal money, i.e. money reserved inside other accounts. */
export function goalVaultTotal(txs: Transaction[], goalIdsWithAccount: Set<string>): number {
  return sum(
    txs
      .filter((tx) => !tx.parentId && !tx.counterAccountId && (!tx.goalId || !goalIdsWithAccount.has(tx.goalId)))
      .map((tx) => (tx.type === "goal_contribution" ? tx.amountMinor : tx.type === "goal_withdrawal" ? -tx.amountMinor : 0))
  );
}
