import { majorToMinor } from "@/lib/finance/money";
import { parseDatePhrase, resolveDateExpr } from "@/lib/transactions/interpreter/resolve";
import type { Extraction } from "@/lib/transactions/interpreter/types";
import { BENCHMARK_TODAY, GROUP_LABELS, type BenchmarkRow, type Group } from "./dataset";

/**
 * Deterministic scorer shared by the in-browser Model Lab and the Node
 * benchmark runner. Every field is compared against the hand-labelled
 * expectation; fields the label leaves `null` are not scored.
 */

export interface RowScore {
  id: string;
  group: Group;
  /** The parser produced a usable, schema-valid interpretation. */
  valid: boolean;
  expectsQuestion: boolean;
  typeOk: boolean;
  amountOk: boolean | null;
  categoryOk: boolean | null;
  dateOk: boolean | null;
  merchantOk: boolean | null;
  paymentOk: boolean | null;
  recurringOk: boolean | null;
  ambiguityOk: boolean;
  ambiguityFalseAlarm: boolean;
  latencyMs: number | null;
  outputTokens: number | null;
  /** Measured as the first generation after the model loaded, so it includes one-time allocation work. */
  cold: boolean;
  raw: string | null;
}

function includes(haystack: string | null | undefined, needle: string | null): boolean | null {
  if (!needle) return null;
  if (!haystack) return false;
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

function ratio(values: Array<boolean | null>): number | null {
  const scored = values.filter((v): v is boolean => v !== null);
  return scored.length === 0 ? null : scored.filter(Boolean).length / scored.length;
}

export function scoreRow(
  row: BenchmarkRow,
  extraction: Extraction | null,
  valid: boolean,
  meta: Partial<Pick<RowScore, "latencyMs" | "outputTokens" | "raw" | "cold">> = {}
): RowScore {
  const expected = row.expected;
  const base = {
    id: row.id,
    group: row.group,
    valid,
    latencyMs: meta.latencyMs ?? null,
    outputTokens: meta.outputTokens ?? null,
    cold: meta.cold ?? false,
    raw: meta.raw ?? null
  };

  if (expected.ambiguous) {
    // An ambiguous input is handled correctly only when the parser asks
    // instead of inventing a record.
    const asked = !valid || !extraction || extraction.ambiguous;
    return {
      ...base,
      expectsQuestion: true,
      typeOk: asked,
      amountOk: asked,
      categoryOk: null,
      dateOk: null,
      merchantOk: null,
      paymentOk: null,
      recurringOk: null,
      ambiguityOk: asked,
      ambiguityFalseAlarm: false
    };
  }

  const resolvedExpected = resolveDateExpr(parseDatePhrase(expected.date) ?? { kind: "today" }, BENCHMARK_TODAY);
  const resolvedActual = extraction ? resolveDateExpr(extraction.dateExpr, BENCHMARK_TODAY) : null;
  const merchantFromMerchant = includes(extraction?.merchant, expected.merchant);
  const merchantOk = merchantFromMerchant === true ? true : includes(extraction?.description, expected.merchant);

  return {
    ...base,
    expectsQuestion: false,
    typeOk: !!extraction && extraction.type === expected.type,
    amountOk: expected.amount === null ? null : !!extraction && extraction.amountMinor === majorToMinor(expected.amount),
    categoryOk: expected.category ? !!extraction && extraction.categoryId === expected.category : null,
    dateOk: !!extraction && resolvedActual === resolvedExpected,
    merchantOk,
    paymentOk: includes(extraction?.paymentHint, expected.payment),
    recurringOk: expected.recurring ? !!extraction && extraction.recurringHint === expected.recurring : null,
    ambiguityOk: !extraction || !extraction.ambiguous,
    ambiguityFalseAlarm: !!extraction && extraction.ambiguous
  };
}

export interface Aggregate {
  n: number;
  jsonValidity: number | null;
  typeAccuracy: number | null;
  amountAccuracy: number | null;
  categoryAccuracy: number | null;
  dateAccuracy: number | null;
  merchantAccuracy: number | null;
  paymentAccuracy: number | null;
  recurringAccuracy: number | null;
  /** Share of ambiguous inputs for which the parser asked a question. */
  ambiguityHandling: number | null;
  /** Share of clear inputs wrongly flagged as ambiguous. */
  falseAlarmRate: number | null;
  /** Type and amount both correct (and category when labelled) on clear inputs. */
  exactRecordRate: number | null;
  latencyMs: { mean: number; p50: number; p95: number; max: number } | null;
  /** Latency of rows measured in a warm process, which is the figure to compare. */
  warmLatencyMs: { mean: number; p50: number; p95: number; max: number } | null;
  /** Rows measured as the first generation after the model loaded, reported apart because they include start-up work. */
  coldRows: number;
  coldLatencyMs: { mean: number; p50: number; p95: number; max: number } | null;
  tokensPerSecond: number | null;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

function latencyStats(sorted: number[]): Aggregate["warmLatencyMs"] {
  if (sorted.length === 0) return null;
  const total = sorted.reduce((a, b) => a + b, 0);
  return {
    mean: Math.round(total / sorted.length),
    p50: Math.round(quantile(sorted, 0.5)),
    p95: Math.round(quantile(sorted, 0.95)),
    max: sorted[sorted.length - 1]!
  };
}

export function aggregate(scores: RowScore[]): Aggregate {
  const clear = scores.filter((s) => !s.expectsQuestion);
  const questions = scores.filter((s) => s.expectsQuestion);
  const warmRows = scores.filter((s) => !s.cold);
  const latencies = warmRows
    .map((s) => s.latencyMs)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const coldLatencies = scores
    .filter((s) => s.cold)
    .map((s) => s.latencyMs)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const tokenTotal = warmRows.reduce((acc, s) => acc + (s.outputTokens ?? 0), 0);
  const latencyTotal = latencies.reduce((a, b) => a + b, 0);
  const warm = latencyStats(latencies);
  const exact = clear.filter((s) => s.valid && s.typeOk && (s.amountOk ?? true) && (s.categoryOk ?? true) && !s.ambiguityFalseAlarm).length;

  return {
    n: scores.length,
    jsonValidity: ratio(scores.map((s) => s.valid)),
    typeAccuracy: ratio(clear.map((s) => s.typeOk)),
    amountAccuracy: ratio(scores.map((s) => s.amountOk)),
    categoryAccuracy: ratio(scores.map((s) => s.categoryOk)),
    dateAccuracy: ratio(clear.map((s) => s.dateOk)),
    merchantAccuracy: ratio(scores.map((s) => s.merchantOk)),
    paymentAccuracy: ratio(scores.map((s) => s.paymentOk)),
    recurringAccuracy: ratio(scores.map((s) => s.recurringOk)),
    ambiguityHandling: ratio(questions.map((s) => s.ambiguityOk)),
    falseAlarmRate: clear.length ? clear.filter((s) => s.ambiguityFalseAlarm).length / clear.length : null,
    exactRecordRate: clear.length ? exact / clear.length : null,
    // Same distribution as `warmLatencyMs`; kept so existing readers keep working.
    latencyMs: warm,
    warmLatencyMs: warm,
    coldRows: scores.filter((s) => s.cold).length,
    coldLatencyMs: latencyStats(coldLatencies),
    tokensPerSecond: latencyTotal > 0 ? Math.round((tokenTotal / (latencyTotal / 1000)) * 100) / 100 : null
  };
}

export function aggregateByGroup(scores: RowScore[]): Array<{ group: Group; label: string; stats: Aggregate }> {
  return (Object.keys(GROUP_LABELS) as Group[]).map((group) => ({
    group,
    label: GROUP_LABELS[group],
    stats: aggregate(scores.filter((s) => s.group === group))
  }));
}
