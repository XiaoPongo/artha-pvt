/**
 * ARTHA domain types.
 *
 * All amounts are integers in the currency's minor unit (paise for INR).
 * All dates are local calendar dates encoded as `YYYY-MM-DD` strings so that
 * period arithmetic never depends on time zones or daylight saving.
 */

export type CurrencyCode =
  | "INR"
  | "USD"
  | "EUR"
  | "GBP"
  | "AED"
  | "SGD"
  | "AUD"
  | "CAD"
  | "JPY";

/* ------------------------------------------------------------------ */
/* Accounts                                                           */
/* ------------------------------------------------------------------ */

export type AccountType =
  | "cash"
  | "savings"
  | "current"
  | "credit_card"
  | "wallet"
  | "investment"
  | "fixed_deposit"
  | "loan"
  | "other_asset"
  | "liability";

/**
 * Asset accounts hold money you own. Liability accounts hold money you owe
 * (a positive balance on a credit card means outstanding dues).
 */
export type AccountKind = "asset" | "liability";

export type ValuationMode = "ledger" | "manual";

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  currency: CurrencyCode;
  /** Opening balance in minor units. Positive = owned (assets) or owed (liabilities). */
  openingMinor: number;
  /** For credit cards: total limit in minor units. */
  creditLimitMinor: number | null;
  institution: string | null;
  /** Billing day for credit cards (1–28). */
  billingDay: number | null;
  note: string | null;
  includeInNetWorth: boolean;
  archived: boolean;
  /**
   * `ledger` balances are computed from transactions. `manual` balances come
   * from the latest valuation entry (property, vehicles, investment portfolios).
   */
  valuationMode: ValuationMode;
  createdAt: number;
  updatedAt: number;
}

/** A manual valuation snapshot for a `manual` valuation account. */
export interface ValuationEntry {
  id: string;
  accountId: string;
  date: string;
  valueMinor: number;
  note: string | null;
  createdAt: number;
}

/* ------------------------------------------------------------------ */
/* Transactions                                                       */
/* ------------------------------------------------------------------ */

export type TxType =
  | "expense"
  | "income"
  | "transfer"
  | "refund"
  | "reimbursement"
  | "loan_disbursement"
  | "loan_repayment"
  | "goal_contribution"
  | "goal_withdrawal"
  | "adjustment";

export type TxSource =
  | "manual"
  | "companion"
  | "import"
  | "recurring"
  | "bill"
  | "goal"
  | "adjustment"
  | "demo";

export interface Transaction {
  id: string;
  /** Always a positive integer in minor units. Direction is implied by `type`. */
  amountMinor: number;
  currency: CurrencyCode;
  type: TxType;
  categoryId: string | null;
  subcategoryId: string | null;
  merchant: string | null;
  description: string;
  /** Local calendar date `YYYY-MM-DD`. */
  date: string;
  /** Optional local time `HH:mm`. */
  time: string | null;
  /**
   * Primary account: pays for expenses, receives income and refunds, and is
   * the source for transfers and repayments.
   */
  accountId: string;
  /** Second account for transfers, loans, card payments and goal contributions. */
  counterAccountId: string | null;
  /** Only meaningful for `adjustment`. */
  direction: "in" | "out" | null;
  tags: string[];
  allocation: string | null;
  note: string | null;
  /** Split children reference their parent. */
  parentId: string | null;
  seriesId: string | null;
  billId: string | null;
  goalId: string | null;
  importId: string | null;
  source: TxSource;
  /** Fingerprint used to block duplicate submissions of the same entry. */
  dedupeKey: string | null;
  createdAt: number;
  updatedAt: number;
}

/* ------------------------------------------------------------------ */
/* Recurring series                                                   */
/* ------------------------------------------------------------------ */

export type RecurrenceFrequency = "weekly" | "monthly" | "quarterly" | "yearly";

export interface RecurringSeries {
  id: string;
  name: string;
  type: TxType;
  amountMinor: number;
  currency: CurrencyCode;
  categoryId: string | null;
  subcategoryId: string | null;
  merchant: string | null;
  description: string;
  accountId: string;
  counterAccountId: string | null;
  frequency: RecurrenceFrequency;
  /** Every N weeks / months / years. */
  interval: number;
  /** Day of month (1–28) for monthly/quarterly/yearly series. */
  dayOfMonth: number | null;
  /** 0 = Sunday … 6 = Saturday, for weekly series. */
  weekday: number | null;
  startDate: string;
  endDate: string | null;
  /** Last date for which an instance has been generated. */
  lastGeneratedDate: string | null;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

/* ------------------------------------------------------------------ */
/* Budgets                                                            */
/* ------------------------------------------------------------------ */

export type BudgetPeriod = "monthly" | "weekly" | "custom";
export type BudgetStrategy = "simple" | "zero_based" | "savings_first";

export interface BudgetAllocation {
  id: string;
  name: string;
  amountMinor: number;
}

export interface Budget {
  id: string;
  name: string;
  period: BudgetPeriod;
  amountMinor: number;
  currency: CurrencyCode;
  /** `null` means the budget covers overall spending. */
  categoryId: string | null;
  subcategoryId: string | null;
  strategy: BudgetStrategy;
  /** For savings-first budgets: the amount set aside before any spending. */
  savingsMinor: number | null;
  rollover: boolean;
  /** Rollover accumulates from this month onwards. */
  rolloverStart: string | null;
  startDate: string | null;
  endDate: string | null;
  /** Named shares of the budget (for example "Household" / "Personal"). */
  allocations: BudgetAllocation[];
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

/* ------------------------------------------------------------------ */
/* Goals                                                              */
/* ------------------------------------------------------------------ */

export type GoalKind =
  | "emergency_fund"
  | "travel"
  | "education"
  | "electronics"
  | "vehicle"
  | "home"
  | "debt_repayment"
  | "custom";

export interface Goal {
  id: string;
  name: string;
  kind: GoalKind;
  targetMinor: number;
  currency: CurrencyCode;
  targetDate: string | null;
  /** Account that receives contributions. `null` keeps the goal as a virtual vault. */
  accountId: string | null;
  note: string | null;
  archived: boolean;
  createdAt: number;
  updatedAt: number;
}

/* ------------------------------------------------------------------ */
/* Bills                                                              */
/* ------------------------------------------------------------------ */

export type BillKind =
  | "rent"
  | "utilities"
  | "internet"
  | "mobile"
  | "insurance"
  | "subscription"
  | "emi"
  | "credit_card"
  | "membership"
  | "income"
  | "other";

export type BillFrequency = "weekly" | "monthly" | "quarterly" | "half_yearly" | "yearly";

export interface Bill {
  id: string;
  name: string;
  kind: BillKind;
  amountMinor: number;
  currency: CurrencyCode;
  frequency: BillFrequency;
  interval: number;
  /** Day of month (1–28) for monthly-like schedules. */
  dueDay: number | null;
  /** Month (1–12) for yearly schedules. */
  dueMonth: number | null;
  /** 0 = Sunday … 6 = Saturday for weekly schedules. */
  weekday: number | null;
  startDate: string;
  endDate: string | null;
  categoryId: string | null;
  accountId: string;
  active: boolean;
  note: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface BillPayment {
  id: string;
  billId: string;
  transactionId: string;
  /** Scheduled due date this payment settles. */
  dueDate: string;
  paidOn: string;
  amountMinor: number;
}

/* ------------------------------------------------------------------ */
/* Imports and audit                                                  */
/* ------------------------------------------------------------------ */

export interface ImportBatch {
  id: string;
  fileName: string;
  source: "csv" | "json" | "backup" | "demo";
  importedAt: number;
  count: number;
}

export type AuditAction = "create" | "update" | "delete" | "restore" | "purge";

export interface AuditEntry {
  id: string;
  at: number;
  action: AuditAction;
  entity: string;
  entityId: string;
  source: TxSource | "system";
  before: unknown;
  after: unknown;
}

/* ------------------------------------------------------------------ */
/* Settings                                                           */
/* ------------------------------------------------------------------ */

export interface AppSettings {
  id: "app";
  country: string;
  baseCurrency: CurrencyCode;
  locale: string;
  /** Indian financial year starts in April (month 4). */
  fyStartMonth: number;
  /** Day of month on which income typically arrives (1–28). */
  paydayDay: number;
  /** Configured monthly income in minor units, or null when not set. */
  monthlyIncomeMinor: number | null;
  onboardingComplete: boolean;
  onboardingStep: number;
  demoData: boolean;
  lockEnabled: boolean;
  pinHash: string | null;
  pinSalt: string | null;
  biometricEnabled: boolean;
  memoryEnabled: boolean;
  selectedModelId: string | null;
  companionIntroSeen: boolean;
  createdAt: number;
  updatedAt: number;
}

/* ------------------------------------------------------------------ */
/* Companion memory                                                   */
/* ------------------------------------------------------------------ */

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export type MessageKind = "text" | "proposal" | "answer" | "clarification" | "reflection";

export interface Message {
  id: string;
  conversationId: string;
  role: "user" | "assistant";
  kind: MessageKind;
  text: string;
  /** Structured payload (proposed transaction, computed answer facts…). */
  payload: unknown;
  createdAt: number;
}
