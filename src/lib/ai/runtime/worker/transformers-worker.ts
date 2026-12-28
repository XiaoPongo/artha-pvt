/**
 * Transformers.js worker. It is the only place that imports the model runtime,
 * so the app shell stays small and the main thread never blocks on inference.
 * Model files are fetched once from the Hugging Face Hub and kept in the
 * browser's Cache Storage; later loads (including offline) read them from there.
 */
import { env, InterruptableStoppingCriteria, pipeline, TextStreamer, type TextGenerationPipeline } from "@huggingface/transformers";
import { BASE_PATH, type ModelSpec, type WorkerRequest, type WorkerResponse } from "../protocol";

env.allowLocalModels = false;
env.useBrowserCache = true;
// The ONNX runtime ships with the app, so inference never needs a CDN.
const wasm = env.backends.onnx.wasm;
if (wasm) {
  wasm.wasmPaths = `${BASE_PATH}/ort/`;
  // Shared memory needs cross-origin isolation, which static hosting usually lacks.
  if (!self.crossOriginIsolated) wasm.numThreads = 1;
}

const scope = self as unknown as {
  postMessage: (message: WorkerResponse) => void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  crossOriginIsolated: boolean;
};

let generator: TextGenerationPipeline | null = null;
let loadedSpec: ModelSpec | null = null;
let loadedDevice: "webgpu" | "cpu" | null = null;
const stopper = new InterruptableStoppingCriteria();

function usedMemoryMb(): number | null {
  const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
  return memory ? Math.round(memory.usedJSHeapSize / 1048576) : null;
}

async function unload(): Promise<void> {
  stopper.reset();
  if (generator) await generator.dispose().catch(() => undefined);
  generator = null;
  loadedSpec = null;
  loadedDevice = null;
}

async function handle(message: WorkerRequest): Promise<void> {
  const { id } = message;
  switch (message.type) {
    case "probe": {
      let webgpu = false;
      let adapter: string | null = null;
      try {
        if ("gpu" in navigator) {
          const gpu = await navigator.gpu.requestAdapter();
          webgpu = !!gpu;
          if (gpu) {
            const info = gpu.info;
            adapter = [info.vendor, info.architecture, info.description].filter(Boolean).join(" · ") || "WebGPU adapter";
          }
        }
      } catch {
        webgpu = false;
      }
      const nav = navigator as Navigator & { deviceMemory?: number };
      scope.postMessage({ id, type: "probe", webgpu, adapter, isolated: scope.crossOriginIsolated, deviceMemoryGb: nav.deviceMemory ?? null });
      return;
    }
    case "load": {
      if (generator && loadedSpec?.id === message.spec.id && loadedDevice === message.device) {
        scope.postMessage({ id, type: "loaded", device: loadedDevice, loadMs: 0, memoryMb: usedMemoryMb() });
        return;
      }
      await unload();
      const started = performance.now();
      const options: Record<string, unknown> = {
        dtype: message.spec.dtype,
        device: message.device,
        progress_callback: (report: { status?: string; file?: string; loaded?: number; total?: number }) => {
          const status = report.status ?? "progress";
          scope.postMessage({
            id,
            type: "progress",
            status: status === "load" ? "load" : status === "initiate" ? "initiate" : status === "done" ? "done" : status === "ready" ? "load" : "download",
            file: report.file ?? null,
            loaded: report.loaded ?? 0,
            total: report.total ?? 0
          });
        }
      };
      // The WebAssembly backend's memory arena only ever grows. Without it the
      // peak memory stayed far lower in the Model Lab's measurements.
      if (message.device === "cpu") options.session_options = { enableCpuMemArena: false, enableMemPattern: false };
      generator = await pipeline("text-generation", message.spec.repo, options as never);
      loadedSpec = message.spec;
      loadedDevice = message.device;
      scope.postMessage({ id, type: "loaded", device: message.device, loadMs: Math.round(performance.now() - started), memoryMb: usedMemoryMb() });
      return;
    }
    case "generate": {
      if (!generator || !loadedSpec) throw new Error("No model is loaded");
      stopper.reset();
      const tokenizer = generator.tokenizer;
      const extra = loadedSpec.noThink ? { enable_thinking: false } : {};
      const prompt = tokenizer.apply_chat_template(message.messages, { tokenize: false, add_generation_prompt: true, ...extra }) as string;
      const promptTokens = tokenizer.encode(prompt).length;
      const streamer = new TextStreamer(tokenizer, {
        skip_prompt: true,
        skip_special_tokens: true,
        callback_function: (text: string) => scope.postMessage({ id, type: "token", text })
      });
      const started = performance.now();
      const output = await generator(prompt, {
        max_new_tokens: message.maxNewTokens,
        do_sample: message.temperature > 0,
        temperature: message.temperature,
        return_full_text: false,
        stopping_criteria: stopper,
        streamer
      });
      const raw = output as unknown as Array<{ generated_text: string }> | { generated_text: string };
      const text = (Array.isArray(raw) ? raw[0]?.generated_text : raw.generated_text) ?? "";
      const generated = tokenizer.encode(text ?? "").length;
      scope.postMessage({
        id,
        type: "done",
        text: text ?? "",
        generateMs: Math.round(performance.now() - started),
        promptTokens,
        generatedTokens: generated,
        interrupted: stopper.interrupted
      });
      return;
    }
    case "interrupt": {
      stopper.interrupt();
      return;
    }
    case "unload": {
      await unload();
      scope.postMessage({ id, type: "unloaded" });
    }
  }
}

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  handle(message).catch((error: unknown) => {
    scope.postMessage({
      id: message.id,
      type: "error",
      stage: message.type === "generate" ? "generate" : "load",
      message: error instanceof Error ? error.message : String(error)
    });
  });
};
