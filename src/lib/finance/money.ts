import type { CurrencyCode } from "@/types/finance";
import { currencyInfo } from "@/config/currencies";

/**
 * Decimal-safe money arithmetic.
 *
 * Every amount is an integer number of minor units (paise for INR). Nothing in
 * the ledger ever stores or adds fractional floating-point money. Rates and
 * allocations are applied with explicit, documented rounding so results are
 * deterministic and independently verifiable.
 *
 * Overflow policy: every function below either returns a safe integer or
 * fails loudly (null / RangeError). Financial totals are never allowed to
 * silently wrap past 2^53, where floating-point addition starts losing
 * paise. Checked arithmetic is used at every aggregation point.
 */

export type Minor = number;

/** Largest magnitude a minor-unit amount may reach without losing precision. */
export const MAX_SAFE_MINOR = Number.MAX_SAFE_INTEGER;

export function isMinor(value: unknown): value is Minor {
  return typeof value === "number" && Number.isSafeInteger(value) && Math.abs(value) <= MAX_SAFE_MINOR;
}

/** Parse a user-entered decimal string ("450", "2,399.50", "₹1,200", ".50") exactly into minor units.
 *
 * More decimal places than the currency supports are rejected rather than
 * silently truncated, so "1.999" can never quietly become ₹1.99. */
export function parseDecimalToMinor(input: string, currency: CurrencyCode = "INR"): Minor | null {
  const digits = currencyInfo(currency).minorDigits;
  const cleaned = input.replace(/[₹$€£,\s]/g, "").replace(/^(\d+)-$/, "-$1");
  const match = /^(-?)(\d*)(?:\.(\d*))?$/.exec(cleaned);
  if (!match || (match[2] === "" && (match[3] === undefined || match[3] === ""))) return null;
  // Reject amounts with more precision than the currency has (e.g. a third
  // decimal for INR): the value cannot be stored exactly, so we ask the user.
  if ((match[3] ?? "").length > digits) return null;
  const sign = match[1] === "-" ? -1 : 1;
  const whole = match[2] || "0";
  const fracRaw = (match[3] ?? "").padEnd(digits, "0").slice(0, digits);
  const minor = Number(`${whole}${fracRaw || ""}`);
  if (!Number.isSafeInteger(minor)) return null;
  return sign * minor;
}

/** Convert major units (450.5) into minor units exactly, without binary float drift.
 * Returns null when the result is not a safe integer (e.g. astronomic inputs). */
export function majorToMinor(amount: number, currency: CurrencyCode = "INR"): Minor | null {
  if (!Number.isFinite(amount)) return null;
  const digits = currencyInfo(currency).minorDigits;
  const factor = 10 ** digits;
  const minor = Math.round(amount * factor + Number.EPSILON * factor * (amount < 0 ? -1 : 1));
  return Number.isSafeInteger(minor) ? minor : null;
}

export function minorToMajor(minor: Minor, currency: CurrencyCode = "INR"): number {
  const factor = 10 ** currencyInfo(currency).minorDigits;
  return minor / factor;
}

/** Checked addition: throws RangeError when the result would leave the safe range. */
export function add(a: Minor, b: Minor): Minor {
  const result = a + b;
  if (!Number.isSafeInteger(result)) throw new RangeError(`money overflow: ${a} + ${b}`);
  return result;
}

/** Checked subtraction: throws RangeError when the result would leave the safe range. */
export function sub(a: Minor, b: Minor): Minor {
  const result = a - b;
  if (!Number.isSafeInteger(result)) throw new RangeError(`money overflow: ${a} - ${b}`);
  return result;
}

/** Checked sum: throws RangeError as soon as the running total is no longer exact. */
export function sum(values: Iterable<Minor>): Minor {
  let total = 0;
  for (const v of values) {
    total += v;
    if (!Number.isSafeInteger(total)) throw new RangeError("money overflow while summing");
  }
  return total;
}

/** Apply a ratio (0.185 = 18.5%) and round half away from zero. */
export function applyRate(value: Minor, rate: number): Minor {
  const scaled = value * rate;
  const rounded = scaled >= 0 ? Math.round(scaled) : -Math.round(-scaled);
  if (!Number.isSafeInteger(rounded)) throw new RangeError(`money overflow: ${value} × ${rate}`);
  return rounded;
}

/** Percentage as a number with one decimal (never NaN: denominators of zero yield 0). */
export function percent(part: Minor, whole: Minor): number {
  if (whole === 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

/**
 * Exact decomposition of a positive finite IEEE-754 double into
 * mantissa × 2^exponent, where mantissa is a positive integer of at most 53
 * bits. This is the number the caller actually passed — every finite double is
 * an exact binary rational — so allocation can honour the weight exactly
 * instead of a decimal approximation of it.
 */
function positiveDoubleToRatio(w: number): { mantissa: bigint; exponent: number } {
  // Bit layout: 1 sign bit, 11 biased exponent bits, 52 fraction bits.
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, w);
  const high = view.getUint32(0);
  const low = view.getUint32(4);
  const fraction = BigInt(high & 0xfffff) * 2n ** 32n + BigInt(low);
  const biasedExponent = (high >>> 20) & 0x7ff;
  if (biasedExponent === 0) {
    // Subnormal: value = fraction × 2^-1074 (no implicit leading bit).
    return { mantissa: fraction, exponent: -1074 };
  }
  // Normal: value = (2^52 + fraction) × 2^(biasedExponent - 1023 - 52).
  return { mantissa: fraction + 2n ** 52n, exponent: biasedExponent - 1023 - 52 };
}

/**
 * Split `total` by weights using the largest-remainder method so the parts add
 * up to exactly `total`. Used by split transactions and budget allocations.
 *
 * Every step runs in exact integer arithmetic on BigInt:
 * 1. Each positive finite weight is decomposed into its exact IEEE-754 binary
 *    rational (mantissa × 2^exponent, at most 53 bits). Weights are honoured
 *    at their exact stored values — e.g. the weight `0.1` means the double
 *    0.1000000000000000055511151231257827…, not the decimal 1/10.
 * 2. All weights are scaled onto one integer grid by multiplying by
 *    2^(-smallest exponent), which turns every positive weight into an exact
 *    positive integer. A positive weight can never be rounded away: the
 *    previous 10^15 relative grid silently zeroed weights with relative
 *    magnitude below ~5e-16, handing their share to the larger weights.
 * 3. Floor and remainder of abs(total) × weight / Σweights are computed with
 *    BigInt division/modulo, which is exact for any safe-integer total. The
 *    largest-remainder distribution is deterministic (ties break by index).
 *
 * Non-finite, zero and negative weights are treated as zero, as before, and a
 * final guard refuses any part outside the safe-integer range.
 */
export function allocate(total: Minor, weights: number[]): Minor[] {
  if (!Number.isSafeInteger(total)) throw new RangeError(`money overflow: allocate total ${total}`);
  const clean = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const positives = clean.filter((w) => w > 0);
  if (positives.length === 0 || total === 0) return clean.map(() => 0);

  const sign = total < 0 ? -1n : 1n;
  const absTotal = BigInt(Math.abs(total));

  const ratios = clean.map((w) => (w > 0 ? positiveDoubleToRatio(w) : null));
  const minExponent = Math.min(...ratios.filter((r) => r !== null).map((r) => r!.exponent));
  const scaled = ratios.map((r) => (r !== null ? r.mantissa * 2n ** BigInt(r.exponent - minExponent) : 0n));
  // At least one positive weight means the sum is a positive integer, so the
  // division below is exact by construction (and BigInt division by zero
  // would throw loudly rather than return a wrong part).
  const weightSum = scaled.reduce((a, b) => a + b, 0n);

  const floors = scaled.map((n) => (absTotal * n) / weightSum);
  let remainder = Number(absTotal - floors.reduce((a, b) => a + b, 0n));
  const fracs = scaled
    .map((n, i) => ({ i, frac: (absTotal * n) % weightSum }))
    .sort((a, b) => (a.frac > b.frac ? -1 : a.frac < b.frac ? 1 : a.i - b.i));
  for (const { i } of fracs) {
    if (remainder <= 0) break;
    floors[i]! += 1n;
    remainder -= 1;
  }
  return floors.map((floor) => {
    const value = Number(sign * floor);
    if (!Number.isSafeInteger(value)) throw new RangeError("money overflow while allocating");
    return value;
  });
}

/**
 * Checked multiply by a small ratio, rounding half away from zero. Used where
 * a monetary value is scaled by a non-integer factor (averages, per-month
 * conversions). Refuses results outside the safe-integer range instead of
 * returning a value that silently lost paise.
 */
export function mulRatioChecked(value: Minor, factor: number): Minor {
  if (!Number.isSafeInteger(value)) throw new RangeError(`money overflow: ${value} × ${factor}`);
  if (!Number.isFinite(factor)) throw new RangeError(`money overflow: ${value} × ${factor}`);
  const product = value * factor;
  const rounded = product >= 0 ? Math.round(product) : -Math.round(-product);
  if (!Number.isSafeInteger(rounded)) throw new RangeError(`money overflow: ${value} × ${factor}`);
  return rounded;
}

/* ------------------------------------------------------------------ */
/* Formatting                                                         */
/* ------------------------------------------------------------------ */

const symbol = (currency: CurrencyCode): string => currencyInfo(currency).symbol;

const intlCache = new Map<string, Intl.NumberFormat>();

function intlFormat(currency: CurrencyCode, opts: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${currency}:${JSON.stringify(opts)}`;
  let fmt = intlCache.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat("en-IN", { ...opts, currency });
    intlCache.set(key, fmt);
  }
  return fmt;
}

/** ₹1,23,456.50 — Indian digit grouping, sign always explicit for negatives. */
export function formatMoney(minor: Minor, currency: CurrencyCode = "INR", opts: { hideDecimals?: boolean; sign?: boolean } = {}): string {
  const digits = currencyInfo(currency).minorDigits;
  const abs = Math.abs(minor);
  const major = abs / 10 ** digits;
  const whole = Math.floor(major);
  const frac = Math.round((major - whole) * 10 ** digits);
  let wholePart: string;
  if (digits === 0) {
    wholePart = Math.round(major).toLocaleString("en-IN");
  } else {
    wholePart = whole.toLocaleString("en-IN");
  }
  let text = wholePart;
  if (digits > 0 && !(opts.hideDecimals && frac === 0)) {
    text += "." + String(frac).padStart(digits, "0");
  }
  const signStr = minor < 0 ? "−" : opts.sign && minor > 0 ? "+" : "";
  return `${signStr}${symbol(currency)}${text}`;
}

/** ₹1.2 L / ₹3.4 Cr — Indian compact notation for lakhs and crores. */
export function formatCompact(minor: Minor, currency: CurrencyCode = "INR", opts: { sign?: boolean } = {}): string {
  const digits = currencyInfo(currency).minorDigits;
  const major = Math.abs(minor) / 10 ** digits;
  const signStr = minor < 0 ? "−" : opts.sign && minor > 0 ? "+" : "";
  const s = symbol(currency);
  const one = (value: number, suffix: string): string => {
    const rounded = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
    return `${signStr}${s}${rounded.toLocaleString("en-IN", { maximumFractionDigits: 1 })} ${suffix}`;
  };
  if (major >= 1e7) return one(major / 1e7, "Cr");
  if (major >= 1e5) return one(major / 1e5, "L");
  if (major >= 1e3) return one(major / 1e3, "K");
  return formatMoney(minor, currency, { hideDecimals: true, sign: opts.sign });
}

/** Format a rate given as a 0–1 fraction or a percentage number. */
export function formatPercent(value: number, fractionInput = false): string {
  const pct = fractionInput ? value * 100 : value;
  return `${Math.round(pct * 10) / 10}%`;
}
