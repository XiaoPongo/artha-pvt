/**
 * Everything the screens show, derived from the ledger. Screens never compute
 * with balances themselves: they call `ledgerView` (or the `useLedgerView`
 * hook) and render the result, so every figure on every screen agrees.
 */
import { useMemo } from "react";
import type { Account, Transaction } from "@/types/finance";
import { useLedger, useSettingsValue, type LedgerSnapshot } from "@/lib/db/queries";
import { useAppStore, type PeriodSelection } from "@/lib/app/store";
import { goalVaultTotal, netWorth } from "@/lib/finance/ledger";
import { billOverview, type BillOverview } from "@/lib/finance/bills";
import { goalStatus, type GoalStatus } from "@/lib/finance/goals";
import { budgetStatus, budgetSummary, type BudgetStatus, type BudgetSummary } from "@/lib/budgeting/engine";
import {
  balancesAt,
  detectRecurring,
  leafRows,
  monthlySeries,
  netWorthSeries,
  periodReport,
  resolvePeriod,
  rowsInPeriod,
  type LeafRow,
  type NetWorthPoint,
  type Period,
  type RecurringEstimate
} from "@/lib/reporting/engine";
import { addDays, addMonths, diffDays, monthKeyOf, todayKey } from "@/lib/utils/date";
import { seriesColour } from "@/config/palette";
import { categoryById } from "@/config/categories";
import { add, formatCompact, sub, sum } from "@/lib/finance/money";

export interface Series {
  key: string;
  label: string;
  colour: string;
  values: number[];
}

export interface ChartData {
  labels: string[];
  series: Series[];
}

export type ObservationTone = "positive" | "warning" | "info";

export interface Observation {
  id: string;
  title: string;
  body: string;
  tone: ObservationTone;
  href: string;
}

export interface LedgerView {
  accounts: Account[];
  /** Accounts that are not archived. */
  activeAccounts: Account[];
  leaves: LeafRow[];
  /** Report rows inside the selected period. */
  rows: LeafRow[];
  period: Period;
  report: ReturnType<typeof periodReport>;
  balances: Map<string, number>;
  netWorth: ReturnType<typeof netWorth>;
  netWorthHistory: NetWorthPoint[];
  budgets: BudgetStatus[];
  budgetSummary: BudgetSummary;
  goals: GoalStatus[];
  bills: BillOverview;
  recurring: RecurringEstimate[];
  monthly: ReturnType<typeof monthlySeries>;
  /** Every transaction by id, for looking up the parent of a split. */
  txById: Map<string, Transaction>;
}

/** Derives every figure the screens need for one period. */
export function ledgerView(data: LedgerSnapshot, selection: PeriodSelection, anchor: string, fyStartMonth = 4): LedgerView {
  const leaves = leafRows(data.transactions);
  const firstDate = data.transactions.reduce((earliest, tx) => (tx.date < earliest ? tx.date : earliest), anchor);
  const period = resolvePeriod(selection.kind, anchor, { fyStartMonth, from: selection.from || undefined, to: selection.to || undefined, allFrom: `${monthKeyOf(firstDate)}-01` });
  // Manual valuations (fixed deposits, property) replace the ledger balance for those accounts.
  const balances = balancesAt(data.transactions, data.accounts, data.valuations, anchor);
  const vault = goalVaultTotal(data.transactions, new Set(data.goals.filter((goal) => goal.accountId && !goal.archived).map((goal) => goal.id)));
  const budgets = data.budgets.filter((budget) => budget.active).map((budget) => budgetStatus(budget, data.transactions, anchor));
  const goals = data.goals
    .filter((goal) => !goal.archived)
    .map((goal) => goalStatus(goal, data.transactions, anchor, goal.accountId ? (balances.get(goal.accountId) ?? null) : null));
  return {
    accounts: data.accounts,
    activeAccounts: data.accounts.filter((account) => !account.archived),
    leaves,
    rows: rowsInPeriod(leaves, period.start, period.end),
    period,
    report: periodReport(leaves, period),
    balances,
    netWorth: netWorth(balances, data.accounts, vault),
    netWorthHistory: netWorthSeries(data.transactions, data.accounts, data.valuations, data.goals, anchor, 12),
    budgets,
    budgetSummary: budgetSummary(budgets),
    goals,
    bills: billOverview(data.bills, data.payments, anchor),
    recurring: detectRecurring(leaves, anchor),
    monthly: monthlySeries(leaves, addMonths(monthKeyOf(anchor), -17), monthKeyOf(anchor)),
    txById: new Map(data.transactions.map((tx) => [tx.id, tx]))
  };
}

/** The hook screens use: recomputed only when the ledger or the selected period changes. */
export function useLedgerView(): { ready: boolean; view: LedgerView | null } {
  const { ready, data } = useLedger();
  const { settings } = useSettingsValue();
  const period = useAppStore((state) => state.period);
  const fyStartMonth = settings?.fyStartMonth ?? 4;
  const anchor = todayKey();
  const view = useMemo(() => (ready ? ledgerView(data, period, anchor, fyStartMonth) : null), [ready, data, period, anchor, fyStartMonth]);
  return { ready, view };
}

/* ------------------------------------------------------------------ */
/* Figures shown on Home                                               */
/* ------------------------------------------------------------------ */

/** Liquid balance minus bills that fall due within the next 30 days. */
export function availableToSpend(view: LedgerView): { minor: number; reserved: number } {
  return { minor: sub(view.netWorth.liquidMinor, view.bills.nextPaymentsMinor), reserved: view.bills.nextPaymentsMinor };
}

export function greeting(hour = new Date().getHours()): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** Change in net worth since the previous month, or null with less than two points of history. */
export function netWorthChange(view: LedgerView): { minor: number; fraction: number | null } | null {
  const history = view.netWorthHistory;
  const previous = history.at(-2);
  const latest = history.at(-1);
  if (!previous || !latest) return null;
  const minor = sub(latest.netWorthMinor, previous.netWorthMinor);
  return { minor, fraction: previous.netWorthMinor === 0 ? null : minor / Math.abs(previous.netWorthMinor) };
}

export interface RecentEntry {
  tx: Transaction;
  /** The whole amount for a split, the reported amount otherwise. */
  amountMinor: number;
  split: boolean;
}

/** The newest entries, most recent first. A split appears once, as the entry it came from. */
export function recentEntries(leaves: LeafRow[], txById: Map<string, Transaction>, limit: number): RecentEntry[] {
  const newestFirst = [...leaves].sort((a, b) => {
    if (a.tx.date !== b.tx.date) return a.tx.date < b.tx.date ? 1 : -1;
    if ((a.tx.time ?? "") !== (b.tx.time ?? "")) return (a.tx.time ?? "") < (b.tx.time ?? "") ? 1 : -1;
    return b.tx.createdAt - a.tx.createdAt;
  });
  const out: RecentEntry[] = [];
  const shown = new Set<string>();
  for (const row of newestFirst) {
    if (row.splitParentId) {
      if (shown.has(row.splitParentId)) continue;
      shown.add(row.splitParentId);
      const parent = txById.get(row.splitParentId);
      if (!parent) continue;
      out.push({ tx: parent, amountMinor: parent.amountMinor, split: true });
    } else {
      out.push({ tx: row.tx, amountMinor: row.amountMinor, split: false });
    }
    if (out.length >= limit) break;
  }
  return out;
}

const PACE_LABEL: Record<BudgetStatus["pace"], string> = {
  under: "less than usual",
  steady: "on pace",
  fast: "a little fast",
  over: "well ahead of pace",
  idle: "nothing spent yet"
};

/** Plain-language reading of how spending in a budget window compares with the days elapsed. */
export function paceLabel(status: BudgetStatus): string {
  if (status.status === "exceeded") return `over by ${formatCompact(Math.max(0, status.spentMinor - status.limitMinor), "INR")}`;
  if (status.daysLeft <= 0) return `closed at ${Math.round(status.usedFraction * 100)}% used`;
  return PACE_LABEL[status.pace];
}

/** Share of the current month that has passed. */
export function monthElapsedFraction(anchor: string): number {
  const start = `${monthKeyOf(anchor)}-01`;
  const end = addDays(`${addMonths(monthKeyOf(anchor), 1)}-01`, -1);
  const total = diffDays(start, end) + 1;
  return Math.min(1, Math.max(0, (diffDays(start, anchor) + 1) / total));
}

/* ------------------------------------------------------------------ */
/* Chart data                                                          */
/* ------------------------------------------------------------------ */

const monthShort = (dateOrKey: string): string => new Date(`${dateOrKey.length === 7 ? `${dateOrKey}-01` : dateOrKey}T00:00:00`).toLocaleString("en-IN", { month: "short" });

/**
 * Spending over the selected period, split into the four largest categories
 * plus "Other". Days are used for a single month, weeks for a quarter and
 * months for anything longer.
 */
export function spendingChart(rows: LeafRow[], period: Period): ChartData {
  const months = period.monthKeys.length;
  const bucket: "day" | "week" | "month" = months <= 1 ? "day" : months <= 3 ? "week" : "month";
  const spend = rows.filter((row) => row.flow === "expense");
  const byCategory = new Map<string, number>();
  for (const row of spend) {
    const key = row.categoryId ?? "other";
    byCategory.set(key, add(byCategory.get(key) ?? 0, row.amountMinor));
  }
  const top = [...byCategory.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([key]) => key);
  const order = [...new Set([...top, "other"])];

  const labels: string[] = [];
  const ranges: Array<[string, string]> = [];
  if (bucket === "day") {
    for (let date = period.start; date <= period.end; date = addDays(date, 1)) {
      labels.push(String(Number(date.slice(8))));
      ranges.push([date, date]);
    }
  } else if (bucket === "week") {
    let cursor = period.start;
    while (cursor <= period.end) {
      const end = addDays(cursor, 6) > period.end ? period.end : addDays(cursor, 6);
      labels.push(`${Number(cursor.slice(8))} ${monthShort(cursor)}`);
      ranges.push([cursor, end]);
      cursor = addDays(end, 1);
    }
  } else {
    for (const key of period.monthKeys) {
      labels.push(monthShort(key));
      ranges.push([`${key}-01`, addDays(`${addMonths(key, 1)}-01`, -1)]);
    }
  }

  const values = new Map<string, number[]>(order.map((key) => [key, labels.map(() => 0)]));
  for (const row of spend) {
    const key = row.categoryId ?? "other";
    const index = ranges.findIndex(([start, end]) => row.tx.date >= start && row.tx.date <= end);
    const bucketValues = values.get(top.includes(key) ? key : "other")!;
    if (index >= 0) bucketValues[index] = add(bucketValues[index] ?? 0, row.amountMinor);
  }

  return {
    labels,
    series: order
      .filter((key) => (values.get(key) ?? []).some((value) => value > 0))
      .map((key, index) => ({ key, label: key === "other" ? "Other" : (categoryById(key)?.label ?? "Other"), colour: seriesColour(key, index), values: values.get(key)! }))
  };
}

/** Income against spending for the last six months. */
export function incomeExpenseChart(view: LedgerView): ChartData {
  const months = view.monthly.slice(-6);
  return {
    labels: months.map((month) => month.label.split(" ")[0] ?? month.monthKey),
    series: [
      { key: "income", label: "Income", colour: "#8BEA61", values: months.map((month) => month.incomeMinor) },
      { key: "expense", label: "Spent", colour: "#C0FF35", values: months.map((month) => month.expenseMinor) }
    ]
  };
}

/** Assets and liabilities over the last twelve months. */
export function netWorthChart(view: LedgerView): ChartData {
  return {
    labels: view.netWorthHistory.map((point) => monthShort(point.date)),
    series: [
      { key: "net", label: "Net worth", colour: "#C0FF35", values: view.netWorthHistory.map((point) => point.netWorthMinor) },
      { key: "assets", label: "Assets", colour: "#7FD1C0", values: view.netWorthHistory.map((point) => point.assetsMinor) },
      { key: "liabilities", label: "Liabilities", colour: "#F5C451", values: view.netWorthHistory.map((point) => point.liabilitiesMinor) }
    ]
  };
}

export interface DonutSlice {
  key: string;
  label: string;
  value: number;
  colour: string;
}

/** Spending by category, largest first. */
export function categoryDonut(rows: LeafRow[]): DonutSlice[] {
  const totals = new Map<string, number>();
  for (const row of rows) {
    if (row.flow !== "expense") continue;
    const key = row.categoryId ?? "other";
    totals.set(key, add(totals.get(key) ?? 0, row.amountMinor));
  }
  return [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([key, value], index) => ({ key, label: key === "other" ? "Other" : (categoryById(key)?.label ?? "Other"), value, colour: seriesColour(key, index) }));
}

/* ------------------------------------------------------------------ */
/* Observations                                                        */
/* ------------------------------------------------------------------ */

const money = (minor: number): string => formatCompact(minor, "INR");

/**
 * Plain-language notes derived from the ledger with fixed rules (no model
 * involved). At most four, most useful first.
 */
export function observations(view: LedgerView, anchor: string): Observation[] {
  const out: Observation[] = [];
  const { totals: current, previousTotals: previous, categories } = view.report;

  const overspending = view.budgets.find((budget) => budget.budget.categoryId && (budget.status === "exceeded" || (budget.status === "warning" && budget.projectedMinor > budget.limitMinor)));
  if (overspending) {
    const name = overspending.budget.name;
    out.push({
      id: "budget-pace",
      title: overspending.status === "exceeded" ? `${name} is over budget` : `${name} is running ahead of pace`,
      body:
        overspending.status === "exceeded"
          ? `${money(overspending.spentMinor)} spent of ${money(overspending.limitMinor)}. At this pace the month ends at ${money(overspending.projectedMinor)}.`
          : `${money(overspending.spentMinor)} of ${money(overspending.limitMinor)} used with ${overspending.daysLeft} days left. On pace for ${money(overspending.projectedMinor)}.`,
      tone: "warning",
      href: "/app/budgets"
    });
  }

  if (current.savingsRate !== null && previous.savingsRate !== null) {
    const change = current.savingsRate - previous.savingsRate;
    if (change >= 0.03) {
      out.push({ id: "savings-up", title: "You kept more of your income", body: `${Math.round(current.savingsRate * 100)}% saved, up from ${Math.round(previous.savingsRate * 100)}% in ${view.period.previous.label.toLowerCase()}.`, tone: "positive", href: "/app/insights" });
    } else if (change <= -0.05 && current.incomeMinor > 0) {
      out.push({ id: "savings-down", title: "Savings rate dipped", body: `${Math.round(current.savingsRate * 100)}% saved, down from ${Math.round(previous.savingsRate * 100)}% in ${view.period.previous.label.toLowerCase()}.`, tone: "warning", href: "/app/insights" });
    }
  }

  const grew = categories
    .filter((bucket) => bucket.change !== null && bucket.change >= 0.25 && bucket.amountMinor >= (current.grossExpenseMinor || 1) * 0.08 && bucket.categoryId !== "housing")
    .sort((a, b) => b.amountMinor - a.amountMinor)[0];
  if (grew) {
    out.push({ id: "category-up", title: `${grew.label} is higher than last period`, body: `${money(grew.amountMinor)} against ${money(grew.previousMinor)}, up ${Math.round((grew.change ?? 0) * 100)}%.`, tone: "info", href: "/app/insights" });
  }

  if (view.bills.upcoming.length) {
    const soon = view.bills.upcoming.filter((occurrence) => occurrence.daysUntil <= 7);
    if (soon.length) {
      const names = soon.slice(0, 3).map((occurrence) => occurrence.bill.name);
      const total = sum(soon.map((occurrence) => occurrence.payment?.amountMinor ?? occurrence.bill.amountMinor));
      out.push({ id: "bills-soon", title: `${money(total)} due in the next 7 days`, body: `${names.join(", ")}${soon.length > 3 ? ` and ${soon.length - 3} more` : ""}.`, tone: "info", href: "/app/bills" });
    }
  }

  const nearGoal = view.goals.find((goal) => goal.onTrack === true && goal.remainingMinor > 0 && goal.estimatedMonth && goal.estimatedMonth <= addMonths(monthKeyOf(anchor), 2));
  if (nearGoal) {
    out.push({ id: "goal-near", title: `${nearGoal.goal.name} is nearly there`, body: `${money(nearGoal.savedMinor)} of ${money(nearGoal.goal.targetMinor)} saved. At your pace it is funded by ${monthShort(nearGoal.estimatedMonth!)}.`, tone: "positive", href: "/app/goals" });
  }

  if (current.largestExpense && current.grossExpenseMinor > 0) {
    const share = Math.round((current.largestExpense.amountMinor / current.grossExpenseMinor) * 100);
    if (share >= 20) {
      out.push({ id: "largest", title: `One entry is ${share}% of your spending`, body: `${current.largestExpense.tx.description} for ${money(current.largestExpense.amountMinor)} on ${current.largestExpense.tx.date.slice(8)} ${monthShort(current.largestExpense.tx.date)}.`, tone: "info", href: "/app/transactions" });
    }
  }

  if (view.recurring.length >= 3) {
    const monthly = sum(view.recurring.map((item) => item.monthlyMinor));
    out.push({ id: "recurring", title: `${view.recurring.length} regular payments add up to ${money(monthly)} a month`, body: `${view.recurring.slice(0, 3).map((item) => item.name).join(", ")}${view.recurring.length > 3 ? " and others" : ""}.`, tone: "info", href: "/app/reports" });
  }

  if (view.rows.length === 0) {
    out.push({ id: "empty-period", title: "No entries in this period yet", body: "Add one with the button in the tab bar, or type it in everyday language in Companion.", tone: "info", href: "/app/companion" });
  }

  return out.slice(0, 4);
}
