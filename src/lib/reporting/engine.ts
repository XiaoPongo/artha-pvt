/**
 * Reporting engine.
 *
 * Pure functions that turn ledger rows into the numbers the app shows:
 * period totals, category and merchant breakdowns, trends, comparisons,
 * net-worth history, recurring-spend detection, lifestyle inflation and
 * cash flow. Every figure is derived from transactions that exist in the
 * local database; nothing here estimates, samples or calls a network.
 *
 * Splits: a split parent moves the money and its parts carry the categories,
 * so reports use "leaf" rows (the parts of a split, or the row itself).
 */
import type { Account, Goal, Transaction, TxType, ValuationEntry } from "@/types/finance";
import { categoryById, subcategoryById } from "@/config/categories";
import { addDays, addMonths, calendarYearRange, diffDays, financialYearRange, monthKeyOf, monthRange } from "@/lib/utils/date";
import { accountBalance, computeBalances, goalVaultTotal, netWorth, splitPartsByParent, type NetWorthBreakdown } from "@/lib/finance/ledger";
import { add, mulRatioChecked, percent, sub, sum } from "@/lib/finance/money";

/* ------------------------------------------------------------------ */
/* Periods                                                             */
/* ------------------------------------------------------------------ */

export type PeriodKind = "month" | "previous_month" | "last_3_months" | "last_6_months" | "fy" | "calendar_year" | "custom" | "all";

export interface Period {
  kind: PeriodKind;
  label: string;
  start: string;
  end: string;
  /** Month keys (`YYYY-MM`) covered by the period, in order. */
  monthKeys: string[];
  /** Same length as this period, immediately before it. */
  previous: { start: string; end: string; label: string };
}

export interface PeriodOptions {
  fyStartMonth?: number;
  from?: string;
  to?: string;
  /** First date to include for the `all` period (defaults to 24 months back). */
  allFrom?: string;
}

function monthSpan(firstMonth: string, lastMonth: string): { start: string; end: string; monthKeys: string[] } {
  const monthKeys: string[] = [];
  for (let key = firstMonth; key <= lastMonth; key = addMonths(key, 1)) monthKeys.push(key);
  return { start: monthRange(firstMonth).start, end: monthRange(lastMonth).end, monthKeys };
}

function shiftedMonths(monthKeys: string[]): { start: string; end: string } {
  const count = monthKeys.length;
  const last = addMonths(monthKeys[0]!, -1);
  const first = addMonths(last, -(count - 1));
  return { start: monthRange(first).start, end: monthRange(last).end };
}

export function resolvePeriod(kind: PeriodKind, anchor: string, opts: PeriodOptions = {}): Period {
  const thisMonth = monthKeyOf(anchor);
  switch (kind) {
    case "month": {
      const span = monthSpan(thisMonth, thisMonth);
      return { kind, label: monthLabelFor(thisMonth), ...span, previous: { ...shiftedMonths(span.monthKeys), label: monthLabelFor(addMonths(thisMonth, -1)) } };
    }
    case "previous_month": {
      const target = addMonths(thisMonth, -1);
      const span = monthSpan(target, target);
      return { kind, label: monthLabelFor(target), ...span, previous: { ...shiftedMonths(span.monthKeys), label: monthLabelFor(addMonths(target, -1)) } };
    }
    case "last_3_months":
    case "last_6_months": {
      const count = kind === "last_3_months" ? 3 : 6;
      const span = monthSpan(addMonths(thisMonth, -(count - 1)), thisMonth);
      const before = shiftedMonths(span.monthKeys);
      return {
        kind,
        label: `Last ${count} months`,
        ...span,
        previous: { ...before, label: `${monthLabelFor(addMonths(thisMonth, -count - (count - 1)))} – ${monthLabelFor(addMonths(thisMonth, -count))}` }
      };
    }
    case "fy": {
      const fy = financialYearRange(anchor, opts.fyStartMonth ?? 4);
      const span = monthSpan(monthKeyOf(fy.start), monthKeyOf(fy.end));
      const before = shiftedMonths(span.monthKeys);
      return { kind, label: fy.label, ...span, previous: { ...before, label: `FY ${Number(fy.fyLabel.split("–")[0]) - 1}–${String(Number(fy.fyLabel.split("–")[1]) - 1).slice(2)}` } };
    }
    case "calendar_year": {
      const cy = calendarYearRange(anchor);
      const span = monthSpan(monthKeyOf(cy.start), monthKeyOf(cy.end));
      const before = shiftedMonths(span.monthKeys);
      return { kind, label: `Calendar year ${cy.label}`, ...span, previous: { ...before, label: `Calendar year ${Number(cy.label) - 1}` } };
    }
    case "custom": {
      const start = opts.from ?? anchor;
      const end = opts.to && opts.to >= start ? opts.to : anchor;
      const span = monthSpan(monthKeyOf(start), monthKeyOf(end));
      const days = diffDays(start, end) + 1;
      const prevEnd = addDays(start, -1);
      const prevStart = addDays(prevEnd, -(days - 1));
      return { kind, label: `${start} to ${end}`, ...span, start, end, previous: { start: prevStart, end: prevEnd, label: `${prevStart} to ${prevEnd}` } };
    }
    case "all":
    default: {
      const start = opts.allFrom ?? addMonths(monthKeyOf(anchor), -24).replace(/^(\d{4})-(\d{2})$/, "$1-$2-01");
      const span = monthSpan(monthKeyOf(start), thisMonth);
      return { kind, label: "All time", ...span, start, previous: { start, end: anchor, label: "All time" } };
    }
  }
}

function monthLabelFor(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[m! - 1]!} ${y}`;
}

export function monthLabelOf(monthKey: string): string {
  return monthLabelFor(monthKey);
}

/* ------------------------------------------------------------------ */
/* Classification                                                      */
/* ------------------------------------------------------------------ */

export type FlowClass = "income" | "expense" | "refund" | "transfer" | "financing" | "goal" | "adjustment";

export function flowClassOf(type: TxType): FlowClass {
  switch (type) {
    case "expense":
      return "expense";
    case "income":
      return "income";
    case "refund":
    case "reimbursement":
      return "refund";
    case "transfer":
      return "transfer";
    case "loan_disbursement":
    case "loan_repayment":
      return "financing";
    case "goal_contribution":
    case "goal_withdrawal":
      return "goal";
    case "adjustment":
      return "adjustment";
    default:
      return "adjustment";
  }
}

export interface LeafRow {
  tx: Transaction;
  flow: FlowClass;
  amountMinor: number;
  categoryId: string | null;
  subcategoryId: string | null;
  /** Set for the parts of a split. */
  splitParentId: string | null;
}

/**
 * Rows that carry meaning for reports. A split is represented by its parts;
 * a part of a loan repayment that has an expense category is the interest or
 * fees inside the EMI and is reported as spending, not as repayment.
 */
export function leafRows(txs: Transaction[]): LeafRow[] {
  const parts = splitPartsByParent(txs);
  const out: LeafRow[] = [];
  for (const tx of txs) {
    const children = parts.get(tx.id);
    if (children?.length) {
      for (const child of children) {
        const isCost = tx.type === "loan_repayment" && !!child.categoryId && categoryById(child.categoryId)?.kind === "expense";
        // Parts inherit the parent's merchant so a split bill still ranks under its store.
        const merchant = child.merchant ?? tx.merchant;
        const part = merchant === child.merchant ? child : { ...child, merchant };
        out.push({ tx: part, flow: isCost ? "expense" : flowClassOf(tx.type), amountMinor: child.amountMinor, categoryId: child.categoryId, subcategoryId: child.subcategoryId, splitParentId: tx.id });
      }
      continue;
    }
    if (tx.parentId) continue; // orphan part without its parent
    out.push({ tx, flow: flowClassOf(tx.type), amountMinor: tx.amountMinor, categoryId: tx.categoryId, subcategoryId: tx.subcategoryId, splitParentId: null });
  }
  return out;
}

const inRange = (date: string, start: string, end: string) => date >= start && date <= end;

export function rowsInPeriod(leaves: LeafRow[], start: string, end: string): LeafRow[] {
  return leaves.filter((row) => inRange(row.tx.date, start, end));
}

/* ------------------------------------------------------------------ */
/* Totals                                                              */
/* ------------------------------------------------------------------ */

export interface Totals {
  incomeMinor: number;
  /** Spending before refunds. */
  grossExpenseMinor: number;
  refundsMinor: number;
  /** Gross spending minus refunds and reimbursements. */
  expenseMinor: number;
  savingsMinor: number;
  /** 0–1, or null when there is no income in the period. */
  savingsRate: number | null;
  transferMinor: number;
  financingMinor: number;
  goalMinor: number;
  /** Largest single expense in the period. */
  largestExpense: LeafRow | null;
  expenseCount: number;
}

export function totals(leaves: LeafRow[]): Totals {
  let incomeMinor = 0;
  let grossExpenseMinor = 0;
  let refundsMinor = 0;
  let transferMinor = 0;
  let financingMinor = 0;
  let goalMinor = 0;
  let largest: LeafRow | null = null;
  let expenseCount = 0;
  for (const row of leaves) {
    switch (row.flow) {
      case "income":
        incomeMinor = add(incomeMinor, row.amountMinor);
        break;
      case "expense":
        grossExpenseMinor = add(grossExpenseMinor, row.amountMinor);
        expenseCount += 1;
        if (!largest || row.amountMinor > largest.amountMinor) largest = row;
        break;
      case "refund":
        refundsMinor = add(refundsMinor, row.amountMinor);
        break;
      case "transfer":
        transferMinor = add(transferMinor, row.amountMinor);
        break;
      case "financing":
        financingMinor = add(financingMinor, row.amountMinor);
        break;
      case "goal":
        goalMinor = add(goalMinor, row.amountMinor);
        break;
      default:
        break;
    }
  }
  const expenseMinor = add(grossExpenseMinor, -refundsMinor);
  const savingsMinor = add(incomeMinor, -expenseMinor);
  return {
    incomeMinor,
    grossExpenseMinor,
    refundsMinor,
    expenseMinor,
    savingsMinor,
    savingsRate: incomeMinor > 0 ? Math.max(-1, Math.min(1, savingsMinor / incomeMinor)) : null,
    transferMinor,
    financingMinor,
    goalMinor,
    largestExpense: largest,
    expenseCount
  };
}

/* ------------------------------------------------------------------ */
/* Breakdowns                                                          */
/* ------------------------------------------------------------------ */

export interface SubBucket {
  subcategoryId: string | null;
  label: string;
  amountMinor: number;
  share: number;
}

export interface CategoryBucket {
  categoryId: string;
  label: string;
  amountMinor: number;
  share: number;
  count: number;
  previousMinor: number;
  change: number | null;
  subcategories: SubBucket[];
}

export interface MerchantBucket {
  merchant: string;
  amountMinor: number;
  count: number;
  share: number;
  categoryId: string | null;
  categoryLabel: string | null;
  lastDate: string;
}

function groupSum(rows: LeafRow[], keyOf: (row: LeafRow) => string | null): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of rows) {
    const key = keyOf(row);
    if (key === null) continue;
    map.set(key, add(map.get(key) ?? 0, row.amountMinor));
  }
  return map;
}

/** Spending by category and subcategory. Refunds reduce the category they belong to. */
export function categoryBreakdown(leaves: LeafRow[], previousLeaves: LeafRow[] = []): CategoryBucket[] {
  const expenseRows = leaves.filter((row) => row.flow === "expense" || row.flow === "refund");
  const prev = groupSum(previousLeaves.filter((row) => row.flow === "expense" || row.flow === "refund"), (row) => row.categoryId);
  const parentMap = new Map<string, { amount: number; count: number; subs: Map<string, number> }>();
  for (const row of expenseRows) {
    if (!row.categoryId) continue;
    const sign = row.flow === "refund" ? -1 : 1;
    const entry = parentMap.get(row.categoryId) ?? { amount: 0, count: 0, subs: new Map<string, number>() };
    entry.amount = add(entry.amount, sign * row.amountMinor);
    if (row.flow === "expense") entry.count += 1;
    if (row.subcategoryId) entry.subs.set(row.subcategoryId, add(entry.subs.get(row.subcategoryId) ?? 0, sign * row.amountMinor));
    parentMap.set(row.categoryId, entry);
  }
  const grand = sum([...parentMap.values()].map((e) => Math.max(0, e.amount)));
  const buckets: CategoryBucket[] = [];
  for (const [categoryId, entry] of parentMap) {
    const before = prev.get(categoryId) ?? 0;
    const subcategories: SubBucket[] = [...entry.subs.entries()]
      .map(([subcategoryId, amount]) => ({ subcategoryId, label: subcategoryById(subcategoryId)?.sub.label ?? subcategoryId, amountMinor: amount, share: entry.amount > 0 ? percent(amount, entry.amount) / 100 : 0 }))
      .sort((a, b) => b.amountMinor - a.amountMinor);
    buckets.push({
      categoryId,
      label: categoryById(categoryId)?.label ?? categoryId,
      amountMinor: entry.amount,
      share: grand > 0 ? Math.max(0, entry.amount) / grand : 0,
      count: entry.count,
      previousMinor: before,
      change: before > 0 ? sub(entry.amount, before) / before : null,
      subcategories
    });
  }
  return buckets.sort((a, b) => b.amountMinor - a.amountMinor);
}

/**
 * Top merchants by spending. Rows without a merchant are grouped under
 * "Other", which is listed after the named merchants whatever its total.
 */
export function merchantBreakdown(leaves: LeafRow[], limit = 20): MerchantBucket[] {
  const map = new Map<string, { amount: number; count: number; categoryId: string | null; lastDate: string }>();
  for (const row of leaves) {
    if (row.flow !== "expense") continue;
    const key = row.tx.merchant?.trim() || "Other";
    const entry = map.get(key) ?? { amount: 0, count: 0, categoryId: row.categoryId, lastDate: row.tx.date };
    entry.amount = add(entry.amount, row.amountMinor);
    entry.count += 1;
    if (row.tx.date > entry.lastDate) entry.lastDate = row.tx.date;
    map.set(key, entry);
  }
  const grand = sum([...map.values()].map((e) => e.amount));
  const toBucket = ([merchant, e]: [string, { amount: number; count: number; categoryId: string | null; lastDate: string }]): MerchantBucket => ({
      merchant,
      amountMinor: e.amount,
      count: e.count,
      share: grand > 0 ? e.amount / grand : 0,
      categoryId: e.categoryId,
      categoryLabel: e.categoryId ? (categoryById(e.categoryId)?.label ?? null) : null,
      lastDate: e.lastDate
    });
  const named = [...map.entries()].filter(([merchant]) => merchant !== "Other").sort((a, b) => b[1].amount - a[1].amount).slice(0, limit).map(toBucket);
  const other = map.get("Other");
  return other ? [...named, toBucket(["Other", other])] : named;
}

/* ------------------------------------------------------------------ */
/* Trends                                                              */
/* ------------------------------------------------------------------ */

export interface TrendBucket {
  /** Day (`YYYY-MM-DD`), week start or month key. */
  key: string;
  label: string;
  start: string;
  end: string;
  incomeMinor: number;
  expenseMinor: number;
  refundsMinor: number;
}

/** Daily for up to 45 days, weekly up to 6 months, monthly beyond. */
export function trend(leaves: LeafRow[], period: { start: string; end: string }): TrendBucket[] {
  const days = diffDays(period.start, period.end) + 1;
  const buckets: Array<{ key: string; label: string; start: string; end: string }> = [];
  if (days <= 45) {
    for (let date = period.start; date <= period.end; date = addDays(date, 1)) {
      buckets.push({ key: date, label: date.slice(8), start: date, end: date });
    }
  } else if (days <= 183) {
    let cursor = period.start;
    let index = 0;
    while (cursor <= period.end) {
      const end = addDays(cursor, 6) < period.end ? addDays(cursor, 6) : period.end;
      buckets.push({ key: `w${index}`, label: cursor.slice(5), start: cursor, end });
      cursor = addDays(end, 1);
      index += 1;
    }
  } else {
    for (let month = monthKeyOf(period.start); month <= monthKeyOf(period.end); month = addMonths(month, 1)) {
      const range = monthRange(month);
      const start = range.start < period.start ? period.start : range.start;
      const end = range.end > period.end ? period.end : range.end;
      buckets.push({ key: month, label: monthLabelOf(month), start, end });
    }
  }
  const index = new Map(buckets.map((b, i) => [b.key, i]));
  // For weekly buckets every day is mapped to its bucket up front.
  const dayIndex = new Map<string, number>();
  if (days > 45 && days <= 183) {
    buckets.forEach((b, i) => {
      for (let date = b.start; date <= b.end; date = addDays(date, 1)) dayIndex.set(date, i);
    });
  }
  const out: TrendBucket[] = buckets.map((b) => ({ ...b, incomeMinor: 0, expenseMinor: 0, refundsMinor: 0 }));
  for (const row of leaves) {
    if (row.tx.date < period.start || row.tx.date > period.end) continue;
    const i = days <= 45 ? index.get(row.tx.date) : days <= 183 ? dayIndex.get(row.tx.date) : index.get(monthKeyOf(row.tx.date));
    if (i === undefined) continue;
    if (row.flow === "income") out[i]!.incomeMinor = add(out[i]!.incomeMinor, row.amountMinor);
    else if (row.flow === "expense") out[i]!.expenseMinor = add(out[i]!.expenseMinor, row.amountMinor);
    else if (row.flow === "refund") out[i]!.refundsMinor = add(out[i]!.refundsMinor, row.amountMinor);
  }
  return out;
}

export interface MonthSummary {
  monthKey: string;
  label: string;
  incomeMinor: number;
  expenseMinor: number;
  savingsMinor: number;
  savingsRate: number | null;
}

/** Per-month totals for the months in a range, including months with no activity. */
export function monthlySeries(leaves: LeafRow[], firstMonth: string, lastMonth: string): MonthSummary[] {
  const out: MonthSummary[] = [];
  for (let month = firstMonth; month <= lastMonth; month = addMonths(month, 1)) {
    const range = monthRange(month);
    const t = totals(rowsInPeriod(leaves, range.start, range.end));
    out.push({ monthKey: month, label: monthLabelOf(month), incomeMinor: t.incomeMinor, expenseMinor: t.expenseMinor, savingsMinor: t.savingsMinor, savingsRate: t.savingsRate });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Net worth                                                           */
/* ------------------------------------------------------------------ */

export interface NetWorthPoint extends NetWorthBreakdown {
  date: string;
  label: string;
}

/** Balances of every account as of a date, using manual valuations where the account is valued manually. */
export function balancesAt(txs: Transaction[], accounts: Account[], valuations: ValuationEntry[], through: string): Map<string, number> {
  const balances = computeBalances(txs, accounts, { through });
  for (const account of accounts) {
    if (account.valuationMode !== "manual") continue;
    balances.set(account.id, accountBalance(account, txs, valuations, { through }));
  }
  return balances;
}

export function netWorthAt(txs: Transaction[], accounts: Account[], valuations: ValuationEntry[], goals: Goal[], through: string): NetWorthPoint {
  const withAccount = new Set(goals.filter((g) => g.accountId).map((g) => g.id));
  const vault = goalVaultTotal(txs.filter((tx) => tx.date <= through), withAccount);
  const nw = netWorth(balancesAt(txs, accounts, valuations, through), accounts, vault);
  return { ...nw, date: through, label: monthLabelOf(monthKeyOf(through)) };
}

/** Month-end net worth for each of the last `months` months ending at `anchor`. */
export function netWorthSeries(txs: Transaction[], accounts: Account[], valuations: ValuationEntry[], goals: Goal[], anchor: string, months = 12): NetWorthPoint[] {
  const out: NetWorthPoint[] = [];
  const thisMonth = monthKeyOf(anchor);
  for (let i = months - 1; i >= 0; i -= 1) {
    const month = addMonths(thisMonth, -i);
    const monthEnd = monthRange(month).end;
    const through = monthEnd < anchor ? monthEnd : anchor;
    out.push(netWorthAt(txs, accounts, valuations, goals, through));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Recurring spend detection                                           */
/* ------------------------------------------------------------------ */

export interface RecurringEstimate {
  key: string;
  name: string;
  cadence: "monthly" | "weekly" | "quarterly" | "yearly";
  averageMinor: number;
  /** Average per month, whatever the cadence. */
  monthlyMinor: number;
  occurrences: number;
  lastDate: string;
  categoryId: string | null;
  categoryLabel: string | null;
}

const MONTHS_PER_CADENCE: Record<RecurringEstimate["cadence"], number> = { weekly: 12 / 4.345, monthly: 1, quarterly: 1 / 3, yearly: 1 / 12 };

/**
 * Finds merchants or descriptions charged repeatedly in the last 12 months.
 * A key qualifies when it appears in at least three distinct months with
 * similar amounts (each within 15% of the median). This is an estimate from
 * history, not a list of the user's subscriptions.
 */
export function detectRecurring(leaves: LeafRow[], anchor: string): RecurringEstimate[] {
  const windowStart = addDays(anchor, -365);
  const groups = new Map<string, LeafRow[]>();
  for (const row of leaves) {
    if (row.flow !== "expense" || row.tx.date < windowStart || row.tx.date > anchor) continue;
    const key = (row.tx.merchant?.trim() || row.tx.description.trim()).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  const out: RecurringEstimate[] = [];
  for (const [key, rows] of groups) {
    const months = new Set(rows.map((r) => monthKeyOf(r.tx.date)));
    const amounts = rows.map((r) => r.amountMinor).sort((a, b) => a - b);
    const median = amounts[Math.floor(amounts.length / 2)] ?? 0;
    if (median <= 0) continue;
    const consistent = rows.filter((r) => Math.abs(r.amountMinor - median) <= median * 0.15);
    let cadence: RecurringEstimate["cadence"] | null = null;
    const weeks = new Set(consistent.map((r) => Math.floor(diffDays(windowStart, r.tx.date) / 7)));
    if (months.size >= 3 && consistent.length >= 3) cadence = "monthly";
    else if (weeks.size >= 8 && consistent.length >= 8) cadence = "weekly";
    if (!cadence) continue;
    // A monthly key that actually fires several times a month is a habit, not a bill.
    if (cadence === "monthly") {
      const perMonth = consistent.length / months.size;
      if (perMonth > 2.5) continue;
      const maxInOneMonth = Math.max(...[...months].map((m) => consistent.filter((r) => monthKeyOf(r.tx.date) === m).length));
      if (maxInOneMonth > 2) continue;
    }
    const averageMinor = Math.round(sum(consistent.map((r) => r.amountMinor)) / consistent.length);
    const last = consistent.reduce((a, b) => (b.tx.date > a.tx.date ? b : a));
    out.push({
      key,
      name: last.tx.merchant?.trim() || last.tx.description,
      cadence,
      averageMinor,
      monthlyMinor: mulRatioChecked(averageMinor, MONTHS_PER_CADENCE[cadence]),
      occurrences: consistent.length,
      lastDate: last.tx.date,
      categoryId: last.categoryId,
      categoryLabel: last.categoryId ? (categoryById(last.categoryId)?.label ?? null) : null
    });
  }
  return out.sort((a, b) => b.monthlyMinor - a.monthlyMinor);
}

/* ------------------------------------------------------------------ */
/* Lifestyle inflation                                                 */
/* ------------------------------------------------------------------ */

/** Subcategories treated as discretionary when measuring lifestyle inflation. */
export const DISCRETIONARY_SUBCATEGORIES = new Set([
  "dining_out",
  "food_delivery",
  "drinks",
  "ride_hailing",
  "clothing",
  "electronics",
  "gifts",
  "general",
  "salon",
  "cosmetics",
  "streaming",
  "movies",
  "hobbies",
  "travel",
  "flights",
  "stay",
  "vacation",
  "pet_supplies"
]);

export interface LifestyleInflation {
  recentMonthlyMinor: number;
  priorMonthlyMinor: number;
  /** Fraction change (0.25 = 25% higher); null when there is no baseline. */
  change: number | null;
  recentWindow: { start: string; end: string };
  priorWindow: { start: string; end: string };
  /** Subcategories driving the increase, largest first. */
  drivers: Array<{ subcategoryId: string | null; label: string; changeMinor: number }>;
}

function monthlyAverage(leaves: LeafRow[], start: string, end: string, months: number, bySub: Map<string, number> | null): number {
  let total = 0;
  for (const row of leaves) {
    if (row.flow !== "expense" || row.tx.date < start || row.tx.date > end) continue;
    if (!row.subcategoryId || !DISCRETIONARY_SUBCATEGORIES.has(row.subcategoryId)) continue;
    total = add(total, row.amountMinor);
    if (bySub) bySub.set(row.subcategoryId, add(bySub.get(row.subcategoryId) ?? 0, row.amountMinor));
  }
  return total / months;
}

/** Compares discretionary spending per month in the last 3 months with the 3 months before. */
export function lifestyleInflation(leaves: LeafRow[], anchor: string): LifestyleInflation {
  const thisMonth = monthKeyOf(anchor);
  const recentStart = monthRange(addMonths(thisMonth, -2)).start;
  const recentEnd = anchor;
  const priorStart = monthRange(addMonths(thisMonth, -5)).start;
  const priorEnd = addDays(recentStart, -1);
  const recentBySub = new Map<string, number>();
  const priorBySub = new Map<string, number>();
  const recentMonthlyMinor = monthlyAverage(leaves, recentStart, recentEnd, 3, recentBySub);
  const priorMonthlyMinor = monthlyAverage(leaves, priorStart, priorEnd, 3, priorBySub);
  const keys = new Set([...recentBySub.keys(), ...priorBySub.keys()]);
  const drivers = [...keys]
    .map((subcategoryId) => ({
      subcategoryId,
      label: subcategoryById(subcategoryId)?.sub.label ?? subcategoryId,
      // Per-month change kept in whole minor units: fractional paise would be a silently inaccurate figure.
      changeMinor: Math.round((recentBySub.get(subcategoryId) ?? 0) / 3 - (priorBySub.get(subcategoryId) ?? 0) / 3)
    }))
    .sort((a, b) => b.changeMinor - a.changeMinor);
  return {
    recentMonthlyMinor: Math.round(recentMonthlyMinor),
    priorMonthlyMinor: Math.round(priorMonthlyMinor),
    change: priorMonthlyMinor > 0 ? (recentMonthlyMinor - priorMonthlyMinor) / priorMonthlyMinor : null,
    recentWindow: { start: recentStart, end: recentEnd },
    priorWindow: { start: priorStart, end: priorEnd },
    drivers: drivers.filter((d) => d.changeMinor > 0).slice(0, 5)
  };
}

/* ------------------------------------------------------------------ */
/* Cash flow                                                           */
/* ------------------------------------------------------------------ */

export interface CashFlowBucket {
  key: string;
  label: string;
  start: string;
  end: string;
  inflowMinor: number;
  outflowMinor: number;
  netMinor: number;
}

/** Weekly money in and out through income, spending and refunds (transfers excluded). */
export function cashFlow(leaves: LeafRow[], period: { start: string; end: string }): CashFlowBucket[] {
  const buckets: CashFlowBucket[] = [];
  let cursor = period.start;
  let index = 0;
  while (cursor <= period.end) {
    const end = addDays(cursor, 6) < period.end ? addDays(cursor, 6) : period.end;
    buckets.push({ key: `w${index}`, label: cursor.slice(5), start: cursor, end, inflowMinor: 0, outflowMinor: 0, netMinor: 0 });
    cursor = addDays(end, 1);
    index += 1;
  }
  for (const row of leaves) {
    if (row.tx.date < period.start || row.tx.date > period.end) continue;
    const bucket = buckets.find((b) => row.tx.date >= b.start && row.tx.date <= b.end);
    if (!bucket) continue;
    if (row.flow === "income" || row.flow === "refund") bucket.inflowMinor = add(bucket.inflowMinor, row.amountMinor);
    else if (row.flow === "expense") bucket.outflowMinor = add(bucket.outflowMinor, row.amountMinor);
  }
  for (const bucket of buckets) bucket.netMinor = sub(bucket.inflowMinor, bucket.outflowMinor);
  return buckets;
}

/* ------------------------------------------------------------------ */
/* Budget performance lives in the budgeting engine; yearly summaries   */
/* ------------------------------------------------------------------ */

export interface YearlySummary {
  year: number;
  incomeMinor: number;
  expenseMinor: number;
  refundsMinor: number;
  savingsMinor: number;
  savingsRate: number | null;
  months: MonthSummary[];
}

export function yearlySummary(leaves: LeafRow[], year: number): YearlySummary {
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const t = totals(rowsInPeriod(leaves, start, end));
  return {
    year,
    incomeMinor: t.incomeMinor,
    expenseMinor: t.expenseMinor,
    refundsMinor: t.refundsMinor,
    savingsMinor: t.savingsMinor,
    savingsRate: t.savingsRate,
    months: monthlySeries(leaves, `${year}-01`, `${year}-12`)
  };
}

/** Convenience wrapper used by the screens: everything for one period in one call. */
export function periodReport(leaves: LeafRow[], period: Period) {
  const current = rowsInPeriod(leaves, period.start, period.end);
  const previous = rowsInPeriod(leaves, period.previous.start, period.previous.end);
  const t = totals(current);
  const p = totals(previous);
  return {
    period,
    totals: t,
    previousTotals: p,
    categories: categoryBreakdown(current, previous),
    merchants: merchantBreakdown(current),
    trend: trend(current, period),
    cashFlow: cashFlow(current, period)
  };
}
