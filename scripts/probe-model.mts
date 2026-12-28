/**
 * Memory and latency probe for one model (Node, real inference).
 *
 * Loads a model exactly as the benchmark runner does, measures the prompt
 * size, runs a couple of generations and reports the process's peak resident
 * memory from the kernel's own high-water mark. Used to choose settings that
 * let a model fit in the sandbox before a long benchmark run.
 *
 *   npx tsx scripts/probe-model.mts --model=qwen [--maxNew=110] [--arena=off] [--short]
 */
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
process.env.HF_HUB_CACHE ??= join(here, "..", ".model-cache");

import { BENCHMARK_ACCOUNTS, BENCHMARK_TODAY } from "../src/lib/ai/benchmark/dataset";
import { buildExtractionMessages, EXTRACTION_EXAMPLES, EXTRACTION_SYSTEM_PROMPT } from "../src/lib/ai/extraction/llm";
import { fromDateKey } from "../src/lib/utils/date";

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((a) => a.replace(/^--/, "").split("="))
    .map(([k, v]) => [k!, v ?? "true"])
);
const repos: Record<string, { repo: string; noThink: boolean }> = {
  qwen: { repo: "onnx-community/Qwen3-0.6B-ONNX", noThink: true },
  smol: { repo: "HuggingFaceTB/SmolLM2-360M-Instruct", noThink: false },
  gemma: { repo: "onnx-community/gemma-3-1b-it-ONNX", noThink: false }
};
const model = repos[args.model ?? "qwen"];
if (!model) throw new Error("unknown model");
const maxNew = Number(args.maxNew ?? 110);
const dtype = (args.dtype as string) ?? "q4f16";

const peak = (): number => {
  const match = /VmHWM:\s+(\d+) kB/.exec(readFileSync("/proc/self/status", "utf8"));
  return Math.round(Number(match?.[1] ?? 0) / 1024);
};
const rss = (): number => Math.round(process.memoryUsage().rss / 1048576);

const transformers = (await import("@huggingface/transformers")) as any;
const env = transformers.env as Record<string, any>;
env.backends.onnx.wasm.proxy = false;
env.backends.onnx.wasm.numThreads = 2;
env.backends.onnx.wasm.debug = false;

const options: Record<string, unknown> = { dtype, device: "cpu" };
if (args.arena === "off") options.session_options = { enableCpuMemArena: false, enableMemPattern: false };

const t0 = performance.now();
const generator = await transformers.pipeline("text-generation", model.repo, options);
console.log(`load ${Math.round(performance.now() - t0)} ms, rss ${rss()} MB, hwm ${peak()} MB`);

const tokenizer = generator.tokenizer;
const weekday = fromDateKey(BENCHMARK_TODAY).toLocaleDateString("en-IN", { weekday: "long" });
const render = (text: string) => {
  // `--short` halves the prompt to show how memory depends on its length.
  const messages = args.short
    ? [
        { role: "system", content: `${EXTRACTION_SYSTEM_PROMPT.split("\nCategories and subcategories:")[0]}\nCategories: food, transport, housing, utilities, health, shopping, personal_care, entertainment, education, travel, insurance, family, pets, finance_costs, other.` },
        EXTRACTION_EXAMPLES[0],
        EXTRACTION_EXAMPLES[1],
        { role: "user", content: `Message: ${JSON.stringify(text)}` }
      ]
    : buildExtractionMessages(text, { today: BENCHMARK_TODAY, weekday, accounts: BENCHMARK_ACCOUNTS, noThink: model.noThink });
  return tokenizer.apply_chat_template(messages, { tokenize: false, add_generation_prompt: true, ...(model.noThink ? { enable_thinking: false } : {}) }) as string;
};

async function run(text: string) {
  const prompt = render(text);
  const promptTokens = Number(tokenizer(prompt).input_ids.dims.at(-1) ?? 0);
  console.log(`input="${text}" promptTokens=${promptTokens} (hwm ${peak()} MB before generation)`);
  const started = performance.now();
  const out = await generator(prompt, { max_new_tokens: maxNew, do_sample: false, temperature: 1.0, return_full_text: false });
  const latency = Math.round(performance.now() - started);
  const answer: string = Array.isArray(out) ? out[0]?.generated_text ?? "" : out?.generated_text ?? "";
  const visible = answer.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const outputTokens = Number(tokenizer(visible).input_ids.dims.at(-1) ?? 0);
  console.log(`input="${text}" promptTokens=${promptTokens} outputTokens=${outputTokens} latency=${latency} ms (${(latency / Math.max(1, outputTokens)).toFixed(0)} ms/token) rss=${rss()} MB hwm=${peak()} MB`);
  console.log(visible.slice(0, 200));
}

await run("Spent 120 on a bus ticket.");
await run("Kal 450 ka petrol liya using HDFC.");
await run("Bhaiya 2 hazaar diye the kal market mein, usme se 500 wapas mila");
console.log(`final hwm ${peak()} MB`);
process.exit(0);
