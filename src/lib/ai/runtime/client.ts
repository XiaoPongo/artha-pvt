/**
 * Main-thread end of the AI worker protocol. The worker is created lazily and
 * only for the runtime of the selected model; cancelling terminates it, which
 * stops a download or a generation immediately. Nothing in this file imports a
 * model runtime.
 */
import type { ChatMessage } from "@/lib/ai/extraction/llm";
import { workerUrl, type ModelSpec, type RuntimeId, type WorkerRequest, type WorkerResponse } from "./protocol";

export interface ProbeResult {
  webgpu: boolean;
  adapter: string | null;
  isolated: boolean;
  deviceMemoryGb: number | null;
}

/** Checks WebGPU on the main thread, so no AI code is fetched just to ask what the device can do. */
export async function probeCapability(): Promise<ProbeResult> {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const base: ProbeResult = { webgpu: false, adapter: null, isolated: typeof crossOriginIsolated !== "undefined" && crossOriginIsolated, deviceMemoryGb: nav.deviceMemory ?? null };
  try {
    if (!("gpu" in navigator)) return base;
    const gpu = await navigator.gpu.requestAdapter();
    if (!gpu) return base;
    const info = gpu.info;
    return { ...base, webgpu: true, adapter: [info.vendor, info.architecture, info.description].filter(Boolean).join(" · ") || "WebGPU adapter" };
  } catch {
    return base;
  }
}

export interface ProgressEvent {
  status: "initiate" | "download" | "progress" | "done" | "load";
  file: string | null;
  loaded: number;
  total: number;
}

export interface LoadedInfo {
  device: "webgpu" | "cpu";
  loadMs: number;
  memoryMb: number | null;
}

export interface GenerateOptions {
  maxNewTokens: number;
  temperature: number;
  onToken?: (text: string) => void;
}

export interface GenerateResult {
  text: string;
  generateMs: number;
  promptTokens: number;
  generatedTokens: number;
  interrupted: boolean;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  onProgress?: (event: ProgressEvent) => void;
  onToken?: (text: string) => void;
}

/** A request without its id, with each variant kept separate. */
type RequestBody = WorkerRequest extends infer R ? (R extends WorkerRequest ? Omit<R, "id"> : never) : never;

export class AiWorkerClient {
  /** Called when the worker dies outside of a request (script failed to load, crash). */
  onCrash: ((message: string) => void) | null = null;

  private worker: Worker | null = null;
  private runtime: RuntimeId | null = null;
  private seq = 0;
  private pending = new Map<number, Pending>();

  private open(runtime: RuntimeId): Worker {
    if (this.worker && this.runtime === runtime) return this.worker;
    this.terminate();
    const worker = new Worker(workerUrl(runtime), { type: "module", name: `artha-ai-${runtime}` });
    worker.onerror = (event) => this.crash(event.message || "The AI worker could not start");
    worker.onmessageerror = () => this.crash("The AI worker sent a reply that could not be read");
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => this.receive(event.data);
    this.worker = worker;
    this.runtime = runtime;
    return worker;
  }

  private send(runtime: RuntimeId, message: RequestBody, handlers: Omit<Pending, "resolve" | "reject"> = {}): Promise<unknown> {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, ...handlers });
      try {
        this.open(runtime).postMessage({ ...message, id });
      } catch (error) {
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private receive(message: WorkerResponse): void {
    const pending = this.pending.get(message.id);
    if (!pending) return;
    switch (message.type) {
      case "progress":
        pending.onProgress?.({ status: message.status, file: message.file, loaded: message.loaded, total: message.total });
        return;
      case "token":
        pending.onToken?.(message.text);
        return;
      case "error":
        this.pending.delete(message.id);
        pending.reject(new Error(message.message));
        return;
      default: {
        this.pending.delete(message.id);
        const { id: _id, type: _type, ...rest } = message;
        void _id;
        void _type;
        pending.resolve(rest);
      }
    }
  }

  private crash(message: string): void {
    this.failAll(new Error(message));
    this.terminate();
    this.onCrash?.(message);
  }

  private failAll(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }

  /** Stops everything the worker is doing and discards it. The next call starts a fresh one. */
  terminate(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
      this.runtime = null;
    }
    this.failAll(new Error("Cancelled"));
  }

  probe(runtime: RuntimeId): Promise<ProbeResult> {
    return this.send(runtime, { type: "probe" }) as Promise<ProbeResult>;
  }

  load(spec: ModelSpec, device: "webgpu" | "cpu", onProgress?: (event: ProgressEvent) => void): Promise<LoadedInfo> {
    return this.send(spec.runtime, { type: "load", spec, device }, { onProgress }) as Promise<LoadedInfo>;
  }

  generate(runtime: RuntimeId, messages: ChatMessage[], options: GenerateOptions): Promise<GenerateResult> {
    return this.send(
      runtime,
      { type: "generate", messages, maxNewTokens: options.maxNewTokens, temperature: options.temperature },
      { onToken: options.onToken }
    ) as Promise<GenerateResult>;
  }

  unload(runtime: RuntimeId): Promise<void> {
    return this.send(runtime, { type: "unload" }) as Promise<void>;
  }
}
