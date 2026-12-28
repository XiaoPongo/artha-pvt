/** Local-date helpers. Dates are `YYYY-MM-DD` strings; no time zones involved. */

export const MS_DAY = 86_400_000;

const pad = (n: number): string => String(n).padStart(2, "0");

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

export function todayKey(now: Date = new Date()): string {
  return toDateKey(now);
}

export function addDays(key: string, days: number): string {
  const d = fromDateKey(key);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

export function diffDays(from: string, to: string): number {
  return Math.round((fromDateKey(to).getTime() - fromDateKey(from).getTime()) / MS_DAY);
}

export function isValidDateKey(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const d = fromDateKey(key);
  return toDateKey(d) === key;
}

export function monthKeyOf(key: string): string {
  return key.slice(0, 7);
}

export function monthRange(monthKey: string): { start: string; end: string } {
  const [y, m] = monthKey.split("-").map(Number);
  const start = new Date(y!, (m ?? 1) - 1, 1);
  const end = new Date(y!, m ?? 1, 0);
  return { start: toDateKey(start), end: toDateKey(end) };
}

export function addMonths(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(y!, (m ?? 1) - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function monthLabel(monthKey: string, withYear = true): string {
  const [y, m] = monthKey.split("-").map(Number);
  const d = new Date(y!, (m ?? 1) - 1, 1);
  const label = d.toLocaleString("en-IN", { month: "short" });
  return withYear ? `${label} ${y}` : label;
}

export function monthLabelLong(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, 1).toLocaleString("en-IN", { month: "long", year: "numeric" });
}

export function daysInMonth(monthKey: string): number {
  const { start, end } = monthRange(monthKey);
  return diffDays(start, end) + 1;
}

/** Day-of-month clamp for recurring schedules (29–31 become 28 in short months). */
export function clampDay(year: number, monthIndex: number, day: number): string {
  const last = new Date(year, monthIndex + 1, 0).getDate();
  return toDateKey(new Date(year, monthIndex, Math.min(day, last)));
}

export interface DateRange {
  start: string;
  end: string;
  label: string;
}

/** Indian financial year: April–March. FY 2026-27 starts 1 April 2026. */
export function financialYearRange(dateKey: string, startMonth = 4): DateRange & { fyLabel: string } {
  const d = fromDateKey(dateKey);
  const year = d.getFullYear();
  const start = d.getMonth() + 1 >= startMonth ? year : year - 1;
  const startKey = clampDay(start, startMonth - 1, 1);
  const endKey = clampDay(start + 1, (startMonth + 10) % 12, 31);
  const endYear = start + 1;
  return { start: startKey, end: endKey, label: `FY ${start}–${String(endYear).slice(2)}`, fyLabel: `${start}–${endYear}` };
}

export function calendarYearRange(dateKey: string): DateRange {
  const y = fromDateKey(dateKey).getFullYear();
  return { start: `${y}-01-01`, end: `${y}-12-31`, label: String(y) };
}

export function formatDate(key: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }): string {
  return fromDateKey(key).toLocaleDateString("en-IN", opts);
}

export function formatDateLong(key: string): string {
  return formatDate(key, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

export function weekdayIndex(key: string): number {
  return fromDateKey(key).getDay();
}

/** Short relative label used in transaction lists. */
export function relativeDateLabel(key: string, today = todayKey()): string {
  const delta = diffDays(today, key);
  if (delta === 0) return "Today";
  if (delta === -1) return "Yesterday";
  if (delta === 1) return "Tomorrow";
  if (delta > 1 && delta < 7) return `In ${delta} days`;
  if (delta < -1 && delta > -7) return `${-delta} days ago`;
  return formatDate(key, { day: "numeric", month: "short", year: "numeric" });
}

export function relativeMonthLabel(monthKey: string, today = todayKey()): string | null {
  const current = monthKeyOf(today);
  if (monthKey === current) return "This month";
  if (monthKey === addMonths(current, -1)) return "Last month";
  return null;
}
