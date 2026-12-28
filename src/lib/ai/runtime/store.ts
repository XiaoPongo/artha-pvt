/**
 * State of the on-device model: which one is selected, whether its files are
 * on disk, and whether it is loaded in the worker. Every transition is visible
 * to the UI, so the user always knows if a download or a generation is running.
 */
import { create } from "zustand";
import type { ChatMessage } from "@/lib/ai/extraction/llm";
import { getMeta, setMeta } from "@/lib/db/schema";
import { getSettings, updateSettings } from "@/lib/db/settings";
import { AiWorkerClient, probeCapability, type GenerateOptions, type GenerateResult, type ProbeResult, type ProgressEvent } from "./client";
import { modelById } from "./models";

export type AiStatus = "idle" | "downloading" | "loading" | "ready" | "error";

export interface AiState {
  status: AiStatus;
  /** Model chosen in settings; its files may or may not be downloaded. */
  selectedId: string | null;
  /** Model whose files were fully downloaded on this device. */
  downloadedId: string | null;
  /** Model currently held in the worker's memory. */
  loadedId: string | null;
  device: "webgpu" | "cpu" | null;
  progress: { loaded: number; total: number; file: string | null };
  error: string | null;
  capability: ProbeResult | null;
  loadMs: number | null;
  /** Generations waiting for or using the model. */
  busy: number;
  lastTokensPerSecond: number | null;
  /** Reads the saved selection and checks the hardware. Call once, on the client. */
  init: () => Promise<void>;
  select: (modelId: string | null) => Promise<void>;
  load: () => Promise<void>;
  cancel: () => void;
  unload: () => Promise<void>;
  /** Deletes the downloaded model files from this device. */
  clearDownloads: () => Promise<void>;
  generate: (messages: ChatMessage[], options: GenerateOptions, signal?: AbortSignal) => Promise<GenerateResult | null>;
}

const DOWNLOADED_KEY = "ai.downloadedModelId";
const MODEL_CACHES = ["transformers.js", "webllm/model", "webllm/wasm"];

const client = new AiWorkerClient();
let runId = 0;

export const useAiStore = create<AiState>((set, get) => {
  client.onCrash = (message) => {
    runId += 1;
    set({ status: "error", error: message, loadedId: null, device: null, progress: { loaded: 0, total: 0, file: null } });
  };

  const preferredDevice = (runtime: "transformers" | "webllm"): "webgpu" | "cpu" =>
    runtime === "webllm" ? "webgpu" : get().capability?.webgpu ? "webgpu" : "cpu";

  let queue: Promise<unknown> = Promise.resolve();

  return {
    status: "idle",
    selectedId: null,
    downloadedId: null,
    loadedId: null,
    device: null,
    progress: { loaded: 0, total: 0, file: null },
    error: null,
    capability: null,
    loadMs: null,
    busy: 0,
    lastTokensPerSecond: null,

    async init() {
      const [settings, downloadedId] = await Promise.all([getSettings(), getMeta<string | null>(DOWNLOADED_KEY, null)]);
      set({ selectedId: settings.selectedModelId ?? null, downloadedId });
      set({ capability: await probeCapability() });
    },

    async select(modelId) {
      await updateSettings({ selectedModelId: modelId });
      set({ selectedId: modelId });
    },

    async load() {
      const spec = modelById(get().selectedId);
      if (!spec) {
        set({ status: "idle", error: "Choose a model first" });
        return;
      }
      if (spec.runtime === "webllm" && !get().capability?.webgpu) {
        set({ status: "error", error: "This model needs WebGPU, which this browser does not provide" });
        return;
      }
      const id = ++runId;
      set({ status: "downloading", error: null, loadedId: null, progress: { loaded: 0, total: spec.approxBytes, file: null } });
      const onProgress = (event: ProgressEvent) => {
        if (get().status !== "downloading" && get().status !== "loading") return;
        set({
          status: event.status === "load" ? "loading" : "downloading",
          progress: { loaded: event.loaded, total: event.total || get().progress.total, file: event.file }
        });
      };
      // WebGPU is preferred; a device that cannot run the model falls back to the CPU.
      const first = preferredDevice(spec.runtime);
      const attempts: Array<"webgpu" | "cpu"> = spec.runtime === "webllm" || first === "cpu" ? [first] : ["webgpu", "cpu"];
      let lastError: Error | null = null;
      for (const device of attempts) {
        try {
          const info = await client.load(spec, device, onProgress);
          if (id !== runId) return;
          await setMeta(DOWNLOADED_KEY, spec.id);
          set({
            status: "ready",
            loadedId: spec.id,
            downloadedId: spec.id,
            device: info.device,
            loadMs: info.loadMs,
            progress: { loaded: 0, total: 0, file: null },
            error: null
          });
          return;
        } catch (error) {
          if (id !== runId) return;
          lastError = error instanceof Error ? error : new Error(String(error));
        }
      }
      set({
        status: "error",
        error: lastError?.message ?? "The model could not be loaded",
        loadedId: null,
        device: null,
        progress: { loaded: 0, total: 0, file: null }
      });
    },

    cancel() {
      runId += 1;
      client.terminate();
      set({ status: "idle", loadedId: null, device: null, progress: { loaded: 0, total: 0, file: null }, error: null });
    },

    async unload() {
      runId += 1;
      const spec = modelById(get().loadedId ?? get().selectedId);
      if (spec) await client.unload(spec.runtime).catch(() => undefined);
      set({ status: "idle", loadedId: null, device: null, loadMs: null });
    },

    async clearDownloads() {
      get().cancel();
      if (typeof caches !== "undefined") {
        await Promise.all(MODEL_CACHES.map((name) => caches.delete(name)));
      }
      await setMeta(DOWNLOADED_KEY, null);
      set({ downloadedId: null, status: "idle", loadedId: null, device: null });
    },

    generate(messages, options, signal) {
      const run = async (): Promise<GenerateResult | null> => {
        const spec = modelById(get().loadedId);
        if (!spec || get().status !== "ready") return null;
        if (signal?.aborted) return null;
        set({ busy: get().busy + 1, error: null });
        try {
          const result = await client.generate(spec.runtime, messages, options);
          if (result.generatedTokens > 0) {
            set({ lastTokensPerSecond: result.generatedTokens / Math.max(0.001, result.generateMs / 1000) });
          }
          return result;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (message !== "Cancelled") set({ error: message });
          return null;
        } finally {
          set({ busy: Math.max(0, get().busy - 1) });
        }
      };
      // One generation at a time: later callers wait for the model.
      const next = queue.then(run, run);
      queue = next.catch(() => undefined);
      return next;
    }
  };
});
