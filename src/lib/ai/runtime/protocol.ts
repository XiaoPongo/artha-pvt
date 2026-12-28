/**
 * Contract between the app and the AI worker. The main thread never imports a
 * model runtime: it sends messages, the worker answers with progress and text.
 * A different runtime (or a different model) only needs to speak this protocol.
 */
import type { ChatMessage } from "@/lib/ai/extraction/llm";
import { BASE_PATH } from "@/lib/app/base-path";

export { BASE_PATH };

export type RuntimeId = "transformers" | "webllm";
export type DevicePref = "auto" | "webgpu" | "cpu";

export interface ModelSpec {
  /** Stable id used in settings and on disk. */
  id: string;
  label: string;
  params: string;
  runtime: RuntimeId;
  /** Hugging Face repository (Transformers.js) or WebLLM model id. */
  repo: string;
  dtype: string;
  /** Approximate download size in bytes, shown before the user consents. */
  approxBytes: number;
  /** Qwen3 reasoning models must be told not to think before answering. */
  noThink: boolean;
  tier: "balanced" | "accurate" | "experimental";
  summary: string;
}

export type WorkerRequest =
  | { id: number; type: "probe" }
  | { id: number; type: "load"; spec: ModelSpec; device: "webgpu" | "cpu" }
  | { id: number; type: "generate"; messages: ChatMessage[]; maxNewTokens: number; temperature: number }
  /** Stop the generation that is running now; its `done` or `error` still follows. */
  | { id: number; type: "interrupt" }
  | { id: number; type: "unload" };

export type WorkerResponse =
  | { id: number; type: "probe"; webgpu: boolean; adapter: string | null; isolated: boolean; deviceMemoryGb: number | null }
  | {
      id: number;
      type: "progress";
      status: "initiate" | "download" | "progress" | "done" | "load";
      file: string | null;
      loaded: number;
      total: number;
    }
  | { id: number; type: "token"; text: string }
  | { id: number; type: "loaded"; device: "webgpu" | "cpu"; loadMs: number; memoryMb: number | null }
  | { id: number; type: "done"; text: string; generateMs: number; promptTokens: number; generatedTokens: number; interrupted: boolean }
  | { id: number; type: "error"; message: string; stage: "load" | "generate" }
  | { id: number; type: "unloaded" };

export const WORKER_PATHS: Record<RuntimeId, string> = {
  transformers: "/workers/transformers.js",
  webllm: "/workers/webllm.js"
};

export function workerUrl(runtime: RuntimeId): string {
  return `${BASE_PATH}${WORKER_PATHS[runtime]}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes < 100 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
