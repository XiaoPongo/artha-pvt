"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Cpu, Download, HardDrive, Loader2, Trash2, X, Zap } from "lucide-react";
import { MODEL_CATALOG, DEFAULT_MODEL_ID } from "@/lib/ai/runtime/models";
import { useAiStore } from "@/lib/ai/runtime/store";
import { formatBytes } from "@/lib/ai/runtime/protocol";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Pill, Skeleton } from "@/components/ui/feedback";
import { Meter } from "@/components/ui/meter";
import { formatPercent } from "@/lib/finance/money";

interface BenchModel {
  label: string;
  rowsMeasured: number;
  rowsInSample: number;
  complete: boolean;
  aggregate?: { exactRecordRate: number | null; jsonValidity: number | null; categoryAccuracy: number | null; warmLatencyMs?: { p50?: number } | null };
  hybridAggregate?: { exactRecordRate: number | null };
}

interface BenchSummary {
  rowsInSample: number;
  sampling: string;
  host: string;
  models: Record<string, BenchModel>;
}

export default function ModelLabPage() {
  const ai = useAiStore();
  const [bench, setBench] = useState<BenchSummary | null>(null);
  const [benchMissing, setBenchMissing] = useState(false);

  useEffect(() => {
    void ai.init();
  }, []);

  useEffect(() => {
    void fetch("/model-lab/benchmark-summary.json")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("missing"))))
      .then((data: BenchSummary) => setBench(data))
      .catch(() => setBenchMissing(true));
  }, []);

  const recommendation = useMemo(() => {
    if (!bench) return null;
    const measured = Object.entries(bench.models).filter(([, model]) => model.rowsMeasured > 0 && model.aggregate?.exactRecordRate != null);
    if (!measured.length) return null;
    const best = measured.sort((a, b) => (b[1].aggregate?.exactRecordRate ?? 0) - (a[1].aggregate?.exactRecordRate ?? 0))[0]!;
    return { key: best[0], model: best[1] };
  }, [bench]);

  const byRuntime = useMemo(() => {
    const groups: Record<string, typeof MODEL_CATALOG> = { transformers: [], webllm: [] };
    for (const model of MODEL_CATALOG) groups[model.runtime]?.push(model);
    return groups;
  }, []);

  const progress = ai.progress.total > 0 ? Math.min(1, ai.progress.loaded / ai.progress.total) : 0;

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Model Lab</h1>
      <div>
        <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">Model Lab</h2>
        <p className="mt-1 text-sm text-fg-3">
          One small language model at a time, on this device. Weights are only downloaded when you choose to; ARTHA works fully without one.
        </p>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-fg-2">
          <span className="inline-flex items-center gap-2">
            <Cpu className="h-4 w-4 text-lime" aria-hidden />
            {ai.capability?.webgpu ? `WebGPU available${ai.capability.adapter ? ` · ${ai.capability.adapter}` : ""}` : "WebGPU not available in this browser — models run on the CPU, slower"}
          </span>
          <span className="inline-flex items-center gap-2">
            <Zap className="h-4 w-4 text-fg-3" aria-hidden />
            {ai.busy > 0 ? "Generating…" : ai.status === "ready" ? (ai.lastTokensPerSecond ? `${ai.lastTokensPerSecond.toFixed(1)} tokens/s last reply` : "Loaded and ready") : ai.status}
          </span>
        </div>
        {ai.error ? <p className="mt-2 text-xs text-negative">{ai.error}</p> : null}
      </Card>

      {recommendation ? (
        <Card tone="lime">
          <p className="mono-label text-lime">Recommendation</p>
          <p className="mt-1 text-sm text-fg">
            Of the models measured here, <span className="font-semibold">{recommendation.model.label}</span> got the most entries completely right ({formatPercent(recommendation.model.aggregate?.exactRecordRate ?? 0, true)} on {recommendation.model.rowsMeasured} of {recommendation.model.rowsInSample} inputs).
            {!recommendation.model.complete ? " The run is not finished, so treat this as a working lead." : ""}
          </p>
          <p className="mt-2 text-xs text-fg-3">Memory matters as much as accuracy on phones — the table below shows what each model needed.</p>
        </Card>
      ) : null}

      {Object.entries(byRuntime).map(([runtime, models]) =>
        models.length ? (
          <section key={runtime}>
            <h2 className="mb-2 text-sm font-medium text-fg-3">{runtime === "transformers" ? "Transformers.js runtime" : runtime === "webllm" ? "WebLLM runtime (WebGPU only)" : runtime}</h2>
            <ul className="flex flex-col gap-3">
              {models.map((model) => {
                const isSelected = ai.selectedId === model.id;
                const isLoaded = ai.loadedId === model.id;
                const isDownloaded = ai.downloadedId === model.id;
                const benchEntry = bench?.models[Object.keys(bench.models).find((key) => bench.models[key]?.label?.startsWith(model.label.split(" ")[0]!)) ?? ""] ?? null;
                return (
                  <li key={model.id}>
                    <Card className={cn(isSelected && "border-lime-line")}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
                            {model.label}
                            {model.tier === "experimental" ? <Pill tone="warning">Experimental</Pill> : null}
                            {isDownloaded ? <Pill tone="lime">On this device</Pill> : null}
                            {isLoaded ? <Pill tone="positive">Loaded</Pill> : null}
                          </p>
                          <p className="mt-0.5 text-xs text-fg-3">
                            {formatBytes(model.approxBytes || 0)} · {model.params} · {model.runtime === "webllm" ? "needs WebGPU" : "CPU or WebGPU"}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                          {!isSelected ? (
                            <Button size="sm" onClick={() => void ai.select(model.id)}>
                              Choose
                            </Button>
                          ) : isLoaded ? (
                            <Button size="sm" onClick={() => void ai.unload()}>
                              Unload
                            </Button>
                          ) : ai.status === "downloading" || ai.status === "loading" ? (
                            <Button size="sm" variant="outline" onClick={() => ai.cancel()} icon={<X className="h-3.5 w-3.5" aria-hidden />}>
                              Cancel
                            </Button>
                          ) : (
                            <Button size="sm" variant={isSelected ? "primary" : "outline"} icon={<Download className="h-3.5 w-3.5" aria-hidden />} disabled={model.runtime === "webllm" && !ai.capability?.webgpu} onClick={() => void ai.select(model.id).then(() => ai.load())}>
                              {isDownloaded ? "Load" : "Download"}
                            </Button>
                          )}
                          {isDownloaded ? (
                            <Button size="sm" variant="ghost" className="text-fg-3 hover:text-negative" aria-label={`Remove ${model.label} files`} onClick={() => void ai.clearDownloads()}>
                              <Trash2 className="h-3.5 w-3.5" aria-hidden />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-fg-3">{model.summary}</p>
                      {isSelected && (ai.status === "downloading" || ai.status === "loading") ? (
                        <div className="mt-3">
                          <Meter value={progress} />
                          <p className="mt-1.5 flex items-center gap-1.5 text-xs text-fg-3">
                            <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                            {ai.status === "downloading" ? `Downloading${ai.progress.file ? ` · ${ai.progress.file}` : ""}` : "Warming up"} — the app stays usable while this runs.
                          </p>
                        </div>
                      ) : null}
                      {benchEntry && benchEntry.rowsMeasured > 0 ? (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          <Pill>
                            Entries fully right: <span className="tnum text-fg">{formatPercent(benchEntry.aggregate?.exactRecordRate ?? 0, true)}</span>
                          </Pill>
                          <Pill>
                            Valid JSON: <span className="tnum text-fg">{formatPercent(benchEntry.aggregate?.jsonValidity ?? 0, true)}</span>
                          </Pill>
                          <Pill>
                            {benchEntry.rowsMeasured}/{benchEntry.rowsInSample} inputs measured
                          </Pill>
                        </div>
                      ) : null}
                    </Card>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null
      )}

      <Card>
        <CardHeader title="Measured benchmark" hint="Run locally on this class of hardware with the production prompt" />
        {bench ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[440px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-fg-3">
                  <th className="py-2 pr-4 font-medium">Model</th>
                  <th className="py-2 pr-4 text-right font-medium">Inputs measured</th>
                  <th className="py-2 pr-4 text-right font-medium">Fully correct</th>
                  <th className="py-2 pr-4 text-right font-medium">Valid JSON</th>
                  <th className="py-2 text-right font-medium">Median reply</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(bench.models).map(([key, model]) => (
                  <tr key={key} className="border-b border-line last:border-b-0">
                    <td className="py-2.5 pr-4 text-fg">{model.label}</td>
                    <td className="tnum py-2.5 pr-4 text-right text-fg-2">
                      {model.rowsMeasured}/{model.rowsInSample}
                    </td>
                    <td className="tnum py-2.5 pr-4 text-right font-medium text-fg">{formatPercent(model.aggregate?.exactRecordRate ?? 0, true)}</td>
                    <td className="tnum py-2.5 pr-4 text-right text-fg">{formatPercent(model.aggregate?.jsonValidity ?? 0, true)}</td>
                    <td className="tnum py-2.5 text-right text-fg-3">
                      {model.aggregate?.warmLatencyMs?.p50 !== undefined && model.aggregate?.warmLatencyMs?.p50 !== null ? `${((model.aggregate.warmLatencyMs.p50 ?? 0) / 1000).toFixed(1)} s` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : benchMissing ? (
          <p className="py-6 text-sm text-fg-3">No benchmark results are bundled with this install. Run the benchmark from the source repository with scripts/run-all-benchmarks.sh and copy the summary to public/model-lab.</p>
        ) : (
          <Skeleton className="h-40" />
        )}
        {bench ? <p className="mt-3 text-xs leading-relaxed text-fg-3">{bench.sampling} Measured on {bench.host}. Latency depends on the device; accuracy and validity are the comparable part.</p> : null}
      </Card>

      <p className="flex items-start gap-2 text-xs leading-relaxed text-fg-3">
        <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-lime" aria-hidden />
        Weights live in the browser's cache once downloaded and can be removed with the bin button. No financial text is needed to run a model, and inference happens in a Web Worker.
      </p>
    </div>
  );
}
