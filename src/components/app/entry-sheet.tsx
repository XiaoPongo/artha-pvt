"use client";

import { useLiveQuery } from "dexie-react-hooks";
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight, Check, Loader2, Sparkles } from "lucide-react";
import type { Account, Goal, TxType } from "@/types/finance";
import { parseWithRules } from "@/lib/transactions/interpreter/rules";
import type { Extraction } from "@/lib/transactions/interpreter/types";
import { createTransaction, type WriteResult } from "@/lib/transactions/service";
import { saveRecurring } from "@/lib/finance/repos";
import { currencyInfo } from "@/config/currencies";
import { draftFromExtraction, draftIssues, draftToInput, withType, CATEGORISED_TYPES, TWO_ACCOUNT_TYPES, type EntryDraft } from "@/lib/app/entry";
import { formatMoney } from "@/lib/finance/money";
import { relativeDateLabel, todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { useAppStore } from "@/lib/app/store";
import { getDb, getMeta, setMeta } from "@/lib/db/schema";
import { useLedger, useSettingsValue, defaultAccount } from "@/lib/db/queries";
import { modelById } from "@/lib/ai/runtime/models";
import { useAiStore } from "@/lib/ai/runtime/store";
import { useEntryRefinement } from "@/lib/ai/runtime/refine";
import { Button } from "@/components/ui/button";
import { AmountInput, Segmented, Toggle } from "@/components/ui/field";
import { Sheet, ConfirmDialog } from "@/components/ui/sheet";
import { toast } from "@/components/ui/feedback";
import { ACCOUNT_TYPE_META, TYPE_META, amountText, categoryIconFor, categoryText, AccountPicker, CategoryPicker } from "@/components/ui/finance";
import { TransactionForm } from "@/components/transactions/transaction-form";

const EXAMPLES = ["Kal 450 ka petrol liya", "Paid ₹1,840 for electricity via UPI", "Got 500 back from my friend", "1.5 lakh annual bonus received"];
const SMART_KEY = "ai.refineEntries";

/** Stand-in used by the refinement hook before anything has been typed. */
const NOTHING_PARSED: Extraction = {
  source: "rules",
  type: "unclear",
  amountMinor: null,
  currency: "INR",
  dateExpr: { kind: "today" },
  dateConfidence: "low",
  merchant: null,
  description: "",
  categoryId: null,
  subcategoryId: null,
  paymentHint: null,
  tags: [],
  recurringHint: null,
  confidence: 0,
  ambiguous: true,
  ambiguity: "type",
  question: null
};

export function EntrySheet() {
  const open = useAppStore((state) => state.entryOpen);
  const prefill = useAppStore((state) => state.entryPrefill);
  const close = useAppStore((state) => state.closeEntry);
  const { data } = useLedger();
  return (
    <Sheet open={open} onClose={close} title="New entry" description="Type it the way you would say it." kind="sheet">
      {open ? <EntryComposer key={prefill ?? "fresh"} initialText={prefill ?? ""} accounts={data.accounts} goals={data.goals} onDone={close} /> : null}
    </Sheet>
  );
}

interface ComposerProps {
  initialText: string;
  accounts: Account[];
  goals: Goal[];
  onDone: () => void;
}

interface QuickAnswer {
  label: string;
  icon?: ReactNode;
  pick: () => void;
}

interface Question {
  text: string;
  quick: QuickAnswer[];
}

function EntryComposer({ initialText, accounts, goals, onDone }: ComposerProps) {
  const budgetShares = [...new Set(useLiveQuery(async () => (await getDb().budgets.toArray()).filter((budget) => budget.active).flatMap((budget) => budget.allocations.map((share) => share.name)), []) ?? [])];
  const [text, setText] = useState(initialText);
  const deferred = useDeferredValue(text);
  const trimmed = deferred.trim();
  const today = todayKey();
  const settings = useSettingsValue().settings;
  const baseCurrency = settings?.baseCurrency ?? "INR";

  const activeAccounts = useMemo(() => accounts.filter((account) => !account.archived), [accounts]);
  const activeGoals = useMemo(() => goals.filter((goal) => !goal.archived), [goals]);
  const fallbackAccount = defaultAccount(accounts)?.id ?? activeAccounts[0]?.id ?? "";
  const parseContext = useMemo(
    () => ({ today, baseCurrency, accounts: activeAccounts.map((account) => ({ name: account.name, type: account.type })) }),
    [today, baseCurrency, activeAccounts]
  );
  const rules = useMemo(() => (trimmed ? parseWithRules(trimmed, parseContext) : null), [trimmed, parseContext]);

  const [smartRefine, setSmartRefine] = useState(true);
  useEffect(() => {
    getMeta<boolean>(SMART_KEY, true).then(setSmartRefine).catch(() => undefined);
  }, []);
  const modelReady = useAiStore((state) => state.status === "ready");
  const loadedId = useAiStore((state) => state.loadedId);
  const modelName = modelById(loadedId)?.label ?? "the on-device model";
  const refinement = useEntryRefinement(text, rules ?? NOTHING_PARSED, { today, accounts: parseContext.accounts.map((account) => account.name) }, modelReady && smartRefine);
  const extraction = refinement.extraction;

  const [draft, setDraft] = useState<EntryDraft | null>(null);
  /** Text the draft was last edited for; a new reading only replaces it for other text. */
  const [editedFor, setEditedFor] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [duplicate, setDuplicate] = useState<WriteResult | null>(null);
  const [picker, setPicker] = useState<"category" | "account" | "counter" | "goal" | "type" | null>(null);
  const [formOpen, setFormOpen] = useState<false | "plain" | "split">(false);
  const [lastAdded, setLastAdded] = useState<string | null>(null);

  // The preview follows the reading (rules, then any model refinement) until the user changes something for this text.
  useEffect(() => {
    if (!rules) {
      setDraft(null);
      return;
    }
    if (editedFor === trimmed) return;
    setDraft(draftFromExtraction(extraction, { accounts, today, defaultAccountId: fallbackAccount, baseCurrency, originalText: trimmed }));
  }, [rules, extraction, editedFor, trimmed, accounts, today, fallbackAccount, baseCurrency]);
  useEffect(() => {
    setAnswers({});
  }, [trimmed]);

  const edit = (patch: Partial<EntryDraft>) => {
    setEditedFor(trimmed);
    setDraft((current) => (current ? { ...current, ...patch } : current));
  };
  const changeType = (type: TxType) => {
    setEditedFor(trimmed);
    setDraft((current) => (current ? withType(current, type, activeGoals[0]?.id ?? null) : current));
    setAnswers((current) => ({ ...current, type: true }));
  };

  const needsCounter = draft ? TWO_ACCOUNT_TYPES.has(draft.type) : false;
  const needsGoal = draft ? draft.type === "goal_contribution" || draft.type === "goal_withdrawal" : false;
  const issues = draft ? draftIssues(draft) : ["Type something above"];
  const accountName = (id: string | null) => activeAccounts.find((account) => account.id === id)?.name ?? null;
  const goalName = (id: string | null) => activeGoals.find((goal) => goal.id === id)?.name ?? null;

  const question = useMemo<Question | null>(() => {
    if (!draft) return null;
    if (needsGoal && !draft.goalId) {
      return {
        text: "Which goal is this for?",
        quick: activeGoals.slice(0, 4).map((goal) => ({ label: goal.name, pick: () => edit({ goalId: goal.id }) }))
      };
    }
    if (needsCounter && !draft.counterAccountId) {
      return {
        text: draft.type === "transfer" ? "Where did the money go?" : "Which loan is this for?",
        quick: activeAccounts
          .filter((account) => account.id !== draft.accountId)
          .slice(0, 4)
          .map((account) => ({ label: account.name, pick: () => edit({ counterAccountId: account.id }) }))
      };
    }
    if (extraction.ambiguous && extraction.ambiguity === "type" && !answers.type) {
      return {
        text: extraction.question ?? "Was this money spent or received?",
        quick: [
          { label: "Money out", icon: <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />, pick: () => changeType("expense") },
          { label: "Money in", icon: <ArrowDownLeft className="h-3.5 w-3.5" aria-hidden />, pick: () => changeType("income") }
        ]
      };
    }
    if (draft.amountMinor === null) return { text: "Add the amount to continue.", quick: [] };
    if (extraction.ambiguous && extraction.ambiguity === "split" && !answers.split) {
      return {
        text: extraction.question ?? "Does this belong to one category, or should it be split?",
        quick: [
          { label: "Keep as one", icon: <Check className="h-3.5 w-3.5" aria-hidden />, pick: () => setAnswers((current) => ({ ...current, split: true })) },
          { label: "Split it", pick: () => setFormOpen("split") }
        ]
      };
    }
    return null;
    // `edit` and `changeType` only call state setters and read state captured by the deps below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, needsGoal, needsCounter, activeGoals, activeAccounts, extraction, answers, trimmed]);

  const statusLine = !rules
    ? null
    : refinement.mode === "hybrid"
      ? { icon: <Sparkles className="h-3.5 w-3.5 text-lime" aria-hidden />, text: `Refined by ${modelName} on this device` }
      : refinement.mode === "refining"
        ? { icon: <Loader2 className="h-3.5 w-3.5 animate-spin text-fg-3" aria-hidden />, text: "Checking with the on-device model…" }
        : { icon: <Check className="h-3.5 w-3.5 text-fg-3" aria-hidden />, text: "Understood on this device" };

  async function persist(current: EntryDraft, force: boolean): Promise<string | null> {
    const input = draftToInput(current, "companion");
    const result = await createTransaction(input, { force });
    if (!result.ok) {
      if (result.duplicates.length > 0 && !force) {
        setDuplicate(result);
        return null;
      }
      toast("Could not add this entry", { body: result.issues[0] ?? result.error, tone: "error" });
      return null;
    }
    if (current.recurring) {
      await saveRecurring({
        name: input.description,
        type: current.type === "loan_repayment" ? "loan_repayment" : current.type === "transfer" ? "transfer" : current.type === "income" ? "income" : "expense",
        amountMinor: input.amountMinor,
        currency: input.currency,
        categoryId: input.categoryId ?? null,
        subcategoryId: input.subcategoryId ?? null,
        merchant: input.merchant ?? null,
        description: input.description,
        accountId: input.accountId,
        counterAccountId: input.counterAccountId ?? null,
        frequency: current.recurring,
        interval: 1,
        dayOfMonth: current.recurring === "monthly" || current.recurring === "yearly" ? Number(current.date.slice(8, 10)) : null,
        weekday: current.recurring === "weekly" ? new Date(`${current.date}T12:00:00`).getDay() : null,
        startDate: current.date,
        endDate: null,
        active: true
      });
    }
    return result.id;
  }

  function addedLine(tx: { amountMinor: number; currency: EntryDraft["currency"]; type: TxType; direction: "in" | "out" | null; description: string; categoryId: string | null; subcategoryId: string | null }): string {
    const summary = CATEGORISED_TYPES.has(tx.type) ? categoryText(tx.categoryId, tx.subcategoryId) : TYPE_META[tx.type].label;
    return `${amountText(tx.amountMinor, tx.currency, tx.type, tx.direction, { hideDecimals: true })} · ${tx.description || summary}`;
  }

  function resetAfterAdd(line: string) {
    navigator.vibrate?.(10);
    setLastAdded(line);
    setText("");
    setDraft(null);
    setEditedFor(null);
    setAnswers({});
  }

  async function add(force = false) {
    if (!draft || issues.length) return;
    setSaving(true);
    try {
      const id = await persist(draft, force);
      if (!id) return;
      const line = addedLine({ ...draft, amountMinor: draft.amountMinor ?? 0 });
      const summary = CATEGORISED_TYPES.has(draft.type) ? categoryText(draft.categoryId, draft.subcategoryId) : TYPE_META[draft.type].label;
      toast("Added to your ledger", { body: `${amountText(draft.amountMinor ?? 0, draft.currency, draft.type, draft.direction)} · ${summary}` });
      resetAfterAdd(line);
    } finally {
      setSaving(false);
    }
  }

  const primaryType = (type: TxType): TxType | "" => (type === "expense" || type === "income" || type === "transfer" ? type : "");

  return (
    <div className="flex flex-col gap-4">
      <textarea
        value={text}
        rows={1}
        autoFocus={!initialText}
        aria-label="Describe the entry"
        placeholder="e.g. Kal 450 ka petrol liya"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            if (!issues.length && !saving) void add();
          }
        }}
        className="field-sizing-content max-h-36 min-h-14 w-full resize-none rounded-2xl border border-line bg-bg-2 px-4 py-3.5 text-lg leading-snug text-fg placeholder:text-fg-3 focus:border-lime-line focus:outline-none focus:ring-2 focus:ring-lime/15"
      />

      {!trimmed ? (
        <div>
          <p className="mono-label mb-2">Try one</p>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                onClick={() => setText(example)}
                className="cursor-pointer rounded-full border border-line bg-bg-2 px-3 py-1.5 text-xs text-fg-2 transition-colors hover:border-lime-line hover:text-fg"
              >
                {example}
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-fg-3">Hinglish, Indian numerals, lakhs and crores all work. Nothing you type leaves this device.</p>
          {lastAdded ? (
            <p className="mt-4 flex items-center gap-2 rounded-xl border border-lime-line bg-lime/10 px-3 py-2.5 text-sm text-fg" role="status">
              <Check className="h-4 w-4 shrink-0 text-lime" aria-hidden />
              <span className="truncate">Added {lastAdded}</span>
            </p>
          ) : null}
        </div>
      ) : null}

      {draft && rules ? (
        <div className="flex flex-col gap-3">
          {statusLine ? (
            <p className="flex items-center gap-1.5 text-xs text-fg-3" role="status">
              {statusLine.icon}
              {statusLine.text}
            </p>
          ) : null}

          <div className={cn("rounded-2xl border p-4 transition-colors", issues.length === 0 ? "border-lime-line bg-[linear-gradient(180deg,rgb(192_255_53/0.08),rgb(192_255_53/0.02))]" : "border-line bg-surface")}>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setPicker("type")}
                className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-line bg-bg-2 text-fg-2 transition-colors hover:border-lime-line hover:text-lime"
                aria-label={`Entry type: ${TYPE_META[draft.type].label}. Change`}
              >
                {(() => {
                  const Icon = TYPE_META[draft.type].icon;
                  return <Icon className="h-5 w-5" aria-hidden />;
                })()}
              </button>
              <AmountInput
                aria-label="Amount"
                symbol={currencyInfo(draft.currency).symbol}
                value={draft.amountMinor}
                invalid={draft.amountMinor === null}
                onChange={(minor) => edit({ amountMinor: minor })}
                className="h-auto border-0 bg-transparent pl-8 text-right text-3xl font-semibold focus:ring-0"
              />
            </div>
            <div className="mt-2 h-8">
              <Segmented<TxType | "">
                size="sm"
                ariaLabel="Entry type"
                options={[
                  { value: "expense", label: TYPE_META.expense.label },
                  { value: "income", label: TYPE_META.income.label },
                  { value: "transfer", label: TYPE_META.transfer.label }
                ]}
                value={primaryType(draft.type)}
                onChange={(type) => changeType(type || "expense")}
                className="w-full"
              />
            </div>
            <p className="mt-3 truncate text-sm text-fg-2">{draft.description || draft.merchant || "No description"}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {CATEGORISED_TYPES.has(draft.type) ? (
                <Chip set={!!draft.categoryId} icon={categoryIconFor(draft.categoryId)} onClick={() => setPicker("category")}>
                  {categoryText(draft.categoryId, draft.subcategoryId)}
                </Chip>
              ) : null}
              <Chip set onClick={() => setPicker("account")} icon={accountIcon(draft.accountId, activeAccounts)}>
                {accountName(draft.accountId) ?? "Choose account"}
              </Chip>
              {needsCounter ? (
                <Chip set={!!draft.counterAccountId} onClick={() => setPicker("counter")}>
                  {draft.counterAccountId ? `${draft.type === "transfer" ? "→ " : ""}${accountName(draft.counterAccountId)}` : draft.type === "transfer" ? "To account" : "Loan account"}
                </Chip>
              ) : null}
              {needsGoal ? <Chip set={!!draft.goalId} onClick={() => setPicker("goal")}>{goalName(draft.goalId) ?? "Choose goal"}</Chip> : null}
              <DateChip value={draft.date} today={today} onChange={(date) => edit({ date })} />
              {draft.recurring ? <span className="inline-flex h-8 items-center rounded-full border border-line bg-bg-2 px-3 text-xs font-medium text-fg-2">Repeats {draft.recurring}</span> : null}
            </div>
          </div>

          {question ? (
            <div className="rounded-2xl border border-lime-line bg-surface px-4 py-3" role="status">
              <p className="text-sm font-medium text-fg">{question.text}</p>
              {question.quick.length ? (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {question.quick.map((option) => (
                    <button
                      key={option.label}
                      type="button"
                      onClick={option.pick}
                      className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-line-strong bg-bg-2 px-3.5 text-sm font-medium text-fg transition-colors hover:border-lime hover:bg-lime hover:text-ink"
                    >
                      {option.icon}
                      {option.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {modelReady ? (
            <Toggle
              checked={smartRefine}
              onChange={(next) => {
                setSmartRefine(next);
                void setMeta(SMART_KEY, next);
              }}
              label={`Refine entries with ${modelName}`}
              description="The model re-reads what you typed on this device and may suggest a better category or wording."
            />
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center gap-2">
        {lastAdded && !trimmed ? (
          <Button variant="ghost" onClick={onDone}>
            Done
          </Button>
        ) : null}
        <div className="ml-auto flex gap-2">
          <Button variant="secondary" disabled={!draft} onClick={() => setFormOpen("plain")}>
            Edit details
          </Button>
          <Button variant="primary" loading={saving} disabled={!draft || issues.length > 0} onClick={() => void add()}>
            Add entry
          </Button>
        </div>
      </div>

      <CategoryPicker
        open={picker === "category"}
        onClose={() => setPicker(null)}
        kind={draft?.type === "income" || draft?.type === "loan_disbursement" ? "income" : "expense"}
        categoryId={draft?.categoryId ?? null}
        subcategoryId={draft?.subcategoryId ?? null}
        onPick={(categoryId, subcategoryId) => edit({ categoryId, subcategoryId })}
      />
      <AccountPicker open={picker === "account"} onClose={() => setPicker(null)} accounts={accounts} value={draft?.accountId ?? null} onPick={(accountId) => edit({ accountId })} />
      <AccountPicker
        open={picker === "counter"}
        onClose={() => setPicker(null)}
        accounts={accounts}
        value={draft?.counterAccountId ?? null}
        onPick={(counterAccountId) => edit({ counterAccountId })}
        title={draft?.type === "transfer" ? "To account" : "Loan account"}
      />
      <GoalPicker open={picker === "goal"} onClose={() => setPicker(null)} goals={activeGoals} value={draft?.goalId ?? null} onPick={(goalId) => edit({ goalId })} />
      <TypePicker open={picker === "type"} onClose={() => setPicker(null)} value={draft?.type ?? "expense"} onPick={changeType} />

      {formOpen !== false && draft ? (
        <Sheet open onClose={() => setFormOpen(false)} title={formOpen === "split" ? "Split entry" : "Entry details"} kind="sheet" size="lg">
          <TransactionForm
            accounts={accounts}
            goals={goals}
            shares={budgetShares}
            initial={draft}
            source="companion"
            startWithSplit={formOpen === "split"}
            submitLabel="Add entry"
            onCancel={() => setFormOpen(false)}
            onSaved={async (id) => {
              setFormOpen(false);
              const saved = await getDb().transactions.get(id);
              resetAfterAdd(saved ? addedLine(saved) : "your entry");
            }}
          />
        </Sheet>
      ) : null}

      <ConfirmDialog
        open={duplicate !== null}
        title="This entry may already exist"
        message={
          duplicate?.duplicates[0]
            ? `A similar entry was saved before: ${TYPE_META[duplicate.duplicates[0].transaction.type].label} of ${formatMoney(duplicate.duplicates[0].transaction.amountMinor, duplicate.duplicates[0].transaction.currency)} on ${relativeDateLabel(duplicate.duplicates[0].transaction.date, today)}. Add it anyway?`
            : "A similar entry was saved before. Add it anyway?"
        }
        confirmLabel="Add anyway"
        loading={saving}
        onClose={() => setDuplicate(null)}
        onConfirm={() => {
          setDuplicate(null);
          void add(true);
        }}
      />
    </div>
  );
}

function Chip({ icon, children, onClick, set }: { icon?: ReactNode; children: ReactNode; onClick: () => void; set?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
        set ? "border-line-strong bg-bg-2 text-fg hover:border-lime-line hover:text-lime" : "border-dashed border-line-strong bg-transparent text-fg-3 hover:text-fg"
      )}
    >
      {icon}
      <span className="truncate">{children}</span>
    </button>
  );
}

function accountIcon(accountId: string, accounts: Account[]): ReactNode {
  const account = accounts.find((item) => item.id === accountId);
  if (!account) return null;
  const Icon = ACCOUNT_TYPE_META[account.type].icon;
  return <Icon className="h-3.5 w-3.5" aria-hidden />;
}

/** Chip that opens the device's date picker; shows "Today", "Yesterday" or the date. */
function DateChip({ value, today, onChange }: { value: string; today: string; onChange: (date: string) => void }) {
  return (
    <label className="relative inline-flex h-8 cursor-pointer items-center rounded-full border border-line-strong bg-bg-2 px-3 text-xs font-medium text-fg hover:border-lime-line hover:text-lime">
      {relativeDateLabel(value, today)}
      <input type="date" aria-label="Date" value={value} max={today} onChange={(event) => onChange(event.target.value || today)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
    </label>
  );
}

function GoalPicker({ open, onClose, goals, value, onPick }: { open: boolean; onClose: () => void; goals: Goal[]; value: string | null; onPick: (goalId: string) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Goal">
      {goals.length ? (
        <div className="overflow-hidden rounded-2xl border border-line">
          {goals.map((goal) => (
            <button
              key={goal.id}
              type="button"
              onClick={() => {
                onPick(goal.id);
                onClose();
              }}
              className={cn("tnum flex w-full cursor-pointer items-center justify-between border-b border-line px-4 py-3 text-left text-sm last:border-b-0", goal.id === value ? "bg-surface-2 text-lime" : "text-fg hover:bg-surface-2")}
            >
              {goal.name}
              <span className="text-xs text-fg-3">{formatMoney(goal.targetMinor, goal.currency, { hideDecimals: true })}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="text-sm leading-relaxed text-fg-3">No goals yet. Create one under More › Goals, then link contributions to it.</p>
      )}
    </Sheet>
  );
}

const TYPE_ORDER: TxType[] = ["expense", "income", "transfer", "refund", "reimbursement", "loan_disbursement", "loan_repayment", "goal_contribution", "goal_withdrawal", "adjustment"];

function TypePicker({ open, onClose, value, onPick }: { open: boolean; onClose: () => void; value: TxType; onPick: (type: TxType) => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="What kind of entry is this?">
      <div className="overflow-hidden rounded-2xl border border-line">
        {TYPE_ORDER.map((type) => {
          const Icon = TYPE_META[type].icon;
          return (
            <button
              key={type}
              type="button"
              onClick={() => {
                onPick(type);
                onClose();
              }}
              aria-pressed={type === value}
              className={cn("flex w-full cursor-pointer items-center gap-3 border-b border-line px-4 py-3 text-left text-sm last:border-b-0", type === value ? "bg-surface-2 text-lime" : "text-fg hover:bg-surface-2")}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {TYPE_META[type].label}
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}
