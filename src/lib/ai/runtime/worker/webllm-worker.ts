/**
 * WebLLM worker: the experimental runtime. WebLLM compiles models for WebGPU,
 * so there is no CPU fallback and nothing here runs without a WebGPU adapter.
 * Model files are kept in Cache Storage by WebLLM itself.
 */
import * as webllm from "@mlc-ai/web-llm";
import type { ModelSpec, WorkerRequest, WorkerResponse } from "../protocol";

const scope = self as unknown as {
  postMessage: (message: WorkerResponse) => void;
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
};

let engine: webllm.MLCEngineInterface | null = null;
let loadedSpec: ModelSpec | null = null;

async function unload(): Promise<void> {
  if (engine) await engine.unload().catch(() => undefined);
  engine = null;
  loadedSpec = null;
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
      scope.postMessage({ id, type: "probe", webgpu, adapter, isolated: self.crossOriginIsolated, deviceMemoryGb: nav.deviceMemory ?? null });
      return;
    }
    case "load": {
      if (engine && loadedSpec?.id === message.spec.id) {
        scope.postMessage({ id, type: "loaded", device: "webgpu", loadMs: 0, memoryMb: null });
        return;
      }
      await unload();
      const started = performance.now();
      engine = await webllm.CreateMLCEngine(message.spec.repo, {
        initProgressCallback: (report: webllm.InitProgressReport) => {
          scope.postMessage({
            id,
            type: "progress",
            status: report.progress >= 1 ? "load" : "download",
            file: report.text,
            loaded: Math.round(report.progress * 1000),
            total: 1000
          });
        }
      });
      loadedSpec = message.spec;
      scope.postMessage({ id, type: "loaded", device: "webgpu", loadMs: Math.round(performance.now() - started), memoryMb: null });
      return;
    }
    case "generate": {
      if (!engine) throw new Error("No model is loaded");
      const started = performance.now();
      const stream = await engine.chat.completions.create({
        messages: message.messages,
        temperature: message.temperature,
        max_tokens: message.maxNewTokens,
        stream: true,
        stream_options: { include_usage: true }
      });
      let text = "";
      let promptTokens = 0;
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content;
        if (delta) {
          text += delta;
          scope.postMessage({ id, type: "token", text: delta });
        }
        if (chunk.usage) promptTokens = chunk.usage.prompt_tokens;
      }
      scope.postMessage({
        id,
        type: "done",
        text,
        generateMs: Math.round(performance.now() - started),
        promptTokens,
        generatedTokens: text ? Math.max(1, Math.round(text.length / 4)) : 0,
        interrupted: false
      });
      return;
    }
    case "interrupt": {
      if (engine) await engine.interruptGenerate();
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
