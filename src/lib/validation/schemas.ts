/**
 * Zod schemas: the single validation boundary for everything that enters the
 * ledger, whether it comes from a form, the companion, a CSV import or a
 * backup file. The database layer only accepts values that passed these.
 */
import { z } from "zod";
import { allCategories } from "@/config/categories";
import { CURRENCIES } from "@/config/currencies";
import type { CurrencyCode } from "@/types/finance";
import { isValidDateKey } from "@/lib/utils/date";

const CATEGORY_IDS = allCategories().map((c) => c.id) as [string, ...string[]];
const SUBCATEGORY_IDS = allCategories().flatMap((c) => c.subcategories.map((s) => s.id)) as [string, ...string[]];
const CURRENCY_CODES = Object.keys(CURRENCIES) as [CurrencyCode, ...CurrencyCode[]];

export const dateKeySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((v) => isValidDateKey(v), "Not a real calendar date");

export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm").nullable().optional();

/**
 * Shared safe-integer monetary primitives.
 *
 * `.int()` alone accepts 2^53, where JavaScript addition stops being exact, so
 * EVERY monetary field refines on `Number.isSafeInteger`. One shared
 * definition (never a re-invented `.int().min(0)`) keeps the rule uniform for
 * positive amounts, non-negative amounts (zero is legitimate for opening
 * balances, valuations and optional savings) and anything restored from a
 * backup file.
 */
const safeIntegerRefine = { message: "Amount is too large to store exactly" } as const;

/** Positive amount in minor units (paise). The default for money a user enters. */
export const minorSchema = z
  .number()
  .int()
  .positive()
  .refine((v) => Number.isSafeInteger(v), safeIntegerRefine);

/** Amount in minor units that may also be zero (opening balance, savings, valuation). */
export const minorNonNegativeSchema = z
  .number()
  .int()
  .min(0)
  .refine((v) => Number.isSafeInteger(v), safeIntegerRefine);

export const currencySchema = z.enum(CURRENCY_CODES);

/* ------------------------------------------------------------------ */
/* Accounts                                                            */
/* ------------------------------------------------------------------ */

export const accountTypes = ["cash", "savings", "current", "credit_card", "wallet", "investment", "fixed_deposit", "loan", "other_asset", "liability"] as const;

export const accountInputSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1, "Give the account a name").max(60),
  type: z.enum(accountTypes),
  currency: currencySchema,
  openingMinor: minorNonNegativeSchema,
  creditLimitMinor: minorSchema.nullable().optional(),
  institution: z.string().trim().max(80).nullable().optional(),
  billingDay: z.number().int().min(1).max(28).nullable().optional(),
  note: z.string().trim().max(300).nullable().optional(),
  includeInNetWorth: z.boolean(),
  archived: z.boolean(),
  valuationMode: z.enum(["ledger", "manual"])
});
export type AccountInput = z.infer<typeof accountInputSchema>;

export const valuationInputSchema = z.object({
  accountId: z.string().min(1),
  date: dateKeySchema,
  valueMinor: minorNonNegativeSchema,
  note: z.string().trim().max(300).nullable()
});
export type ValuationInput = z.infer<typeof valuationInputSchema>;

/* ------------------------------------------------------------------ */
/* Transactions                                                        */
/* ------------------------------------------------------------------ */

export const txTypes = ["expense", "income", "transfer", "refund", "reimbursement", "loan_disbursement", "loan_repayment", "goal_contribution", "goal_withdrawal", "adjustment"] as const;
export const txSources = ["manual", "companion", "import", "recurring", "bill", "goal", "adjustment", "demo"] as const;

export const transactionInputSchema = z
  .object({
    id: z.string().min(1).optional(),
    amountMinor: minorSchema,
    currency: currencySchema,
    type: z.enum(txTypes),
    categoryId: z.enum(CATEGORY_IDS).nullable().optional(),
    subcategoryId: z.enum(SUBCATEGORY_IDS).nullable().optional(),
    merchant: z.string().trim().max(80).nullable().optional(),
    description: z.string().trim().max(200),
    date: dateKeySchema,
    time: timeSchema,
    accountId: z.string().min(1, "Pick an account"),
    counterAccountId: z.string().min(1).nullable().optional(),
    direction: z.enum(["in", "out"]).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(30)).max(12).optional(),
    allocation: z.string().trim().max(40).nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
    parentId: z.string().min(1).nullable().optional(),
    seriesId: z.string().min(1).nullable().optional(),
    billId: z.string().min(1).nullable().optional(),
    goalId: z.string().min(1).nullable().optional(),
    importId: z.string().min(1).nullable().optional(),
    source: z.enum(txSources),
    dedupeKey: z.string().min(1).nullable().optional()
  })
  .superRefine((tx, ctx) => {
    if (tx.type === "transfer") {
      if (!tx.counterAccountId) ctx.addIssue({ code: "custom", path: ["counterAccountId"], message: "A transfer needs a destination account" });
      else if (tx.counterAccountId === tx.accountId) ctx.addIssue({ code: "custom", path: ["counterAccountId"], message: "Source and destination must differ" });
    }
    if (tx.type === "loan_disbursement" && !tx.counterAccountId) {
      ctx.addIssue({ code: "custom", path: ["counterAccountId"], message: "Pick the loan this money was borrowed from" });
    }
    if (tx.type === "adjustment" && !tx.direction) {
      ctx.addIssue({ code: "custom", path: ["direction"], message: "Choose whether the balance goes up or down" });
    }
    if ((tx.type === "goal_contribution" || tx.type === "goal_withdrawal") && !tx.goalId) {
      ctx.addIssue({ code: "custom", path: ["goalId"], message: "Pick the goal this money belongs to" });
    }
    if (tx.subcategoryId && !tx.categoryId) ctx.addIssue({ code: "custom", path: ["categoryId"], message: "Pick a category for the subcategory" });
  });
export type TransactionInput = z.infer<typeof transactionInputSchema>;

/** What the companion proposes after interpretation; still needs the user's confirmation. */
export const proposalSchema = z.object({
  amountMinor: minorSchema,
  type: z.enum(txTypes),
  categoryId: z.enum(CATEGORY_IDS).nullable().optional(),
  subcategoryId: z.enum(SUBCATEGORY_IDS).nullable().optional(),
  merchant: z.string().trim().max(80).nullable().optional(),
  description: z.string().trim().max(200),
  date: dateKeySchema,
  accountId: z.string().min(1)
});
export type Proposal = z.infer<typeof proposalSchema>;

/* ------------------------------------------------------------------ */
/* Recurring, budgets, goals, bills                                    */
/* ------------------------------------------------------------------ */

export const recurringInputSchema = z
  .object({
    id: z.string().min(1).optional(),
    name: z.string().trim().min(1).max(80),
    type: z.enum(["expense", "income", "transfer", "loan_repayment"]),
    amountMinor: minorSchema,
    currency: currencySchema,
    categoryId: z.enum(CATEGORY_IDS).nullable().optional(),
    subcategoryId: z.enum(SUBCATEGORY_IDS).nullable().optional(),
    merchant: z.string().trim().max(80).nullable().optional(),
    description: z.string().trim().max(200),
    accountId: z.string().min(1),
    counterAccountId: z.string().min(1).nullable().optional(),
    frequency: z.enum(["weekly", "monthly", "quarterly", "yearly"]),
    interval: z.number().int().min(1).max(12),
    dayOfMonth: z.number().int().min(1).max(28).nullable().optional(),
    weekday: z.number().int().min(0).max(6).nullable().optional(),
    startDate: dateKeySchema,
    endDate: dateKeySchema.nullable().optional(),
    active: z.boolean()
  })
  .superRefine((series, ctx) => {
    // Same rules as one-off transactions: money that moves between two
    // accounts needs both, and they must differ.
    if ((series.type === "transfer" || series.type === "loan_repayment") && !series.counterAccountId) {
      ctx.addIssue({ code: "custom", path: ["counterAccountId"], message: "This series needs the other account" });
    }
    if (series.counterAccountId && series.counterAccountId === series.accountId) {
      ctx.addIssue({ code: "custom", path: ["counterAccountId"], message: "Source and destination must differ" });
    }
  });
export type RecurringInput = z.infer<typeof recurringInputSchema>;

export const budgetInputSchema = z
  .object({
    id: z.string().min(1).optional(),
    name: z.string().trim().min(1).max(80),
    period: z.enum(["monthly", "weekly", "custom"]),
    amountMinor: minorSchema,
    currency: currencySchema,
    categoryId: z.enum(CATEGORY_IDS).nullable().optional(),
    subcategoryId: z.enum(SUBCATEGORY_IDS).nullable().optional(),
    strategy: z.enum(["simple", "zero_based", "savings_first"]),
    savingsMinor: minorNonNegativeSchema.nullable().optional(),
    rollover: z.boolean(),
    rolloverStart: dateKeySchema.nullable().optional(),
    startDate: dateKeySchema.nullable().optional(),
    endDate: dateKeySchema.nullable().optional(),
    allocations: z.array(z.object({ id: z.string().min(1), name: z.string().trim().min(1).max(60), amountMinor: minorSchema })).max(12),
    active: z.boolean()
  })
  .refine((b) => !b.startDate || !b.endDate || b.startDate <= b.endDate, { message: "End date must be after the start date", path: ["endDate"] });
export type BudgetInput = z.infer<typeof budgetInputSchema>;

export const goalInputSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(80),
  kind: z.enum(["emergency_fund", "travel", "education", "electronics", "vehicle", "home", "debt_repayment", "custom"]),
  targetMinor: minorSchema,
  currency: currencySchema,
  targetDate: dateKeySchema.nullable().optional(),
  accountId: z.string().min(1).nullable().optional(),
  note: z.string().trim().max(300).nullable().optional(),
  archived: z.boolean().optional()
});
export type GoalInput = z.infer<typeof goalInputSchema>;

export const billInputSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().trim().min(1).max(80),
  kind: z.enum(["rent", "utilities", "internet", "mobile", "insurance", "subscription", "emi", "credit_card", "membership", "income", "other"]),
  amountMinor: minorSchema,
  currency: currencySchema,
  frequency: z.enum(["weekly", "monthly", "quarterly", "half_yearly", "yearly"]),
  interval: z.number().int().min(1).max(12),
  dueDay: z.number().int().min(1).max(28).nullable().optional(),
  dueMonth: z.number().int().min(1).max(12).nullable().optional(),
  weekday: z.number().int().min(0).max(6).nullable().optional(),
  startDate: dateKeySchema,
  endDate: dateKeySchema.nullable().optional(),
  categoryId: z.enum(CATEGORY_IDS).nullable().optional(),
  accountId: z.string().min(1),
  active: z.boolean(),
  note: z.string().trim().max(300).nullable().optional()
});
export type BillInput = z.infer<typeof billInputSchema>;

export const settingsPatchSchema = z.object({
  country: z.string().min(2).max(4).optional(),
  baseCurrency: currencySchema.optional(),
  locale: z.string().max(20).optional(),
  fyStartMonth: z.number().int().min(1).max(12).optional(),
  paydayDay: z.number().int().min(1).max(28).optional(),
  monthlyIncomeMinor: minorSchema.nullable().optional(),
  onboardingComplete: z.boolean().optional(),
  onboardingStep: z.number().int().min(0).max(10).optional(),
  demoData: z.boolean().optional(),
  lockEnabled: z.boolean().optional(),
  pinHash: z.string().nullable().optional(),
  pinSalt: z.string().nullable().optional(),
  biometricEnabled: z.boolean().optional(),
  memoryEnabled: z.boolean().optional(),
  selectedModelId: z.string().nullable().optional(),
  companionIntroSeen: z.boolean().optional()
});
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

/* ------------------------------------------------------------------ */
/* Backups                                                             */
/* ------------------------------------------------------------------ */

export const BACKUP_FORMAT = "artha-backup";
export const BACKUP_VERSION = 1;

/** Shape of an exported backup. Restore accepts this shape only. */
export const backupFileSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  exportedAt: z.string(),
  settings: z.record(z.string(), z.unknown()),
  data: z.object({
    accounts: z.array(z.record(z.string(), z.unknown())),
    valuations: z.array(z.record(z.string(), z.unknown())),
    transactions: z.array(z.record(z.string(), z.unknown())),
    recurringSeries: z.array(z.record(z.string(), z.unknown())),
    budgets: z.array(z.record(z.string(), z.unknown())),
    goals: z.array(z.record(z.string(), z.unknown())),
    bills: z.array(z.record(z.string(), z.unknown())),
    billPayments: z.array(z.record(z.string(), z.unknown()))
  })
});
export type BackupFile = z.infer<typeof backupFileSchema>;
