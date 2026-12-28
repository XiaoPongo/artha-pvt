import { addDays, clampDay, fromDateKey, isValidDateKey, todayKey, weekdayIndex } from "@/lib/utils/date";
import type { DateExpr } from "./types";

const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6
};

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11,
  dec: 12, december: 12
};

const NUM_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  a: 1, an: 1, couple: 2, few: 3
};

const pad = (n: number): string => String(n).padStart(2, "0");
const toKey = (y: number, m: number, d: number): string => `${y}-${pad(m)}-${pad(d)}`;

/** Most recent occurrence of a weekday strictly before `today`. */
function lastWeekday(weekday: number, today: string): string {
  const delta = (weekdayIndex(today) - weekday + 7) % 7 || 7;
  return addDays(today, -delta);
}

/** Resolve a date expression against a reference "today" into a calendar date. */
export function resolveDateExpr(expr: DateExpr, today: string = todayKey()): string {
  switch (expr.kind) {
    case "today":
      return today;
    case "yesterday":
      return addDays(today, -1);
    case "days_ago":
      return addDays(today, -Math.max(0, expr.days));
    case "days_ahead":
      return addDays(today, Math.max(0, expr.days));
    case "last_weekday":
      return lastWeekday(expr.weekday, today);
    case "absolute":
      return isValidDateKey(expr.date) ? expr.date : today;
    case "approx_days_ago":
      return addDays(today, -expr.days);
    case "day_of_month": {
      const t = fromDateKey(today);
      const year = expr.year ?? t.getFullYear();
      if (expr.month) return clampDay(year, expr.month - 1, expr.day);
      // Day without a month: the most recent past occurrence in the current or previous month.
      const thisMonth = clampDay(year, t.getMonth(), expr.day);
      if (thisMonth <= today) return thisMonth;
      return clampDay(year, t.getMonth() - 1, expr.day);
    }
  }
}

/**
 * Parse a date phrase (from the rule parser or an LLM) into a `DateExpr`.
 * Returns null when the phrase carries no date information.
 */
export function parseDatePhrase(phrase: string | null | undefined): DateExpr | null {
  if (!phrase) return null;
  const p = phrase.trim().toLowerCase().replace(/[.,]+$/, "").replace(/^(?:on\s+)?(?:the\s+)?/, "");
  if (!p || p === "n/a" || p === "none" || p === "null" || p === "unknown") return null;
  if (p === "today" || p === "aaj") return { kind: "today" };
  if (p === "yesterday" || p === "kal") return { kind: "yesterday" };
  if (p === "day before yesterday" || p === "parso") return { kind: "days_ago", days: 2 };
  let m = /^(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+days?\s+ago$/.exec(p);
  if (m) return { kind: "days_ago", days: NUM_WORDS[m[1]!] ?? Number(m[1]) };
  m = /^(?:in\s+)?(\d+|one|two|three|four|five|six|seven)\s+days?$/.exec(p);
  if (m) return { kind: "days_ahead", days: NUM_WORDS[m[1]!] ?? Number(m[1]) };
  m = /^last\s+(week|month)$/.exec(p);
  if (m) return { kind: "approx_days_ago", days: m[1] === "week" ? 7 : 30 };
  m = /^(?:last|past|previous|this|on)\s+(monday|mon|tuesday|tue|tues|wednesday|wed|thursday|thu|thur|thurs|friday|fri|saturday|sat|sunday|sun)$/.exec(p);
  if (m) return { kind: "last_weekday", weekday: WEEKDAYS[m[1]!]! };
  if (WEEKDAYS[p] !== undefined) return { kind: "last_weekday", weekday: WEEKDAYS[p]! };
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(p);
  if (m) return { kind: "absolute", date: toKey(Number(m[1]), Number(m[2]), Number(m[3])) };
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(p);
  if (m) {
    const year = Number(m[3]);
    return { kind: "absolute", date: toKey(year < 100 ? 2000 + year : year, Number(m[2]), Number(m[1])) };
  }
  m = /^(\d{1,2})[/-](\d{1,2})$/.exec(p);
  if (m) return { kind: "day_of_month", day: Number(m[1]), month: Number(m[2]), year: null };
  m = /^(\d{1,2})(?:st|nd|rd|th)$/.exec(p);
  if (m) return { kind: "day_of_month", day: Number(m[1]), month: null, year: null };
  m = /^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]+)(?:\s*,?\s*(\d{4}))?$/.exec(p);
  if (m && MONTHS[m[2]!]) return { kind: "day_of_month", day: Number(m[1]), month: MONTHS[m[2]!]!, year: m[3] ? Number(m[3]) : null };
  m = /^([a-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?$/.exec(p);
  if (m && MONTHS[m[1]!]) return { kind: "day_of_month", day: Number(m[2]), month: MONTHS[m[1]!]!, year: m[3] ? Number(m[3]) : null };
  return null;
}

export function describeDateExpr(expr: DateExpr, resolved: string): string {
  switch (expr.kind) {
    case "today":
    case "yesterday":
      return expr.kind === "today" ? "Today" : "Yesterday";
    case "days_ago":
      return expr.days === 1 ? "Yesterday" : `${expr.days} days ago`;
    case "last_weekday":
      return fromDateKey(resolved).toLocaleDateString("en-IN", { weekday: "long" });
    case "approx_days_ago":
      return expr.days === 7 ? "Around last week" : "Around last month";
    default:
      return resolved;
  }
}

export { WEEKDAYS, MONTHS };
