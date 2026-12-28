/**
 * Turns an interpretation (rules, model or both) into an editable draft and
 * a validated ledger input. Nothing here writes to the database: the draft is
 * what the user sees, changes and confirms.
 */
import { ACCOUNT_HINTS } from "@/config/merchants";
import { resolveDateExpr } from "@/lib/transactions/interpreter/resolve";
import type { Extraction } from "@/lib/transactions/interpreter/types";
import type { TransactionInput } from "@/lib/validation/schemas";
import type { Account, CurrencyCode, TxSource, TxType } from "@/types/finance";

export interface EntryDraft {
  type: TxType;
  amountMinor: number | null;
  currency: CurrencyCode;
  date: string;
  time: string | null;
  accountId: string;
  counterAccountId: string | null;
  /** Only meaningful for balance adjustments. */
  direction: "in" | "out" | null;
  categoryId: string | null;
  subcategoryId: string | null;
  merchant: string | null;
  description: string;
  tags: string[];
  note: string | null;
  goalId: string | null;
  /** Set when the text asked for a repetition; a series is created after saving. */
  recurring: "weekly" | "monthly" | "yearly" | null;
}

export interface DraftContext {
  accounts: Account[];
  today: string;
  /** Where entries go when the text names no account. */
  defaultAccountId: string;
  baseCurrency: CurrencyCode;
  originalText: string;
}

export function emptyDraft(ctx: Pick<DraftContext, "defaultAccountId" | "baseCurrency" | "today">): EntryDraft {
  return {
    type: "expense",
    amountMinor: null,
    currency: ctx.baseCurrency,
    date: ctx.today,
    time: null,
    accountId: ctx.defaultAccountId,
    counterAccountId: null,
    direction: null,
    categoryId: null,
    subcategoryId: null,
    merchant: null,
    description: "",
    tags: [],
    note: null,
    goalId: null,
    recurring: null
  };
}

function sameName(a: string, b: string): boolean {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  return x === y || (x.length >= 4 && y.includes(x)) || (y.length >= 4 && x.includes(y));
}

/** Maps "HDFC", "credit card", "cash" or an account name to one of the user's accounts. */
export function resolveAccountHint(hint: string | null | undefined, accounts: Account[], fallbackId: string | null): string | null {
  const active = accounts.filter((account) => !account.archived);
  if (hint) {
    const named = active.find((account) => sameName(account.name, hint));
    if (named) return named.id;
    const config = ACCOUNT_HINTS.find((entry) => sameName(entry.name, hint));
    const typed = config?.type ? active.find((account) => account.type === config.type) : undefined;
    if (typed) return typed.id;
  }
  return fallbackId;
}

const CARD_PAYMENT = /\b(?:credit card (?:bill|payment|due|outstanding)|card bill|card payment|paid (?:my |the )?card|(?:paid|towards|to) (?:my |the |our )?(?:\w+ )?credit card)\b/i;
const CASH_WITHDRAWAL = /\b(?:withdrew|withdraw(?:al)?|cash out|atm)\b/i;
const INVESTMENT = /\b(?:sip|ppf|fd|rd|mutual fund|index fund|stocks?|shares?|fixed deposit|recurring deposit|broker|demat|nps|investment)\b/i;
const LOAN = /\b(?:loan|emi)\b/i;

/**
 * The second account of a transfer, repayment or loan, when the text implies
 * one: card bill → the credit card, ATM withdrawal → cash, SIP → investments.
 */
export function findCounterAccount(text: string, type: TxType, accounts: Account[], paymentHint: string | null): string | null {
  const active = accounts.filter((account) => !account.archived);
  const first = (accountType: Account["type"]): string | null => active.find((account) => account.type === accountType)?.id ?? null;
  if (type === "loan_repayment") {
    const named = active.find((account) => account.type === "loan" && account.name.toLowerCase().split(/\s+/).some((word) => word.length > 3 && text.toLowerCase().includes(word)));
    return named?.id ?? first("loan");
  }
  if (type === "transfer") {
    // "to <Account name>" wins over every guess.
    const named = active.find((account) => new RegExp(`\\b(?:to|into)\\s+${account.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text));
    if (named && named.id !== resolveAccountHint(paymentHint, accounts, null)) return named.id;
    if (CARD_PAYMENT.test(text)) return first("credit_card");
    if (CASH_WITHDRAWAL.test(text)) return first("cash");
    if (INVESTMENT.test(text)) return first("investment") ?? first("fixed_deposit");
  }
  if (type === "loan_disbursement") {
    const named = active.find((account) => account.type === "loan" && account.name.toLowerCase().split(/\s+/).some((word) => word.length > 3 && text.toLowerCase().includes(word)));
    return named?.id ?? first("loan");
  }
  return null;
}

/** Builds the draft shown in the entry preview. */
export function draftFromExtraction(extraction: Extraction, ctx: DraftContext): EntryDraft {
  const draft = emptyDraft(ctx);
  draft.type = extraction.type === "unclear" ? "expense" : extraction.type;
  draft.amountMinor = extraction.amountMinor;
  draft.currency = extraction.currency;
  draft.date = resolveDateExpr(extraction.dateExpr, ctx.today);
  draft.merchant = extraction.merchant;
  draft.description = extraction.description || extraction.merchant || "";
  draft.tags = [...extraction.tags];
  draft.recurring = extraction.recurringHint;
  draft.accountId = resolveAccountHint(extraction.paymentHint, ctx.accounts, ctx.defaultAccountId) ?? ctx.defaultAccountId;

  const carriesCategory = extraction.type === "expense" || extraction.type === "income" || extraction.type === "refund" || extraction.type === "reimbursement" || extraction.type === "loan_disbursement" || extraction.type === "unclear";
  if (carriesCategory) {
    draft.categoryId = extraction.categoryId;
    draft.subcategoryId = extraction.subcategoryId;
  }
  draft.counterAccountId = findCounterAccount(ctx.originalText, draft.type, ctx.accounts, extraction.paymentHint);
  return draft;
}

export function draftToInput(draft: EntryDraft, source: TxSource, extra: Partial<TransactionInput> = {}): TransactionInput {
  return {
    amountMinor: draft.amountMinor ?? 0,
    currency: draft.currency,
    type: draft.type,
    categoryId: draft.categoryId,
    subcategoryId: draft.subcategoryId,
    merchant: draft.merchant?.trim() || null,
    description: draft.description.trim() || fallbackDescription(draft),
    date: draft.date,
    time: draft.time,
    accountId: draft.accountId,
    counterAccountId: draft.counterAccountId,
    direction: draft.type === "adjustment" ? (draft.direction ?? "out") : null,
    tags: draft.tags,
    note: draft.note?.trim() || null,
    goalId: draft.goalId,
    source,
    ...extra
  };
}

export function fallbackDescription(draft: Pick<EntryDraft, "type" | "categoryId">): string {
  if (draft.type === "transfer") return "Transfer";
  if (draft.type === "refund") return "Refund";
  if (draft.type === "reimbursement") return "Reimbursement";
  if (draft.type === "loan_disbursement") return "Loan received";
  if (draft.type === "loan_repayment") return "Loan repayment";
  if (draft.type === "goal_contribution") return "Goal contribution";
  if (draft.type === "goal_withdrawal") return "Goal withdrawal";
  if (draft.type === "adjustment") return "Balance adjustment";
  return "Transaction";
}

/** Types that may carry a spending or income category. */
export const CATEGORISED_TYPES: ReadonlySet<TxType> = new Set<TxType>(["expense", "income", "refund", "reimbursement", "loan_disbursement"]);
/** Types that need a second account. */
export const TWO_ACCOUNT_TYPES: ReadonlySet<TxType> = new Set<TxType>(["transfer", "loan_disbursement", "loan_repayment"]);

/** Switches the draft to another type, dropping the details that no longer apply. */
export function withType(draft: EntryDraft, type: TxType, fallbackGoalId: string | null = null): EntryDraft {
  return {
    ...draft,
    type,
    categoryId: CATEGORISED_TYPES.has(type) ? draft.categoryId : null,
    subcategoryId: CATEGORISED_TYPES.has(type) ? draft.subcategoryId : null,
    counterAccountId: TWO_ACCOUNT_TYPES.has(type) ? draft.counterAccountId : null,
    goalId: type === "goal_contribution" || type === "goal_withdrawal" ? (draft.goalId ?? fallbackGoalId) : null,
    direction: type === "adjustment" ? (draft.direction ?? "out") : null
  };
}

/** True when the draft has everything its type needs before it can be saved. */
export function draftIssues(draft: EntryDraft): string[] {
  const issues: string[] = [];
  if (draft.amountMinor === null || draft.amountMinor <= 0) issues.push("Enter an amount");
  if (!draft.accountId) issues.push("Pick an account");
  if ((draft.type === "transfer" || draft.type === "loan_disbursement" || draft.type === "loan_repayment") && !draft.counterAccountId) {
    issues.push(draft.type === "transfer" ? "Pick where the money went" : "Pick the loan account");
  }
  if ((draft.type === "goal_contribution" || draft.type === "goal_withdrawal") && !draft.goalId) issues.push("Pick a goal");
  return issues;
}
