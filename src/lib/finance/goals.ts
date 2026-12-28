/**
 * Goals engine: progress, the monthly amount needed to reach a target by its
 * date, and an estimate of when the goal completes at the current pace.
 * Everything is derived from the goal contribution and withdrawal rows
 * already in the ledger.
 */
import type { Goal, Transaction } from "@/types/finance";
import { addMonths, diffDays, monthKeyOf, monthRange } from "@/lib/utils/date";
import { add, sub, sum } from "./money";

export interface GoalContributionPoint {
  monthKey: string;
  /** Net amount moved into the goal that month (negative when more was withdrawn than added). */
  contributedMinor: number;
  cumulativeMinor: number;
}

export interface GoalStatus {
  goal: Goal;
  savedMinor: number;
  progress: number;
  remainingMinor: number;
  contributionCount: number;
  /** Months until the target date (at least 1 while the deadline is in the future, 0 once the deadline has arrived), or null without a target date. */
  monthsLeft: number | null;
  /** Amount needed per month to reach the target by the target date. Zero when the
   * goal is complete; null when there is no target date, or when the deadline
   * has arrived/passed while the goal is still incomplete — no monthly amount
   * can reach a deadline that has already arrived, so none is invented. */
  requiredMonthlyMinor: number | null;
  /** True when the goal has a target date, that date has arrived or passed, and
   * the target amount has not been saved yet. Explicit overdue representation
   * used by the UI; never derived from Infinity/NaN sentinels. */
  isOverdue: boolean;
  /** Average contributed per month since the first contribution (within the last year). */
  averageMonthlyMinor: number;
  /** Month (`YYYY-MM`) the goal is expected to be reached at the current pace. */
  estimatedMonth: string | null;
  onTrack: boolean | null;
  /** Ledger balance of the linked account when the goal has one. */
  linkedBalanceMinor: number | null;
  history: GoalContributionPoint[];
  firstContributionDate: string | null;
  lastContributionDate: string | null;
}

const DAYS_PER_MONTH = 30.4375;

export function goalContributions(goalId: string, txs: Transaction[]): Transaction[] {
  return txs.filter((tx) => tx.goalId === goalId && tx.type === "goal_contribution" && !tx.parentId);
}

/** Money a goal row adds to (or, for a withdrawal, takes from) the goal. */
export function goalMovementMinor(tx: Transaction): number {
  if (tx.type === "goal_contribution") return tx.amountMinor;
  if (tx.type === "goal_withdrawal") return -tx.amountMinor;
  return 0;
}

/** Signed running total of everything put into or taken out of a goal. Checked: an unsafe total throws instead of drifting. */
export function goalSavedMinor(goalId: string, txs: Transaction[]): number {
  return sum(txs.filter((tx) => tx.goalId === goalId && !tx.parentId).map((tx) => goalMovementMinor(tx)));
}

export function goalStatus(goal: Goal, txs: Transaction[], anchor: string, linkedBalanceMinor: number | null = null, historyMonths = 12): GoalStatus {
  const contributions = goalContributions(goal.id, txs);
  const movements = txs.filter((tx) => tx.goalId === goal.id && !tx.parentId && goalMovementMinor(tx) !== 0);
  const savedMinor = sum(movements.map((tx) => goalMovementMinor(tx)));
  const progress = goal.targetMinor > 0 ? savedMinor / goal.targetMinor : 0;
  const remainingMinor = Math.max(0, sub(goal.targetMinor, savedMinor)); // checked: an over-withdrawn goal must not drift

  const sorted = [...movements].sort((a, b) => (a.date < b.date ? -1 : 1));
  const firstDate = sorted[0]?.date ?? null;
  const lastDate = sorted[sorted.length - 1]?.date ?? null;

  // Pace: average per month since the first movement inside the last year.
  const paceStart = monthRange(addMonths(monthKeyOf(anchor), -(historyMonths - 1))).start;
  const paceRows = sorted.filter((tx) => tx.date >= paceStart && tx.date <= anchor);
  let averageMonthlyMinor = 0;
  if (paceRows.length) {
    const firstMonth = monthKeyOf(paceRows[0]!.date);
    const monthsSpanned = diffMonthsInclusive(firstMonth, monthKeyOf(anchor));
    const paced = sum(paceRows.map((tx) => goalMovementMinor(tx)));
    averageMonthlyMinor = Math.round(paced / Math.max(1, monthsSpanned));
  }

  let monthsLeft: number | null = null;
  let requiredMonthlyMinor: number | null = null;
  let isOverdue = false;
  if (goal.targetDate) {
    const days = diffDays(anchor, goal.targetDate);
    // Existing meaning preserved: whole months until the deadline, at least 1
    // while it is still in the future, and 0 once it has arrived.
    monthsLeft = days <= 0 ? 0 : Math.max(1, Math.ceil(days / DAYS_PER_MONTH));
    if (remainingMinor === 0) {
      // Complete goals keep reporting zero remaining and zero required monthly.
      requiredMonthlyMinor = 0;
    } else if (monthsLeft === 0) {
      // Deadline arrived/passed while the goal is still incomplete: there is no
      // monthly contribution that reaches a past deadline. Report the state
      // explicitly (isOverdue) instead of dividing by zero — requiredMonthlyMinor
      // stays null and must never become Infinity or NaN.
      isOverdue = true;
      requiredMonthlyMinor = null;
    } else {
      requiredMonthlyMinor = Math.ceil(remainingMinor / monthsLeft);
    }
  }

  let estimatedMonth: string | null = null;
  if (remainingMinor === 0) estimatedMonth = monthKeyOf(lastDate ?? anchor);
  else if (averageMonthlyMinor > 0) {
    const months = Math.ceil(remainingMinor / averageMonthlyMinor);
    estimatedMonth = addMonths(monthKeyOf(anchor), months);
  }

  // An overdue goal is definitionally not on track; for every other case the
  // comparison stays as it was (null without a date, true when complete).
  const onTrack = isOverdue
    ? false
    : monthsLeft === null || requiredMonthlyMinor === null
      ? null
      : remainingMinor === 0
        ? true
        : averageMonthlyMinor >= requiredMonthlyMinor;

  const historyStart = addMonths(monthKeyOf(anchor), -(historyMonths - 1));
  const history: GoalContributionPoint[] = [];
  let cumulative = 0;
  const netIn = (rows: Transaction[]) => sum(rows.map((tx) => goalMovementMinor(tx)));
  for (let month = historyStart; month <= monthKeyOf(anchor); month = addMonths(month, 1)) {
    const range = monthRange(month);
    const inMonth = netIn(sorted.filter((tx) => tx.date >= range.start && tx.date <= range.end));
    cumulative = add(cumulative, inMonth);
    history.push({ monthKey: month, contributedMinor: inMonth, cumulativeMinor: cumulative });
  }
  // Movements older than the window still count toward the total shown on the chart.
  if (history.length) {
    const before = netIn(sorted.filter((tx) => tx.date < monthRange(historyStart).start));
    for (const point of history) point.cumulativeMinor = add(point.cumulativeMinor, before);
  }

  return {
    goal,
    savedMinor,
    progress,
    remainingMinor,
    contributionCount: contributions.length,
    monthsLeft,
    requiredMonthlyMinor,
    isOverdue,
    averageMonthlyMinor,
    estimatedMonth,
    onTrack,
    linkedBalanceMinor: goal.accountId ? linkedBalanceMinor : null,
    history,
    firstContributionDate: firstDate,
    lastContributionDate: lastDate
  };
}

function diffMonthsInclusive(firstMonth: string, lastMonth: string): number {
  const [fy, fm] = firstMonth.split("-").map(Number);
  const [ly, lm] = lastMonth.split("-").map(Number);
  return (ly! - fy!) * 12 + (lm! - fm!) + 1;
}
