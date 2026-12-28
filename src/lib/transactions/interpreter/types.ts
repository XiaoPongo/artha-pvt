import type { CurrencyCode, TxType } from "@/types/finance";

/**
 * Normalised interpretation of a natural-language entry. Both the rule-based
 * parser and a local LLM produce this shape; the ledger only ever receives a
 * validated, user-confirmed version of it.
 */

export type ExtractedType = TxType | "unclear";

export type DateExpr =
  | { kind: "today" }
  | { kind: "yesterday" }
  | { kind: "days_ago"; days: number }
  | { kind: "days_ahead"; days: number }
  | { kind: "last_weekday"; weekday: number }
  | { kind: "absolute"; date: string }
  | { kind: "day_of_month"; day: number; month: number | null; year: number | null }
  | { kind: "approx_days_ago"; days: number };

export type AmbiguityKind = "split" |  "type" | "amount" | "account" | "counter_account" | "goal" | null;

export interface Extraction {
  source: "rules" | "llm" | "hybrid";
  type: ExtractedType;
  amountMinor: number | null;
  currency: CurrencyCode;
  dateExpr: DateExpr;
  dateConfidence: "high" | "low";
  merchant: string | null;
  description: string;
  categoryId: string | null;
  subcategoryId: string | null;
  paymentHint: string | null;
  tags: string[];
  recurringHint: "weekly" | "monthly" | "yearly" | null;
  confidence: number;
  ambiguous: boolean;
  ambiguity: AmbiguityKind;
  question: string | null;
}

export const EXPENSE_PARENT_IDS = [
  "food",
  "transport",
  "housing",
  "utilities",
  "health",
  "shopping",
  "personal_care",
  "entertainment",
  "education",
  "travel",
  "insurance",
  "family",
  "pets",
  "finance_costs",
  "other"
] as const;

export const INCOME_PARENT_IDS = ["income_salary", "income_freelance", "income_investment", "income_other"] as const;

export const ALL_PARENT_IDS = [...EXPENSE_PARENT_IDS, ...INCOME_PARENT_IDS] as const;

/** Which categories a transaction type may carry. */
export function allowedParents(type: ExtractedType): readonly string[] {
  if (type === "income" || type === "loan_disbursement") return INCOME_PARENT_IDS;
  if (type === "refund" || type === "reimbursement") return EXPENSE_PARENT_IDS;
  if (type === "expense") return EXPENSE_PARENT_IDS;
  return [];
}
