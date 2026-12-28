import type { ModelSpec } from "./protocol";

/**
 * Models a user may download, one at a time and only on request. `approxBytes`
 * is the approximate download size shown before consent; `0` means the size is
 * only known once the download starts. The Transformers.js entries are the
 * quantisation benchmarked with real inference on the CPU (see Model Lab).
 * WebLLM entries are experiments: they need WebGPU and were not benchmarked
 * for this build.
 */
export const MODEL_CATALOG: ModelSpec[] = [
  {
    id: "smollm2-360m-tjs-q4f16",
    label: "SmolLM2 360M Instruct",
    params: "360M",
    runtime: "transformers",
    repo: "HuggingFaceTB/SmolLM2-360M-Instruct",
    dtype: "q4f16",
    approxBytes: 273 * 1024 * 1024,
    noThink: false,
    tier: "balanced",
    summary: "The smallest download. Reads everyday Indian English and Hinglish; the preview lets you correct anything it misreads."
  },
  {
    id: "qwen3-06b-tjs-q4f16",
    label: "Qwen3 0.6B",
    params: "0.6B",
    runtime: "transformers",
    repo: "onnx-community/Qwen3-0.6B-ONNX",
    dtype: "q4f16",
    approxBytes: 570 * 1024 * 1024,
    noThink: true,
    tier: "balanced",
    summary: "A mid-sized reasoning model, instructed to answer directly without a thinking phase."
  },
  {
    id: "gemma3-1b-tjs-q4f16",
    label: "Gemma 3 1B IT",
    params: "1B",
    runtime: "transformers",
    repo: "onnx-community/gemma-3-1b-it-ONNX",
    dtype: "q4f16",
    approxBytes: 764 * 1024 * 1024,
    noThink: false,
    tier: "balanced",
    summary: "The largest download of the three, best suited to devices with WebGPU."
  },
  {
    id: "qwen3-06b-webllm-q4f16",
    label: "Qwen3 0.6B (WebLLM)",
    params: "0.6B",
    runtime: "webllm",
    repo: "Qwen3-0.6B-q4f16_1-MLC",
    dtype: "q4f16_1",
    approxBytes: 0,
    noThink: true,
    tier: "experimental",
    summary: "Experimental runtime that compiles the model for WebGPU. Not benchmarked for this build and no CPU fallback."
  },
  {
    id: "smollm2-360m-webllm-q4f16",
    label: "SmolLM2 360M (WebLLM)",
    params: "360M",
    runtime: "webllm",
    repo: "SmolLM2-360M-Instruct-q4f16_1-MLC",
    dtype: "q4f16_1",
    approxBytes: 0,
    noThink: false,
    tier: "experimental",
    summary: "Experimental runtime for the small model. Needs WebGPU and was not benchmarked for this build."
  }
];

/** Model offered by default: the smallest measured download. */
export const DEFAULT_MODEL_ID = MODEL_CATALOG[0]!.id;

export function modelById(id: string | null | undefined): ModelSpec | undefined {
  return MODEL_CATALOG.find((model) => model.id === id);
}
