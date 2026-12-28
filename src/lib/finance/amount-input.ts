/**
 * Amount typing helpers. Users type money the way they say it ("450",
 * "1,234.50", "12k", "1.5 lakh", "2 crore"); the ledger only ever stores
 * integer minor units.
 */
import { majorToMinor } from "./money";

const MULTIPLIERS: Record<string, number> = {
  k: 1e3,
  kilo: 1e3,
  thousand: 1e3,
  lac: 1e5,
  lakh: 1e5,
  lakhs: 1e5,
  cr: 1e7,
  crore: 1e7,
  crores: 1e7
};

/** Parses typed text into minor units, or null when the text is not an amount. */
export function parseAmountInput(text: string): number | null {
  const cleaned = text.trim().replace(/[₹$,\s]/g, "").toLowerCase();
  if (!cleaned) return null;
  const match = /^(\d+(?:\.\d+)?)(k|kilo|thousand|lac|lakh|lakhs|cr|crore|crores)?$/.exec(cleaned);
  if (!match) return null;
  const major = Number(match[1]);
  const multiplier = MULTIPLIERS[match[2] ?? ""] ?? 1;
  if (!Number.isFinite(major)) return null;
  const minor = majorToMinor(major * multiplier);
  return Number.isSafeInteger(minor) ? minor : null;
}

/** Groups an integer the Indian way: 1,00,00,000. */
export function groupIndian(digits: string): string {
  if (digits.length <= 3) return digits;
  const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${head},${digits.slice(-3)}`;
}

/** Renders minor units for an amount field, without a currency symbol. */
export function formatAmountInput(minor: number): string {
  const rupees = Math.trunc(Math.abs(minor) / 100);
  const paise = Math.abs(minor) % 100;
  const grouped = groupIndian(String(rupees));
  return paise === 0 ? grouped : `${grouped}.${String(paise).padStart(2, "0")}`;
}

/** Formats what the user typed while keeping the caret at the end of the text. */
export function formatAmountTyping(text: string): string {
  const negative = /^-/.test(text.trim());
  const match = /^(\d*)(?:\.(\d{0,2}))?/.exec(text.replace(/[^\d.]/g, ""));
  if (!match) return text;
  const whole = groupIndian(match[1] ?? "0");
  const fraction = match[2];
  const body = fraction === undefined ? whole : `${whole}.${fraction}`;
  return `${negative ? "-" : ""}${body}`;
}
