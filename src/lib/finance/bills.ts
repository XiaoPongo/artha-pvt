/**
 * Bills engine: due dates from a recurrence rule, paid / due / overdue state
 * for each occurrence, upcoming bills, monthly commitments and a calendar
 * view. ARTHA never pushes notifications: everything here is computed when
 * the user opens the app.
 *
 * Money policy: every multiplication and sum below is checked. A bill whose
 * average monthly cost cannot be represented exactly as a safe integer makes
 * the overview fail loudly (RangeError) instead of returning a number that
 * silently lost paise.
 */
import type { Bill, BillPayment } from "@/types/finance";
import { addDays, clampDay, diffDays, weekdayIndex } from "@/lib/utils/date";
import { add, sum } from "./money";

const MONTH_STEP: Record<Bill["frequency"], number> = { weekly: 0, monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 };
const PERIODS_PER_YEAR: Record<Bill["frequency"], number> = { weekly: 52, monthly: 12, quarterly: 4, half_yearly: 2, yearly: 1 };

/** The recurrence fields shared by bills and recurring series. */
export type ScheduleLike = Pick<Bill, "frequency" | "interval" | "dueDay" | "dueMonth" | "weekday" | "startDate" | "endDate">;

/** Due dates of a schedule between two dates (inclusive), in order. */
export function occurrences(bill: ScheduleLike, from: string, to: string): string[] {
  if (to < from) return [];
  const out: string[] = [];
  const end = bill.endDate && bill.endDate < to ? bill.endDate : to;
  const start = bill.startDate > from ? bill.startDate : from;

  if (bill.frequency === "weekly") {
    const step = 7 * Math.max(1, bill.interval);
    const weekday = bill.weekday ?? weekdayIndex(bill.startDate);
    // First date on or after the bill's start that falls on the weekday.
    const offset = (weekday - weekdayIndex(bill.startDate) + 7) % 7;
    const first = addDays(bill.startDate, offset);
    const lead = diffDays(first, start);
    const firstIndex = Math.max(0, Math.ceil(lead / step));
    for (let i = firstIndex; ; i += 1) {
      const date = addDays(first, i * step);
      if (date > end) break;
      out.push(date);
    }
    return out;
  }

  const step = MONTH_STEP[bill.frequency] * Math.max(1, bill.interval);
  const [startYear, startMonth, startDay] = bill.startDate.split("-").map(Number) as [number, number, number];
  let anchorYear = startYear;
  let anchorMonth = bill.dueMonth ?? startMonth;
  // A yearly bill due in an earlier month than its start date begins next year.
  if (bill.dueMonth !== null && bill.dueMonth < startMonth) anchorYear += 1;
  const dueDay = bill.dueDay ?? startDay;
  const monthsFromAnchor = (anchorYear - startYear) * 12 + (anchorMonth - startMonth);
  const firstIndex = Math.max(0, Math.ceil(-monthsFromAnchor / step));
  for (let i = firstIndex; ; i += 1) {
    const monthIndex = monthsFromAnchor + i * step;
    const year = startYear + Math.floor((startMonth - 1 + monthIndex) / 12);
    const month = ((startMonth - 1 + monthIndex) % 12) + 1;
    const date = clampDay(year, month - 1, dueDay);
    if (date > end) break;
    if (date >= start && date >= bill.startDate) out.push(date);
  }
  return out;
}

/** Next unpaid due date on or after `from`. */
export function nextDueDate(bill: Bill, payments: BillPayment[], from: string): string | null {
  const paid = new Set(payments.filter((p) => p.billId === bill.id).map((p) => p.dueDate));
  return occurrences(bill, from, addDays(from, 800)).find((date) => !paid.has(date)) ?? null;
}

export type BillOccurrenceStatus = "paid" | "upcoming" | "overdue";

export interface BillOccurrence {
  bill: Bill;
  dueDate: string;
  status: BillOccurrenceStatus;
  /** Negative when the due date has passed. */
  daysUntil: number;
  payment: BillPayment | null;
}

export function occurrencesBetween(bills: Bill[], payments: BillPayment[], from: string, to: string, anchor: string): BillOccurrence[] {
  const paymentsByBill = new Map<string, BillPayment[]>();
  for (const payment of payments) {
    const list = paymentsByBill.get(payment.billId);
    if (list) list.push(payment);
    else paymentsByBill.set(payment.billId, [payment]);
  }
  const out: BillOccurrence[] = [];
  for (const bill of bills) {
    if (!bill.active) continue;
    const billPayments = paymentsByBill.get(bill.id) ?? [];
    for (const dueDate of occurrences(bill, from, to)) {
      const payment = billPayments.find((p) => p.dueDate === dueDate) ?? null;
      const status: BillOccurrenceStatus = payment ? "paid" : dueDate < anchor ? "overdue" : "upcoming";
      out.push({ bill, dueDate, status, daysUntil: diffDays(anchor, dueDate), payment });
    }
  }
  return out.sort((a, b) => (a.dueDate === b.dueDate ? a.bill.name.localeCompare(b.bill.name) : a.dueDate < b.dueDate ? -1 : 1));
}

export interface BillOverview {
  /** Unpaid occurrences from the last 30 days and the next `days` days. */
  upcoming: BillOccurrence[];
  overdue: BillOccurrence[];
  /** Sum of the next payment of every active, non-income bill. */
  nextPaymentsMinor: number;
  /** What these bills cost per month on average. */
  monthlyCommitmentsMinor: number;
  /** Expected income per month from bills marked as income. */
  expectedIncomeMinor: number;
}

/**
 * Average monthly cost of a bill whatever its frequency.
 *
 * The product `amountMinor × periodsPerYear` can far exceed the safe-integer
 * range long before the divided result does, so the division is carried out
 * exactly on BigInt and rounded half away from zero — deterministic for every
 * frequency, including weekly (52 payments a year are NOT 52/12ths of a
 * round number). A result outside the safe range throws RangeError rather
 * than returning an inaccurate total.
 */
export function monthlyAmountMinor(bill: Bill): number {
  if (!Number.isSafeInteger(bill.amountMinor)) throw new RangeError(`bill amount is not a safe integer: ${bill.amountMinor}`);
  const periods = PERIODS_PER_YEAR[bill.frequency];
  const months = 12 * Math.max(1, bill.interval);
  const numerator = BigInt(bill.amountMinor) * BigInt(periods); // exact, cannot overflow
  // Round half away from zero: q = floor((2·|n| + d) / 2d) for the magnitude.
  const magnitude = numerator < 0n ? -numerator : numerator;
  const denom = BigInt(months);
  const quotient = (magnitude * 2n + denom) / (denom * 2n);
  const result = Number(numerator < 0n ? -quotient : quotient);
  if (!Number.isSafeInteger(result)) throw new RangeError(`monthly commitment overflows: ${bill.amountMinor} × ${periods}/${months}`);
  return result;
}

export function billOverview(bills: Bill[], payments: BillPayment[], anchor: string, days = 30): BillOverview {
  const active = bills.filter((b) => b.active);
  const window = occurrencesBetween(active, payments, addDays(anchor, -30), addDays(anchor, days), anchor);
  const upcoming = window.filter((o) => o.status === "upcoming");
  const overdue = window.filter((o) => o.status === "overdue");
  const costs = active.filter((b) => b.kind !== "income");
  let nextPaymentsMinor = 0;
  for (const bill of costs) {
    const next = nextDueDate(bill, payments, anchor);
    if (next && diffDays(anchor, next) <= days) nextPaymentsMinor = add(nextPaymentsMinor, bill.amountMinor);
  }
  return {
    upcoming,
    overdue,
    nextPaymentsMinor,
    monthlyCommitmentsMinor: sum(costs.map((b) => monthlyAmountMinor(b))),
    expectedIncomeMinor: sum(active.filter((b) => b.kind === "income").map((b) => monthlyAmountMinor(b)))
  };
}

export interface CalendarEvent extends BillOccurrence {
  kind: "bill";
}

/** Every bill occurrence with a due date in the given month (`YYYY-MM`). */
export function calendarEvents(bills: Bill[], payments: BillPayment[], monthKey: string, anchor: string): CalendarEvent[] {
  const [y, m] = monthKey.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  const start = `${monthKey}-01`;
  const end = `${monthKey}-${String(lastDay).padStart(2, "0")}`;
  return occurrencesBetween(bills, payments, start, end, anchor).map((o) => ({ ...o, kind: "bill" }));
}

export interface BillHistoryPoint {
  billId: string;
  billName: string;
  paidOn: string;
  dueDate: string;
  amountMinor: number;
}

export function paymentHistory(bills: Bill[], payments: BillPayment[], limit = 50): BillHistoryPoint[] {
  const names = new Map(bills.map((b) => [b.id, b.name]));
  return payments
    .map((p) => ({ billId: p.billId, billName: names.get(p.billId) ?? "Bill", paidOn: p.paidOn, dueDate: p.dueDate, amountMinor: p.amountMinor }))
    .sort((a, b) => (a.paidOn === b.paidOn ? 0 : a.paidOn < b.paidOn ? 1 : -1))
    .slice(0, limit);
}
