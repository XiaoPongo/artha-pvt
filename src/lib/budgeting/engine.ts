/**
 * Budgeting engine.
 *
 * A budget is a limit for a scope (all spending, one category or one
 * subcategory) over a window (calendar month, week, or custom dates). The
 * engine computes what has been spent in the current window, how far through
 * the window we are, a straight-line projection to the end of the window, and
 * what earlier windows looked like. It is pure: ledger rows in, status out.
 */
import type { Budget, BudgetAllocation, Transaction } from "@/types/finance";
import { leafRows, type LeafRow } from "@/lib/reporting/engine";
import { add, sub, sum } from "@/lib/finance/money";
import { addDays, addMonths, diffDays, monthKeyOf, monthRange, weekdayIndex } from "@/lib/utils/date";

export interface BudgetWindow {
  start: string;
  end: string;
  label: string;
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function monthName(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return `${MONTH_NAMES[m! - 1]!} ${y}`;
}

export function budgetWindow(budget: Budget, anchor: string): BudgetWindow {
  const period = budget.period === "weekly" ? "weekly" : budget.period === "custom" && budget.startDate && budget.endDate ? "custom" : "monthly";
  if (period === "weekly") {
    // Weeks start on Monday.
    const start = addDays(anchor, -((weekdayIndex(anchor) + 6) % 7));
    return { start, end: addDays(start, 6), label: `Week of ${start.slice(8)}/${start.slice(5, 7)}` };
  }
  if (period === "custom") {
    return { start: budget.startDate!, end: budget.endDate!, label: `${budget.startDate} to ${budget.endDate}` };
  }
  const range = monthRange(monthKeyOf(anchor));
  return { ...range, label: monthName(monthKeyOf(anchor)) };
}

/** The windows before the current one, oldest first. */
export function previousWindows(budget: Budget, anchor: string, count: number): BudgetWindow[] {
  const current = budgetWindow(budget, anchor);
  const out: BudgetWindow[] = [];
  if (budget.period === "weekly") {
    for (let i = count; i >= 1; i -= 1) {
      const end = addDays(current.start, -7 * (i - 1) - 1);
      const start = addDays(end, -6);
      out.push({ start, end, label: `Week of ${start.slice(8)}/${start.slice(5, 7)}` });
    }
    return out;
  }
  if (budget.period === "custom") return out;
  const month = monthKeyOf(anchor);
  for (let i = count; i >= 1; i -= 1) {
    const key = addMonths(month, -i);
    if (budget.startDate && key < monthKeyOf(budget.startDate)) break;
    out.push({ ...monthRange(key), label: monthName(key) });
  }
  return out;
}

export interface BudgetScope {
  categoryId: string | null;
  subcategoryId: string | null;
  allocation?: string | null;
}

/** Net spending (expenses minus refunds) inside a window for a scope. */
export function spentIn(leaves: LeafRow[], window: { start: string; end: string }, scope: BudgetScope): number {
  let total = 0;
  for (const row of leaves) {
    if (row.flow !== "expense" && row.flow !== "refund") continue;
    if (row.tx.date < window.start || row.tx.date > window.end) continue;
    if (scope.categoryId && row.categoryId !== scope.categoryId) continue;
    if (scope.subcategoryId && row.subcategoryId !== scope.subcategoryId) continue;
    if (scope.allocation && row.tx.allocation !== scope.allocation) continue;
    total = add(total, row.flow === "expense" ? row.amountMinor : -row.amountMinor);
  }
  return total;
}

export function incomeIn(leaves: LeafRow[], window: { start: string; end: string }): number {
  let total = 0;
  for (const row of leaves) {
    if (row.flow === "income" && row.tx.date >= window.start && row.tx.date <= window.end) total = add(total, row.amountMinor);
  }
  return total;
}

export type BudgetPace = "under" | "steady" | "fast" | "over" | "idle";
export type BudgetStatusKind = "scheduled" | "ok" | "warning" | "exceeded" | "closed";

export interface AllocationStatus {
  allocation: BudgetAllocation;
  spentMinor: number;
  remainingMinor: number;
  usedFraction: number;
}

export interface BudgetHistoryPoint {
  window: BudgetWindow;
  spentMinor: number;
  limitMinor: number;
}

export interface BudgetStatus {
  budget: Budget;
  window: BudgetWindow;
  /** Limit for this window before rollover. For savings-first budgets this is income minus the set-aside. */
  baseLimitMinor: number;
  /** Unspent money carried in from earlier windows (rollover budgets only). */
  carriedMinor: number;
  limitMinor: number;
  spentMinor: number;
  remainingMinor: number;
  usedFraction: number;
  elapsedFraction: number;
  pace: BudgetPace;
  /** Straight-line projection of spending at the end of the window. */
  projectedMinor: number;
  projectionOverMinor: number;
  daysTotal: number;
  daysLeft: number;
  status: BudgetStatusKind;
  allocations: AllocationStatus[];
  /** For zero-based budgets: planned money not yet assigned to a share. */
  unassignedMinor: number;
  history: BudgetHistoryPoint[];
}

export interface BudgetStatusOptions {
  /** Windows of history to include (default 6). */
  history?: number;
}

export function budgetStatus(budget: Budget, txs: Transaction[], anchor: string, opts: BudgetStatusOptions = {}): BudgetStatus {
  const leaves = leafRows(txs);
  const historyCount = opts.history ?? 6;
  const window = budgetWindow(budget, anchor);
  const scope: BudgetScope = { categoryId: budget.categoryId, subcategoryId: budget.subcategoryId };
  const spentMinor = spentIn(leaves, window, scope);

  const baseLimitFor = (w: { start: string; end: string }): number => {
    if (budget.strategy !== "savings_first") return budget.amountMinor;
    const actualIncome = incomeIn(leaves, w);
    const income = actualIncome > 0 ? actualIncome : budget.amountMinor;
    return Math.max(0, sub(income, budget.savingsMinor ?? 0)); // checked: the set-aside cannot overflow the limit
  };

  const baseLimitMinor = baseLimitFor(window);
  let carriedMinor = 0;
  if (budget.rollover) {
    const since = budget.rolloverStart ?? budget.startDate ?? window.start;
    const earlier = previousWindows(budget, anchor, 24).filter((w) => w.start >= since && w.end < window.start);
    for (const w of earlier) {
      const available = add(baseLimitFor(w), carriedMinor);
      carriedMinor = Math.max(0, sub(available, spentIn(leaves, w, scope)));
    }
  }
  const limitMinor = add(baseLimitMinor, carriedMinor);
  const remainingMinor = sub(limitMinor, spentMinor);
  const usedFraction = limitMinor > 0 ? spentMinor / limitMinor : spentMinor > 0 ? 1 : 0;

  const daysTotal = diffDays(window.start, window.end) + 1;
  const elapsedDays = Math.min(daysTotal, Math.max(0, diffDays(window.start, anchor) + 1));
  const elapsedFraction = elapsedDays / daysTotal;
  const daysLeft = Math.max(0, daysTotal - elapsedDays);

  let projectedMinor = spentMinor;
  if (elapsedFraction > 0) {
    const projected = Math.round(spentMinor / elapsedFraction);
    // A projection beyond the safe range is reported, not silently clamped.
    if (!Number.isSafeInteger(projected)) throw new RangeError("budget projection exceeds the exact-integer range");
    projectedMinor = projected;
  }
  if (anchor > window.end) projectedMinor = spentMinor;
  const projectionOverMinor = Math.max(0, sub(projectedMinor, limitMinor));

  let pace: BudgetPace = "idle";
  if (spentMinor > limitMinor) pace = "over";
  else if (spentMinor === 0) pace = "idle";
  else if (elapsedFraction > 0) {
    const ratio = usedFraction / elapsedFraction;
    pace = ratio < 0.85 ? "under" : ratio <= 1.15 ? "steady" : "fast";
  }

  let status: BudgetStatusKind;
  if (anchor < window.start) status = "scheduled";
  else if (anchor > window.end) status = "closed";
  else if (spentMinor > limitMinor) status = "exceeded";
  else if (usedFraction >= 0.8 || (elapsedFraction >= 0.25 && projectedMinor > limitMinor)) status = "warning";
  else status = "ok";

  const assigned = sum(budget.allocations.map((a) => a.amountMinor));
  const allocations: AllocationStatus[] = budget.allocations.map((allocation) => {
    const spent = spentIn(leaves, window, { ...scope, allocation: allocation.name });
    return { allocation, spentMinor: spent, remainingMinor: sub(allocation.amountMinor, spent), usedFraction: allocation.amountMinor > 0 ? spent / allocation.amountMinor : spent > 0 ? 1 : 0 };
  });

  const history: BudgetHistoryPoint[] = previousWindows(budget, anchor, historyCount).map((w) => ({ window: w, spentMinor: spentIn(leaves, w, scope), limitMinor: baseLimitFor(w) }));

  return {
    budget,
    window,
    baseLimitMinor,
    carriedMinor,
    limitMinor,
    spentMinor,
    remainingMinor,
    usedFraction,
    elapsedFraction,
    pace,
    projectedMinor,
    projectionOverMinor,
    daysTotal,
    daysLeft,
    status,
    allocations,
    unassignedMinor: budget.strategy === "zero_based" ? Math.max(0, sub(budget.amountMinor, assigned)) : 0,
    history
  };
}

export interface BudgetSummary {
  limitMinor: number;
  spentMinor: number;
  remainingMinor: number;
  usedFraction: number;
  /** True when an overall budget exists; otherwise category budgets are summed. */
  source: "overall" | "categories" | "none";
  budgetsIncluded: number;
}

/**
 * One number for "how much of this month's budget is used". An overall budget
 * is used when present; otherwise category budgets are added up, skipping a
 * subcategory budget whose parent category already has one.
 */
export function budgetSummary(statuses: BudgetStatus[]): BudgetSummary {
  const active = statuses.filter((s) => s.budget.active && s.status !== "closed" && s.status !== "scheduled");
  const overall = active.find((s) => s.budget.categoryId === null);
  if (overall) {
    return { limitMinor: overall.limitMinor, spentMinor: overall.spentMinor, remainingMinor: overall.remainingMinor, usedFraction: overall.usedFraction, source: "overall", budgetsIncluded: 1 };
  }
  const withCategory = active.filter((s) => s.budget.categoryId !== null);
  const parentIds = new Set(withCategory.filter((s) => !s.budget.subcategoryId).map((s) => s.budget.categoryId));
  const included = withCategory.filter((s) => !s.budget.subcategoryId || !parentIds.has(s.budget.categoryId));
  if (included.length === 0) return { limitMinor: 0, spentMinor: 0, remainingMinor: 0, usedFraction: 0, source: "none", budgetsIncluded: 0 };
  const limitMinor = sum(included.map((s) => s.limitMinor));
  const spentMinor = sum(included.map((s) => s.spentMinor));
  return { limitMinor, spentMinor, remainingMinor: sub(limitMinor, spentMinor), usedFraction: limitMinor > 0 ? spentMinor / limitMinor : 0, source: "categories", budgetsIncluded: included.length };
}
