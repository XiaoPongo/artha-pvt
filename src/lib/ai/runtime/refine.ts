import { useEffect, useState } from "react";
import { fromDateKey } from "@/lib/utils/date";
import { buildExtractionMessages, fromLlmOutput, mergeExtractions, parseLlmExtraction } from "@/lib/ai/extraction/llm";
import type { Extraction } from "@/lib/transactions/interpreter/types";
import { modelById } from "./models";
import { useAiStore } from "./store";

export interface RefineContext {
  today: string;
  /** Names of the user's accounts, so the model can recognise them. */
  accounts: string[];
}

/**
 * Asks the loaded model to read one entry. Uses the same prompt and generation
 * settings as the extraction benchmark, so what the Model Lab measured is what
 * runs here. Returns null when no model is loaded or the reply is unusable.
 */
export async function refineWithModel(text: string, ctx: RefineContext): Promise<Extraction | null> {
  const spec = modelById(useAiStore.getState().loadedId);
  if (!spec || useAiStore.getState().status !== "ready") return null;
  const weekday = fromDateKey(ctx.today).toLocaleDateString("en-IN", { weekday: "long" });
  const messages = buildExtractionMessages(text, { today: ctx.today, weekday, accounts: ctx.accounts, noThink: spec.noThink });
  const result = await useAiStore.getState().generate(messages, { maxNewTokens: 110, temperature: 0 });
  if (!result) return null;
  const output = parseLlmExtraction(result.text);
  return output ? fromLlmOutput(output, { today: ctx.today }) : null;
}

export type RefinementMode = "rules" | "refining" | "hybrid";

export interface Refinement {
  mode: RefinementMode;
  /** Rules only, or rules merged with the model's reading. */
  extraction: Extraction;
}

/**
 * Starts with the instant rule-based reading and, when a model is loaded,
 * asks it to refine the entry once typing pauses. The model's answer is used
 * only for the text it was asked about.
 */
export function useEntryRefinement(text: string, rules: Extraction, ctx: RefineContext, enabled = true): Refinement {
  const ready = useAiStore((state) => state.status === "ready" && state.busy === 0);
  const [state, setState] = useState<{ text: string; llm: Extraction | null } | null>(null);
  const trimmed = text.trim();
  const accountKey = ctx.accounts.join("\u0001");

  useEffect(() => {
    if (!trimmed || !ready || !enabled) return;
    let live = true;
    const timer = window.setTimeout(() => {
      refineWithModel(trimmed, { today: ctx.today, accounts: ctx.accounts })
        .then((llm) => {
          if (live) setState({ text: trimmed, llm });
        })
        .catch(() => {
          if (live) setState({ text: trimmed, llm: null });
        });
    }, 600);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // The account list is compared by value through `accountKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmed, ready, enabled, ctx.today, accountKey]);

  const current = state && state.text === trimmed ? state.llm : null;
  if (!trimmed || !enabled || !ready) return { mode: "rules", extraction: rules };
  if (!current) return { mode: "refining", extraction: rules };
  return { mode: "hybrid", extraction: mergeExtractions(rules, current) };
}
