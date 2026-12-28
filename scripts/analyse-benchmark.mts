/**
 * Model Lab analysis: aggregates the per-row measurements written by
 * scripts/run-benchmark.mts into one summary. Nothing is estimated: a model
 * appears with exactly the rows that were measured, and the number of rows is
 * part of every figure.
 *
 *   node --import tsx scripts/analyse-benchmark.mts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { BENCHMARK_ROWS, BENCHMARK_TODAY } from "../src/lib/ai/benchmark/dataset";
import { aggregate, aggregateByGroup, scoreRow, type RowScore } from "../src/lib/ai/benchmark/scoring";
import { parseWithRules } from "../src/lib/transactions/interpreter/rules";
import { fromLlmOutput, mergeExtractions, parseLlmExtraction } from "../src/lib/ai/extraction/llm";
import type { Extraction } from "../src/lib/transactions/interpreter/types";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const rawDir = join(root, "benchmark-results", "raw");
const outDir = join(root, "download", "data");
mkdirSync(outDir, { recursive: true });

const MODEL_LABELS: Record<string, string> = {
  smol: "SmolLM2-360M-Instruct (q4f16)",
  gemma: "Gemma 3 1B (q4f16)",
  qwen: "Qwen3-0.6B (q4f16)"
};

// Every second dataset row, the same sample the runner uses with --stride=2.
const rows = BENCHMARK_ROWS.filter((_, i) => i % 2 === 0);
const rulesFor = (input: string) => parseWithRules(input, { today: BENCHMARK_TODAY, accounts: [] });
const exact = (s: RowScore) => s.expectsQuestion ? s.ambiguityOk : s.valid && s.typeOk && (s.amountOk ?? true) && (s.categoryOk ?? true) && !s.ambiguityFalseAlarm;
const round = (value: unknown): unknown => {
  if (typeof value === "number") return Math.round(value * 1000) / 1000;
  if (Array.isArray(value)) return value.map(round);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, round(v)]));
  return value;
};

const csv: string[] = ["model,row,group,measured_as,valid_json,type_ok,amount_ok,category_ok,date_ok,exact,latency_ms,output_tokens"];
const models: Record<string, unknown> = {};

function addRows(model: string, scores: RowScore[], measuredAs: "warm" | "cold" | "not_applicable") {
  for (const s of scores) {
    csv.push([model, s.id, s.group, s.cold ? "cold" : measuredAs, s.valid, s.typeOk, s.amountOk ?? "", s.categoryOk ?? "", s.dateOk ?? "", exact(s), s.latencyMs ?? "", s.outputTokens ?? ""].join(","));
  }
}

const rulesScores = rows.map((row) => scoreRow(row, rulesFor(row.input), true));
models.rules = {
  label: "Deterministic rules (no AI)",
  rowsMeasured: rulesScores.length,
  rowsInSample: rows.length,
  complete: true,
  aggregate: round(aggregate(rulesScores)),
  byGroup: round(aggregateByGroup(rulesScores))
};
addRows("rules", rulesScores, "not_applicable");

for (const key of Object.keys(MODEL_LABELS)) {
  const file = join(rawDir, `${key}-q4f16.progress.jsonl`);
  if (!existsSync(file)) {
    models[key] = { label: MODEL_LABELS[key], rowsMeasured: 0, rowsInSample: rows.length, complete: false, note: "No rows were measured for this model." };
    continue;
  }
  const progress = new Map<string, { latencyMs: number; tokens: number; text: string; cold?: boolean }>();
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const entry = JSON.parse(line) as { id: string; latencyMs: number; tokens: number; text: string; cold?: boolean };
    progress.set(entry.id, entry);
  }
  const measured = rows.filter((row) => progress.has(row.id));
  const extractions: Array<Extraction | null> = [];
  const scores = measured.map((row) => {
    const p = progress.get(row.id)!;
    const parsed = parseLlmExtraction(p.text);
    const extraction = parsed ? fromLlmOutput(parsed, { today: BENCHMARK_TODAY }) : null;
    extractions.push(extraction);
    return scoreRow(row, extraction, !!parsed, { latencyMs: p.latencyMs, outputTokens: p.tokens, cold: !!p.cold });
  });
  // Hybrid: the deterministic parser supplies facts, the model fills the rest.
  const hybridScores = measured.map((row, i) => scoreRow(row, mergeExtractions(rulesFor(row.input), extractions[i] ?? null), true));
  const coldRows = scores.filter((s) => s.cold).length;
  models[key] = {
    label: MODEL_LABELS[key],
    rowsMeasured: measured.length,
    rowsInSample: rows.length,
    complete: measured.length === rows.length,
    warmRows: measured.length - coldRows,
    coldRows,
    aggregate: round(aggregate(scores)),
    hybridAggregate: round(aggregate(hybridScores)),
    byGroup: round(aggregateByGroup(scores))
  };
  addRows(key, scores, "warm");
}

const summary = {
  generatedAt: new Date().toISOString(),
  datasetSize: BENCHMARK_ROWS.length,
  rowsInSample: rows.length,
  sampling: "Every second dataset row (index 0, 2, 4, ...); the same rows for every model.",
  host: "Shared Linux CPU sandbox, ONNX Runtime WebAssembly, 2 threads, no WebGPU",
  reading: "Accuracy figures cover every measured row. Warm latency covers rows measured in a process that had already generated text; cold rows are the first generation after the model loaded and are listed separately.",
  models
};
writeFileSync(join(outDir, "benchmark-summary.json"), JSON.stringify(summary, null, 2));
writeFileSync(join(outDir, "benchmark-rows.csv"), csv.join("\n") + "\n");
console.log(JSON.stringify(summary, null, 2));
