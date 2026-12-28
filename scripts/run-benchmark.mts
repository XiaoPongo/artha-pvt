/**
 * Model Lab benchmark runner (Node).
 *
 * Runs the candidate models with Transformers.js (ONNX Runtime, CPU) against
 * the shared labelled dataset and writes measured results as JSON. Nothing is
 * simulated: every latency, token count and accuracy figure comes from an
 * actual generation on the machine that ran the script.
 *
 *   npx tsx scripts/run-benchmark.mts --rules
 *   npx tsx scripts/run-benchmark.mts --model=smol
 *   npx tsx scripts/run-benchmark.mts --model=qwen --dtype=q4f16 --threads=2
 *   npx tsx scripts/run-benchmark.mts --model=gemma --stride=3 --resume
 *
 * `--resume` continues an interrupted run from the per-row progress file.
 */
import { mkdirSync, writeFileSync, appendFileSync, existsSync, statSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
process.env.HF_HUB_CACHE ??= join(here, "..", ".model-cache");

import { BENCHMARK_ACCOUNTS, BENCHMARK_ROWS, BENCHMARK_TODAY } from "../src/lib/ai/benchmark/dataset";
import { aggregate, aggregateByGroup, scoreRow } from "../src/lib/ai/benchmark/scoring";
import { parseWithRules } from "../src/lib/transactions/interpreter/rules";
import { buildExtractionMessages, fromLlmOutput, mergeExtractions, parseLlmExtraction } from "../src/lib/ai/extraction/llm";
import { fromDateKey } from "../src/lib/utils/date";

type ModelKey = "qwen" | "smol" | "gemma";

const MODELS: Record<ModelKey, { repo: string; label: string; params: string; noThink: boolean }> = {
  qwen: { repo: "onnx-community/Qwen3-0.6B-ONNX", label: "Qwen3-0.6B", params: "0.6B", noThink: true },
  smol: { repo: "HuggingFaceTB/SmolLM2-360M-Instruct", label: "SmolLM2-360M-Instruct", params: "360M", noThink: false },
  gemma: { repo: "onnx-community/gemma-3-1b-it-ONNX", label: "Gemma 3 1B", params: "1B", noThink: false }
};

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k!, v ?? "true"];
  })
);
const modelKey = args.model as ModelKey | undefined;
const dtype = (args.dtype as string) ?? "q4f16";
const threads = Number(args.threads ?? 2);
const maxNew = Number(args.maxNew ?? 96);
const limit = args.limit ? Number(args.limit) : BENCHMARK_ROWS.length;
const stride = args.stride ? Number(args.stride) : 1;
// The WebAssembly heap never shrinks and grows slowly across generations, so a
// long run is split into fresh processes that resume from the progress file.
const chunk = args.chunk ? Number(args.chunk) : Infinity;
// A model whose second generation does not fit in this host's memory is measured
// one row per process instead: every row is then the first generation after the
// model loaded. Such rows are flagged `cold`, because their latency includes
// one-time allocation work, and are kept out of the warm latency figures.
const cold = args.cold === "true";
// The WebAssembly runtime's memory arena only grows; switching it off keeps the
// larger models inside this sandbox's memory. `--arena=on` restores the default.
const memoryArena = args.arena === "on";

const outDir = join(here, "..", "benchmark-results", "raw");
mkdirSync(outDir, { recursive: true });

const hardware = `${os.cpus()[0]?.model ?? "unknown"} x${os.cpus().length}, ${Math.round(os.totalmem() / 1048576)} MB RAM`;

function dirSize(path: string): number {
  if (!existsSync(path)) return 0;
  let total = 0;
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const p = join(path, entry.name);
    total += entry.isDirectory() ? dirSize(p) : statSync(p).size;
  }
  return total;
}

function pickRows() {
  const rows = stride > 1 ? BENCHMARK_ROWS.filter((_, i) => i % stride === 0) : BENCHMARK_ROWS.slice();
  return rows.slice(0, limit);
}

const pct = (v: number | null): string => (v === null ? "n/a" : `${Math.round(v * 100)}%`);

interface RunMeta {
  model: string;
  params: string;
  runtime: string;
  device: string;
  dtype: string;
  threads: number;
  hardware: string;
  node: string;
  startedAt: string;
  finishedAt: string;
  datasetSize: number;
  rowsRun: number;
  rowsSampled: boolean;
  maxNewTokens: number;
  promptTokens: number | null;
  memoryArena: boolean;
  coldStartMs: number | null;
  warmupMs: number | null;
  /** Prompt processing plus one decode step, median of three; null when not measured. */
  prefillMs: number | null;
  /** Fresh processes the run was split into. */
  chunks: number;
  /** Rows measured as the first generation after the model loaded (see `--cold`). */
  coldRows: number;
  rssAfterLoadMb: number | null;
  peakRssMb: number | null;
  modelBytesOnDisk: number | null;
  limitations: string[];
}

/* ----------------------------- rules baseline ----------------------------- */
if (args.rules) {
  const startedAt = new Date().toISOString();
  const scores = pickRows().map((row) => {
    const t = performance.now();
    const extraction = parseWithRules(row.input, { today: BENCHMARK_TODAY, accounts: [] });
    return scoreRow(row, extraction, true, { latencyMs: Math.round((performance.now() - t) * 1000) / 1000 });
  });
  const meta: RunMeta = {
    model: "Deterministic rules",
    params: "n/a",
    runtime: "src/lib/transactions/interpreter/rules.ts",
    device: "cpu",
    dtype: "n/a",
    threads: 0,
    hardware,
    node: process.version,
    startedAt,
    finishedAt: new Date().toISOString(),
    datasetSize: BENCHMARK_ROWS.length,
    rowsRun: scores.length,
    rowsSampled: scores.length < BENCHMARK_ROWS.length,
    maxNewTokens: 0,
    promptTokens: null,
    memoryArena: false,
    coldStartMs: 0,
    warmupMs: 0,
    prefillMs: null,
    chunks: 1,
    coldRows: 0,
    rssAfterLoadMb: null,
    peakRssMb: Math.round(process.memoryUsage().rss / 1048576),
    modelBytesOnDisk: 0,
    limitations: ["Rules are a no-AI baseline; they never download or run a model."]
  };
  const file = join(outDir, "rules.json");
  writeFileSync(file, JSON.stringify({ meta, aggregate: aggregate(scores), byGroup: aggregateByGroup(scores), scores }, null, 2));
  console.log(`Wrote ${file}`);
  console.log(JSON.stringify(aggregate(scores), null, 2));
  process.exit(0);
}

if (!modelKey || !MODELS[modelKey]) {
  console.error("Usage: --model=qwen|smol|gemma [--dtype=q4f16] [--threads=2] [--limit=N] [--stride=N] [--maxNew=96] [--chunk=N] [--resume] | --rules");
  process.exit(1);
}

const model = MODELS[modelKey];
const weekday = fromDateKey(BENCHMARK_TODAY).toLocaleDateString("en-IN", { weekday: "long" });
const rows = pickRows();
const outFile = join(outDir, `${modelKey}-${dtype}.json`);
const jsonlFile = outFile.replace(/\.json$/, ".jsonl");
// Full per-row outputs so an interrupted run can continue without redoing rows.
const progressFile = outFile.replace(/\.json$/, ".progress.jsonl");
const bootFile = outFile.replace(/\.json$/, ".boot.json");
// One start-up record per process in `--cold` mode.
const coldFile = outFile.replace(/\.json$/, ".cold.jsonl");

interface ProgressRow {
  id: string;
  latencyMs: number;
  tokens: number;
  ttftMs: number | null;
  text: string;
  cold?: boolean;
}

const done = new Map<string, ProgressRow>();
if (args.resume && existsSync(progressFile)) {
  for (const line of readFileSync(progressFile, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const entry = JSON.parse(line) as ProgressRow;
    done.set(entry.id, entry);
  }
  console.log(`[${model.label}] resuming: ${done.size} of ${rows.length} rows already measured`);
} else {
  rmSync(progressFile, { force: true });
  rmSync(bootFile, { force: true });
  rmSync(coldFile, { force: true });
  rmSync(jsonlFile, { force: true });
}
const pending = rows.filter((row) => !done.has(row.id));

console.log(`[${model.label}] dtype=${dtype} threads=${threads} rows=${rows.length} maxNew=${maxNew}`);
console.log(`[${model.label}] hardware: ${hardware}`);

const transformers = (await import("@huggingface/transformers")) as any;
const env = transformers.env as Record<string, any>;
env.backends.onnx.wasm.proxy = false;
if (threads > 0) env.backends.onnx.wasm.numThreads = threads;
env.backends.onnx.wasm.debug = false;

let peakRss = 0;
const sampleRss = () => {
  peakRss = Math.max(peakRss, process.memoryUsage().rss);
};
/** The kernel's own high-water mark, which also sees peaks between JS samples. */
const highWaterMb = (): number | null => {
  try {
    const match = /VmHWM:\s+(\d+) kB/.exec(readFileSync("/proc/self/status", "utf8"));
    return match ? Math.round(Number(match[1]) / 1024) : null;
  } catch {
    return null;
  }
};
const peakMb = (): number => Math.max(Math.round(peakRss / 1048576), highWaterMb() ?? 0);

const pipelineOptions: Record<string, unknown> = { dtype, device: "cpu" };
if (!memoryArena) pipelineOptions.session_options = { enableCpuMemArena: false, enableMemPattern: false };
const t0 = performance.now();
const generator = await transformers.pipeline("text-generation", model.repo, pipelineOptions);
// The runtime keeps the downloaded model file in JavaScript memory until it is
// collected. Freeing it now leaves that room for inference. Browsers collect on
// their own schedule, so their peak can sit between these two figures.
const rssBeforeGcMb = Math.round(process.memoryUsage().rss / 1048576);
(globalThis as { gc?: () => void }).gc?.();
console.log(`[${model.label}] RSS after load ${rssBeforeGcMb} MB, ${Math.round(process.memoryUsage().rss / 1048576)} MB after freeing file buffers`);
sampleRss();
const rssAfterLoad = process.memoryUsage().rss;
const coldStartMs = Math.round(performance.now() - t0);
console.log(`[${model.label}] loaded in ${coldStartMs} ms, RSS ${Math.round(rssAfterLoad / 1048576)} MB`);

const tokenizer = generator.tokenizer;
const messagesFor = (text: string) => buildExtractionMessages(text, { today: BENCHMARK_TODAY, weekday, accounts: BENCHMARK_ACCOUNTS, noThink: model.noThink });

interface Generation {
  text: string;
  tokens: number;
  ttftMs: number | null;
}

function renderPrompt(messages: unknown[]): string {
  // transformers.js v4 does not template a message array passed to the
  // generator, so the chat template is applied explicitly.
  const extra: Record<string, unknown> = model.noThink ? { enable_thinking: false } : {};
  return tokenizer.apply_chat_template(messages, { tokenize: false, add_generation_prompt: true, ...extra }) as string;
}

async function generate(messages: unknown[]): Promise<Generation> {
  const prompt = renderPrompt(messages);
  let first: number | null = null;
  let count = 0;
  const started = performance.now();
  let out: any;
  try {
    const streamer = new transformers.TextStreamer(tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: () => {
        if (first === null) first = performance.now() - started;
        count += 1;
      }
    });
    out = await generator(prompt, { max_new_tokens: maxNew, do_sample: false, temperature: 1.0, return_full_text: false, streamer });
  } catch (err) {
    // Older runtimes may not accept a streamer; fall back to a plain call.
    out = await generator(prompt, { max_new_tokens: maxNew, do_sample: false, temperature: 1.0, return_full_text: false });
  }
  const text: string = Array.isArray(out) ? out[0]?.generated_text ?? "" : out?.generated_text ?? "";
  const visible = typeof text === "string" ? text : JSON.stringify(text);
  // The streamer callback fires per decoded chunk, not per token, so the reply
  // is tokenised again for an exact count of generated tokens.
  const answer = visible.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const visibleTokens = Number(tokenizer(answer).input_ids.dims.at(-1) ?? 0);
  const tokens = Math.max(count, visibleTokens);
  return { text: visible, tokens, ttftMs: first === null ? null : Math.round(first) };
}

async function countPromptTokens(text: string): Promise<number> {
  return Number(tokenizer(renderPrompt(messagesFor(text))).input_ids.dims.at(-1) ?? 0);
}

// Warm-up: the first inference compiles kernels and allocates cache. The boot
// measurements are kept in the boot file so resumed chunks do not repeat them.
// Time to first token cannot be read from the text streamer: it holds text back
// until a word boundary, and a JSON reply often has no space at all. Prompt
// processing is therefore timed directly with one-token generations.
interface BootInfo {
  coldStartMs: number;
  warmupMs: number;
  /** Median of three one-token generations on the production prompt: prompt processing plus one decode step. */
  prefillMs: number | null;
  rssAfterLoadMb: number;
  peakRssMb: number;
  startedAt: string;
  promptTokens: number | null;
  /** Processes that took part in the run. */
  chunks: number;
}

let warm: Generation = { text: "", tokens: 0, ttftMs: null };
let warmupMs = 0;
let startedAt = new Date().toISOString();
let promptTokens: number | null = null;
let prefillMs: number | null = null;
let chunks = 1;
const previousBoot = existsSync(bootFile) ? (JSON.parse(readFileSync(bootFile, "utf8")) as Partial<BootInfo>) : null;
const bootRecord = (): BootInfo => ({ coldStartMs, warmupMs, prefillMs, rssAfterLoadMb: Math.round(rssAfterLoad / 1048576), peakRssMb: peakMb(), startedAt, promptTokens, chunks });
if (cold) {
  // Nothing is warmed up: the single measured row is the first generation.
} else if (previousBoot) {
  peakRss = (previousBoot.peakRssMb ?? 0) * 1048576;
  warmupMs = previousBoot.warmupMs ?? 0;
  startedAt = previousBoot.startedAt ?? startedAt;
  promptTokens = previousBoot.promptTokens ?? null;
  prefillMs = previousBoot.prefillMs ?? null;
  chunks = (previousBoot.chunks ?? 1) + 1;
  // Every chunk starts warm, so its first measured row is not slower than the rest.
  await generate(messagesFor("Spent 120 on a bus ticket."));
  console.log(`[${model.label}] chunk ${chunks}: warmed up without recording`);
} else {
  const warmStarted = performance.now();
  promptTokens = await countPromptTokens("Spent 120 on a bus ticket.");
  warm = await generate(messagesFor("Spent 120 on a bus ticket."));
  sampleRss();
  warmupMs = Math.round(performance.now() - warmStarted);
  console.log(`[${model.label}] warm-up ${warmupMs} ms, ${warm.tokens} tokens`);
  const samples: number[] = [];
  for (let i = 0; i < 3; i += 1) {
    const started = performance.now();
    await generator(renderPrompt(messagesFor("Spent 120 on a bus ticket.")), { max_new_tokens: 1, do_sample: false, return_full_text: false });
    samples.push(Math.round(performance.now() - started));
  }
  samples.sort((a, b) => a - b);
  prefillMs = samples[1] ?? null;
  console.log(`[${model.label}] prompt processing + 1 token: ${samples.join(" / ")} ms (median reported)`);
}
if (!cold) writeFileSync(bootFile, JSON.stringify(bootRecord()));

if (!existsSync(jsonlFile)) {
  appendFileSync(jsonlFile, JSON.stringify({ type: "start", model: model.label, dtype, rows: rows.length, startedAt, cold }) + "\n");
}

for (const row of pending.slice(0, cold ? 1 : chunk)) {
  const t = performance.now();
  let gen: Generation;
  try {
    gen = await generate(messagesFor(row.input));
  } catch (err) {
    gen = { text: `ERROR: ${(err as Error).message}`, tokens: 0, ttftMs: null };
  }
  const latencyMs = Math.round(performance.now() - t);
  sampleRss();
  const progress: ProgressRow = { id: row.id, latencyMs, tokens: gen.tokens, ttftMs: gen.ttftMs, text: gen.text, cold: cold || undefined };
  done.set(row.id, progress);
  appendFileSync(progressFile, JSON.stringify(progress) + "\n");
  appendFileSync(jsonlFile, JSON.stringify({ id: row.id, latencyMs, cold: cold || undefined, valid: !!parseLlmExtraction(gen.text), tokens: gen.tokens, ttftMs: gen.ttftMs, text: gen.text.slice(0, 240) }) + "\n");
  if (done.size % 10 === 0 || done.size === rows.length) {
    const agg = aggregate(
      rows
        .filter((r) => done.has(r.id))
        .map((r) => {
          const p = done.get(r.id)!;
          const parsed = parseLlmExtraction(p.text);
          return scoreRow(r, parsed ? fromLlmOutput(parsed, { today: BENCHMARK_TODAY }) : null, !!parsed, { latencyMs: p.latencyMs, outputTokens: p.tokens, cold: !!p.cold });
        })
    );
    console.log(
      `[${model.label}] ${done.size}/${rows.length} valid=${pct(agg.jsonValidity)} type=${pct(agg.typeAccuracy)} amount=${pct(agg.amountAccuracy)} category=${pct(agg.categoryAccuracy)} date=${pct(agg.dateAccuracy)} exact=${pct(agg.exactRecordRate)} warm p50=${agg.warmLatencyMs?.p50 ?? "n/a"}ms cold p50=${agg.coldLatencyMs?.p50 ?? "n/a"}ms tps=${agg.tokensPerSecond}`
    );
    writeFileSync(outFile, JSON.stringify({ partial: true, done: done.size, of: rows.length, aggregate: agg }, null, 2));
  }
}

// Start-up figures of this process; one line per process in `--cold` mode.
const coldRecord = async () => ({ coldStartMs, rssAfterLoadMb: Math.round(rssAfterLoad / 1048576), peakRssMb: peakMb(), promptTokens: await countPromptTokens("Spent 120 on a bus ticket.") });
if (cold) appendFileSync(coldFile, JSON.stringify(await coldRecord()) + "\n");

if (done.size < rows.length) {
  if (!cold) writeFileSync(bootFile, JSON.stringify(bootRecord()));
  console.log(`[${model.label}] chunk finished at ${done.size}/${rows.length}; start again with --resume to continue`);
  process.exit(2);
}

// Scores follow dataset order so the hybrid comparison lines up row by row.
const extractions: Array<ReturnType<typeof fromLlmOutput> | null> = [];
const scores = rows.map((row) => {
  const progress = done.get(row.id);
  if (!progress) throw new Error(`Missing measurement for ${row.id}`);
  const parsed = parseLlmExtraction(progress.text);
  const extraction = parsed ? fromLlmOutput(parsed, { today: BENCHMARK_TODAY }) : null;
  extractions.push(extraction);
  return scoreRow(row, extraction, !!parsed, { latencyMs: progress.latencyMs, outputTokens: progress.tokens, raw: progress.text.length > 500 ? progress.text.slice(0, 500) : progress.text, cold: !!progress.cold });
});

// In `--cold` mode every process wrote its own start-up record.
const coldStarts = cold && existsSync(coldFile) ? readFileSync(coldFile, "utf8").split("\n").filter((line) => line.trim()).map((line) => JSON.parse(line) as { coldStartMs: number; rssAfterLoadMb: number; peakRssMb: number; promptTokens: number | null }) : [];
const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const coldStartsMs = coldStarts.map((entry) => entry.coldStartMs);
const coldPeaks = coldStarts.map((entry) => entry.peakRssMb);

if (!cold) writeFileSync(bootFile, JSON.stringify(bootRecord()));

// Hybrid: deterministic parser plus the model, with deterministic facts winning.
const hybridScores = rows.map((row, i) => {
  const rules = parseWithRules(row.input, { today: BENCHMARK_TODAY, accounts: [] });
  return scoreRow(row, mergeExtractions(rules, extractions[i] ?? null), true);
});

const meta: RunMeta = {
  model: model.label,
  params: model.params,
  runtime: `@huggingface/transformers ${JSON.parse(readFileSync(join(here, "..", "node_modules", "@huggingface", "transformers", "package.json"), "utf8")).version}`,
  device: "cpu",
  dtype,
  threads,
  hardware,
  node: process.version,
  startedAt,
  finishedAt: new Date().toISOString(),
  datasetSize: BENCHMARK_ROWS.length,
  rowsRun: rows.length,
  rowsSampled: rows.length < BENCHMARK_ROWS.length,
  maxNewTokens: maxNew,
  promptTokens: cold ? (coldStarts.at(-1)?.promptTokens ?? null) : promptTokens,
  memoryArena,
  coldStartMs: cold ? Math.round(middle(coldStartsMs)) : coldStartMs,
  warmupMs: cold ? 0 : warmupMs,
  prefillMs: cold ? null : prefillMs,
  chunks: cold ? coldStarts.length : chunks,
  coldRows: scores.filter((s) => s.cold).length,
  rssAfterLoadMb: cold ? (coldStarts.at(-1)?.rssAfterLoadMb ?? null) : Math.round(rssAfterLoad / 1048576),
  peakRssMb: cold ? Math.max(0, ...coldPeaks) : peakMb(),
  modelBytesOnDisk: dirSize(join(process.env.HF_HUB_CACHE!, "models--" + model.repo.replace(/\//g, "--"))),
  limitations: [
    "Measured on a shared Linux CPU sandbox with ONNX Runtime WebAssembly; this is not a phone and not WebGPU.",
    "Latency, tokens/second and memory reflect this host and the thread count shown; they are indicative, not device-specific.",
    `Model context: ${promptTokens ?? "unknown"} prompt tokens (instructions, taxonomy, two examples and the message) with at most ${maxNew} new tokens, greedy decoding.`,
    cold
      ? `Every row was the first generation after loading the model in a fresh process (${coldStarts.length} processes), because a second generation of this model did not fit in the memory available on this host. Row latency therefore includes start-up work: it is reported as coldLatencyMs, and the warm figures are not available for the cold rows.`
      : "Time to first token was not taken from the text streamer (it withholds text until a word boundary). Prompt processing is reported as the median of three one-token generations instead.",
    cold
      ? "Peak memory is the highest high-water mark of any single process; each held the model plus one generation."
      : `The run was split into ${chunks} fresh processes because the WebAssembly heap never shrinks; peak memory is the high-water mark of the last process and every chunk started with an unrecorded warm-up.`,
    "Token counts and reply text were re-checked after an earlier token-counting defect; only results from this runner version are reported."
  ]
};
writeFileSync(outFile, JSON.stringify({ meta, aggregate: aggregate(scores), byGroup: aggregateByGroup(scores), hybridAggregate: aggregate(hybridScores), hybridByGroup: aggregateByGroup(hybridScores), scores }, null, 2));
console.log(`\nWrote ${outFile}`);
console.log(JSON.stringify({ model: aggregate(scores), hybrid: aggregate(hybridScores) }, null, 2));
process.exit(0);
