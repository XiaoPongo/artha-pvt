import { z } from "zod";
import { CATEGORIES, categoryById, subcategoryById } from "@/config/categories";
import { majorToMinor } from "@/lib/finance/money";
import { parseDatePhrase } from "@/lib/transactions/interpreter/resolve";
import { ALL_PARENT_IDS, type Extraction, type ExtractedType } from "@/lib/transactions/interpreter/types";

/**
 * LLM extraction contract.
 *
 * A local model is asked for one small JSON object. The schema below is the
 * only thing the model is allowed to influence: amounts and dates found by the
 * deterministic parser always win, and nothing here ever touches the ledger
 * without the user confirming a preview.
 */

export const TX_TYPES = [
  "expense",
  "income",
  "refund",
  "reimbursement",
  "transfer",
  "loan_disbursement",
  "loan_repayment",
  "goal_contribution",
  "unclear"
] as const;

export const llmExtractionSchema = z.object({
  type: z.enum(TX_TYPES).nullable().optional(),
  amount: z.union([z.number(), z.string()]).nullable().optional(),
  merchant: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  category: z.enum(ALL_PARENT_IDS).nullable().optional(),
  subcategory: z.string().nullable().optional(),
  date: z.string().nullable().optional(),
  payment_hint: z.string().nullable().optional(),
  ambiguous: z.boolean().optional(),
  question: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).optional()
});

export type LlmExtractionOutput = z.infer<typeof llmExtractionSchema>;

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

/**
 * Compact view of the taxonomy. The most common subcategories are listed as
 * examples of the id style; the app resolves any id the model answers with and
 * falls back to the category alone when it is unknown.
 */
function taxonomyBlock(): string {
  return CATEGORIES.map((c) => `${c.id}: ${c.subcategories.slice(0, c.kind === "expense" ? 3 : 2).map((s) => s.id).join(", ")}`).join("\n");
}

/**
 * Kept to roughly 500 tokens on purpose: small models read the whole prompt
 * before answering, and the memory and time that takes grow with its length.
 */
export const EXTRACTION_SYSTEM_PROMPT = `You are the transaction parser inside ARTHA, a personal finance app. Turn the user's message into ONE JSON object. Output only JSON, no markdown. Leave out keys that do not apply.

Keys:
- "type": expense (money spent), income (money earned), refund (a shop or app returns money for a purchase), reimbursement (a person pays you back), transfer (between the user's own accounts), loan_disbursement (loan money received), loan_repayment (EMI or loan payment), goal_contribution (money set aside for a goal), unclear.
- "amount": number in rupees, no commas or symbols (1.5 lakh = 150000, 2.5k = 2500).
- "description": 2-6 words saying what it was for.
- "merchant": the shop, app or brand if named.
- "category": an id from the list below, chosen by purpose, not by the shop (groceries bought on Amazon are food). "subcategory": an id in the same style, if one fits.
- "date": "today" unless another day is mentioned; then "yesterday", "N days ago", "last <weekday>" or "YYYY-MM-DD".
- "payment_hint": the account or payment method if mentioned.
- "ambiguous": true when the amount is missing or it is unclear whether money came in or went out. Then add a short "question" to ask the user.

Categories and subcategories:
${taxonomyBlock()}`;

export const EXTRACTION_EXAMPLES: ChatMessage[] = [
  {
    role: "user",
    content: 'Message: "Spent 450 on dinner with friends."'
  },
  {
    role: "assistant",
    content: '{"type":"expense","amount":450,"description":"Dinner with friends","category":"food","subcategory":"dining_out","date":"today"}'
  },
  {
    role: "user",
    content: 'Message: "Kal 450 ka petrol liya using HDFC."'
  },
  {
    role: "assistant",
    content: '{"type":"expense","amount":450,"description":"Petrol","category":"transport","subcategory":"fuel","date":"yesterday","payment_hint":"HDFC"}'
  }
];

export interface PromptContext {
  today: string;
  weekday: string;
  accounts: string[];
  noThink?: boolean;
}

export function buildExtractionMessages(text: string, ctx: PromptContext): ChatMessage[] {
  const accounts = ctx.accounts.length ? ctx.accounts.join(", ") : "none";
  const system = `${EXTRACTION_SYSTEM_PROMPT}${ctx.noThink ? " /no_think" : ""}`;
  return [
    { role: "system", content: system },
    ...EXTRACTION_EXAMPLES,
    {
      role: "user",
      content: `Today is ${ctx.today} (${ctx.weekday}). User accounts: ${accounts}.\nMessage: ${JSON.stringify(text)}`
    }
  ];
}

/** Extract the first JSON object from a model reply (tolerates prose and <think> blocks). */
export function extractJsonObject(text: string): string | null {
  const cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/<think>[\s\S]*$/gi, "").trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
  const candidate = fenced ? fenced[1]! : cleaned;
  const start = candidate.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') inString = !inString;
    if (inString) continue;
    if (ch === "{") depth++;
    if (ch === "}") {
      depth--;
      if (depth === 0) return candidate.slice(start, i + 1);
    }
  }
  return null;
}

/** Parse and validate a model reply. Returns null when the reply is not usable JSON. */
export function parseLlmExtraction(reply: string): LlmExtractionOutput | null {
  const json = extractJsonObject(reply);
  if (!json) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  const result = llmExtractionSchema.safeParse(raw);
  if (!result.success) return null;
  // Every key is optional, so an echoed prompt fragment would otherwise pass
  // validation. A usable reply names at least a type or an amount.
  if (result.data.type === undefined || result.data.type === null) {
    if (result.data.amount === undefined || result.data.amount === null || result.data.amount === "") return null;
  }
  return result.data;
}

function parseAmount(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? Math.round(value * 100) : null;
  const cleaned = value.replace(/[₹$€£,\s]/g, "").toLowerCase();
  const m = /^(\d+(?:\.\d+)?)\s*(k|thousand|lakh|lakhs|crore|crores|cr)?$/.exec(cleaned);
  if (!m) return null;
  const base = Number(m[1]);
  const mult = ({ k: 1e3, thousand: 1e3, lakh: 1e5, lakhs: 1e5, crore: 1e7, crores: 1e7, cr: 1e7 } as Record<string, number>)[m[2] ?? ""] ?? 1;
  return Number.isFinite(base) && base > 0 ? majorToMinor(base * mult) : null;
}

export interface LlmToExtractionContext {
  today: string;
  baseCurrency?: "INR";
}

/** Convert a validated model reply into the shared Extraction shape. */
export function fromLlmOutput(output: LlmExtractionOutput, ctx: LlmToExtractionContext): Extraction {
  const type: ExtractedType = output.type ?? "unclear";
  const amountMinor = parseAmount(output.amount);
  const dateExpr = parseDatePhrase(output.date ?? null) ?? { kind: "today" as const };
  let categoryId: string | null = output.category ?? null;
  let subcategoryId: string | null = null;
  if (output.subcategory) {
    const resolved = subcategoryById(output.subcategory);
    if (resolved && (!categoryId || resolved.parent.id === categoryId)) {
      categoryId = resolved.parent.id;
      subcategoryId = resolved.sub.id;
    }
  }
  if (categoryId && !categoryById(categoryId)) categoryId = null;
  const ambiguous = output.ambiguous === true || amountMinor === null || type === "unclear";
  return {
    source: "llm",
    type,
    amountMinor,
    currency: ctx.baseCurrency ?? "INR",
    dateExpr,
    dateConfidence: output.date ? "high" : "low",
    merchant: output.merchant?.trim() || null,
    description: output.description?.trim() || "",
    categoryId,
    subcategoryId,
    paymentHint: output.payment_hint?.trim() || null,
    tags: [],
    recurringHint: null,
    confidence: typeof output.confidence === "number" ? output.confidence : 0.5,
    ambiguous,
    ambiguity: ambiguous ? (amountMinor === null ? "amount" : "type") : null,
    question: output.question?.trim() || (ambiguous ? (amountMinor === null ? "How much was it?" : "Was this money spent or received?") : null)
  };
}

/**
 * Merge the deterministic parse with the model's reading. Deterministic facts
 * (amount, explicit date, account names) win; the model refines type, category,
 * merchant and description when it is confident.
 */
export function mergeExtractions(rules: Extraction, llm: Extraction | null): Extraction {
  if (!llm) return rules;
  const type = rules.type !== "unclear" ? rules.type : llm.type;
  const amountMinor = rules.amountMinor ?? llm.amountMinor;
  const dateExpr = rules.dateConfidence === "high" ? rules.dateExpr : llm.dateConfidence === "high" ? llm.dateExpr : rules.dateExpr;
  const dateConfidence = rules.dateConfidence === "high" || llm.dateConfidence === "high" ? "high" : "low";
  const llmCategoryValid = !!llm.categoryId && type !== "transfer" && type !== "unclear" && type !== "goal_contribution";
  const preferLlmCategory = llmCategoryValid && (llm.confidence >= 0.6 || !rules.categoryId);
  const ambiguous = rules.ambiguous || llm.ambiguous || amountMinor === null || type === "unclear";
  const ambiguity = amountMinor === null ? "amount" : type === "unclear" ? "type" : rules.ambiguity ?? llm.ambiguity;
  return {
    source: "hybrid",
    type,
    amountMinor,
    currency: rules.currency,
    dateExpr,
    dateConfidence,
    merchant: llm.merchant ?? rules.merchant,
    description: llm.description || rules.description,
    categoryId: preferLlmCategory ? llm.categoryId : rules.categoryId ?? llm.categoryId ?? null,
    subcategoryId: preferLlmCategory ? llm.subcategoryId : rules.subcategoryId ?? llm.subcategoryId ?? null,
    paymentHint: rules.paymentHint ?? llm.paymentHint,
    tags: rules.tags,
    recurringHint: rules.recurringHint,
    confidence: Math.max(rules.confidence, Math.min(0.95, llm.confidence)),
    ambiguous,
    ambiguity,
    question: ambiguous ? rules.question ?? llm.question : null
  };
}
