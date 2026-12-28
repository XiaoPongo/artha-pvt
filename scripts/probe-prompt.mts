/**
 * Tokeniser-only probe: how long the extraction prompt is for each model.
 * Loads no model weights, so it runs in seconds and uses little memory.
 *
 *   npx tsx scripts/probe-prompt.mts
 */
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
process.env.HF_HUB_CACHE ??= join(here, "..", ".model-cache");

import { BENCHMARK_ACCOUNTS, BENCHMARK_TODAY } from "../src/lib/ai/benchmark/dataset";
import { EXTRACTION_SYSTEM_PROMPT } from "../src/lib/ai/extraction/llm";
import { fromDateKey } from "../src/lib/utils/date";

const transformers = (await import("@huggingface/transformers")) as any;
const weekday = fromDateKey(BENCHMARK_TODAY).toLocaleDateString("en-IN", { weekday: "long" });
const repos: Array<[string, string, boolean]> = [
  ["smol", "HuggingFaceTB/SmolLM2-360M-Instruct", false],
  ["qwen", "onnx-community/Qwen3-0.6B-ONNX", true],
  ["gemma", "onnx-community/gemma-3-1b-it-ONNX", false]
];
console.log(`system prompt: ${EXTRACTION_SYSTEM_PROMPT.length} characters`);
for (const [key, repo, noThink] of repos) {
  try {
    const tokenizer = await transformers.AutoTokenizer.from_pretrained(repo);
    const system = tokenizer(EXTRACTION_SYSTEM_PROMPT).input_ids.dims.at(-1);
    const example = tokenizer('{"type":"expense","amount":450,"description":"Dinner with friends","merchant":null,"category":"food","subcategory":"dining_out","date":"today","payment_hint":null,"ambiguous":false,"question":null}').input_ids.dims.at(-1);
    const vocab = tokenizer.vocab_size ?? Object.keys(tokenizer.vocab ?? {}).length;
    console.log(`${key}: system prompt ${system} tokens, one example answer ${example} tokens, vocab size ${vocab}`);
  } catch (error) {
    console.log(`${key}: ${(error as Error).message.slice(0, 120)}`);
  }
}
process.exit(0);
