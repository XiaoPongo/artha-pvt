"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { Account, Goal, Transaction, TxSource, TxType } from "@/types/finance";
import { categoryLabels } from "@/config/categories";
import { currencyInfo } from "@/config/currencies";
import { createSplit, createTransaction, updateTransaction, type WriteResult } from "@/lib/transactions/service";
import { saveRecurring } from "@/lib/finance/repos";
import { draftIssues, draftToInput, withType, type EntryDraft } from "@/lib/app/entry";
import { allocate, formatMoney } from "@/lib/finance/money";
import { todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { Field, Segmented, Select, TextArea, TextInput, AmountInput } from "@/components/ui/field";
import { ConfirmDialog } from "@/components/ui/sheet";
import { CATEGORISED_TYPES, TWO_ACCOUNT_TYPES, TYPE_META, accountTypeLabel, categoryIconFor, categoryText } from "@/components/ui/finance";
import { AccountPicker, CategoryPicker } from "@/components/ui/finance";

interface SplitPartDraft {
  categoryId: string | null;
  subcategoryId: string | null;
  amountMinor: number | null;
}

export function draftFromTransaction(tx: Transaction): EntryDraft {
  return {
    type: tx.type,
    amountMinor: tx.amountMinor,
    currency: tx.currency,
    date: tx.date,
    time: tx.time,
    accountId: tx.accountId,
    counterAccountId: tx.counterAccountId,
    direction: tx.direction,
    categoryId: tx.categoryId,
    subcategoryId: tx.subcategoryId,
    merchant: tx.merchant,
    description: tx.description,
    tags: [...tx.tags],
    note: tx.note,
    goalId: tx.goalId,
    recurring: null
  };
}

interface TransactionFormProps {
  accounts: Account[];
  goals: Goal[];
  /** Share names from zero-based budgets, offered as a "Share" choice on expenses. */
  shares?: string[];
  /** A draft for a new entry, or an existing transaction to edit. */
  initial: EntryDraft | Transaction;
  onSaved: (id: string) => void;
  onCancel: () => void;
  source?: TxSource;
  startWithSplit?: boolean;
  submitLabel?: string;
}

const REPEAT_OPTIONS: Array<{ value: EntryDraft["recurring"]; label: string }> = [
  { value: null, label: "Doesn't repeat" },
  { value: "weekly", label: "Every week" },
  { value: "monthly", label: "Every month" },
  { value: "yearly", label: "Every year" }
];

function Section({ title, children, className }: { title?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("border-b border-line px-5 py-4 last:border-b-0", className)}>
      {title ? <p className="mono-label mb-3">{title}</p> : null}
      {children}
    </section>
  );
}

/** Selector button that shows the chosen category and opens the picker. */
function CategoryButton({ categoryId, subcategoryId, invalid, onClick, compact }: { categoryId: string | null; subcategoryId: string | null; invalid?: boolean; onClick: () => void; compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-invalid={invalid || undefined}
      className={cn(
        "flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-xl border px-3 text-left text-sm transition-colors",
        categoryId ? "border-line bg-bg-2 text-fg hover:border-line-strong" : "border-dashed border-line-strong bg-bg-2 text-fg-3 hover:text-fg-2",
        invalid && "border-negative/60"
      )}
    >
      {categoryId ? (
        <>
          {categoryIconFor(categoryId)}
          <span className="truncate">{categoryText(categoryId, subcategoryId)}</span>
        </>
      ) : (
        <span>{compact ? "Choose category" : "Choose a category"}</span>
      )}
    </button>
  );
}

export function TransactionForm({ accounts, goals, shares = [], initial, onSaved, onCancel, source = "manual", startWithSplit = false, submitLabel }: TransactionFormProps) {
  const editing = "createdAt" in initial;
  const [draft, setDraft] = useState<EntryDraft>(() => (editing ? draftFromTransaction(initial as Transaction) : (initial as EntryDraft)));
  // Named share of a zero-based budget; kept here because the draft is shared with the companion.
  const [allocation, setAllocation] = useState<string | null>(() => (editing ? ((initial as Transaction).allocation ?? null) : null));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState<WriteResult | null>(null);
  const [picker, setPicker] = useState<"category" | "account" | "counter" | number | null>(null);
  const [splitOpen, setSplitOpen] = useState(startWithSplit);
  const [parts, setParts] = useState<SplitPartDraft[]>([]);

  const active = useMemo(() => accounts.filter((account) => !account.archived), [accounts]);
  const activeGoals = useMemo(() => goals.filter((goal) => !goal.archived), [goals]);
  const activeGoalIds = useMemo(() => new Set(activeGoals.map((goal) => goal.id)), [activeGoals]);

  // Keep selections valid when the list of accounts or goals changes.
  useEffect(() => {
    if (draft.accountId && !active.some((account) => account.id === draft.accountId)) {
      setDraft((current) => ({ ...current, accountId: active[0]?.id ?? "" }));
    }
    if (draft.counterAccountId && !active.some((account) => account.id === draft.counterAccountId)) {
      setDraft((current) => ({ ...current, counterAccountId: null }));
    }
  }, [active, draft.accountId, draft.counterAccountId]);
  useEffect(() => {
    if ((draft.type === "goal_contribution" || draft.type === "goal_withdrawal") && !activeGoalIds.has(draft.goalId ?? "")) {
      setDraft((current) => ({ ...current, goalId: activeGoals[0]?.id ?? null }));
    }
  }, [activeGoals, activeGoalIds, draft.type, draft.goalId]);

  const update = (patch: Partial<EntryDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setError(null);
  };

  const changeType = (type: TxType) => {
    setDraft((current) => withType(current, type, activeGoals[0]?.id ?? null));
    setError(null);
  };

  const changeCategory = (categoryId: string, subcategoryId: string | null) => {
    if (typeof picker === "number") {
      setParts((current) => current.map((part, index) => (index === picker ? { ...part, categoryId, subcategoryId } : part)));
    } else {
      update({ categoryId, subcategoryId });
    }
  };

  const total = draft.amountMinor ?? 0;
  const splitSum = parts.reduce((acc, part) => acc + (part.amountMinor ?? 0), 0);
  const splitReady = parts.length >= 2 && parts.every((part) => part.amountMinor !== null && part.amountMinor > 0) && splitSum === total && total > 0;
  const kind = draft.type === "income" || draft.type === "loan_disbursement" ? "income" : "expense";

  const setPart = (index: number, patch: Partial<SplitPartDraft>) => setParts((current) => current.map((part, i) => (i === index ? { ...part, ...patch } : part)));

  const splitEvenly = () => {
    if (!parts.length || total <= 0) return;
    const shares = allocate(total, parts.map(() => 1));
    setParts((current) => current.map((part, index) => ({ ...part, amountMinor: shares[index] ?? 0 })));
  };

  async function persist(force: boolean): Promise<boolean> {
    const input = draftToInput(draft, source, { allocation: draft.type === "expense" ? allocation : null });
    let result: WriteResult;
    if (splitOpen && !editing) {
      result = await createSplit(
        input,
        parts.map((part) => part.amountMinor ?? 0),
        parts.map((part) => ({ categoryId: part.categoryId, subcategoryId: part.subcategoryId, description: categoryLabels(part.categoryId, part.subcategoryId).subcategory ?? categoryLabels(part.categoryId, part.subcategoryId).category }))
      );
    } else if (editing) {
      result = await updateTransaction((initial as Transaction).id, input);
    } else {
      result = await createTransaction(input, { force });
    }
    if (!result.ok) {
      if (result.duplicates.length > 0 && !force) {
        setDuplicate(result);
        return false;
      }
      setError(result.issues[0] ?? result.error);
      return false;
    }
    if (draft.recurring && !editing) {
      await saveRecurring({
        name: input.description,
        type: draft.type === "loan_repayment" ? "loan_repayment" : draft.type === "transfer" ? "transfer" : draft.type === "income" ? "income" : "expense",
        amountMinor: input.amountMinor,
        currency: input.currency,
        categoryId: input.categoryId ?? null,
        subcategoryId: input.subcategoryId ?? null,
        merchant: input.merchant ?? null,
        description: input.description,
        accountId: input.accountId,
        counterAccountId: input.counterAccountId ?? null,
        frequency: draft.recurring,
        interval: 1,
        dayOfMonth: draft.recurring === "monthly" || draft.recurring === "yearly" ? Number(draft.date.slice(8, 10)) : null,
        weekday: draft.recurring === "weekly" ? new Date(`${draft.date}T12:00:00`).getDay() : null,
        startDate: draft.date,
        endDate: null,
        active: true
      });
    }
    onSaved(result.id);
    return true;
  }

  async function save(force = false) {
    const issues = draftIssues(draft);
    if (splitOpen && !splitReady) issues.push("Split parts must add up to the amount");
    if (issues.length) {
      setError(issues[0]!);
      return;
    }
    setSaving(true);
    try {
      await persist(force);
    } finally {
      setSaving(false);
    }
  }

  const needsCounter = TWO_ACCOUNT_TYPES.has(draft.type);
  const needsGoal = draft.type === "goal_contribution" || draft.type === "goal_withdrawal";
  const uncategorised = draft.categoryId === null && CATEGORISED_TYPES.has(draft.type) && !splitOpen;

  return (
    <div>
      <Section>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented<TxType>
            ariaLabel="Entry type"
            options={[
              { value: "expense", label: "Expense" },
              { value: "income", label: "Income" },
              { value: "transfer", label: "Transfer" }
            ]}
            value={draft.type === "expense" || draft.type === "income" || draft.type === "transfer" ? draft.type : "expense"}
            onChange={changeType}
          />
          <Select
            aria-label="More entry types"
            className="h-9 w-auto min-w-36 text-xs font-medium"
            value={draft.type === "expense" || draft.type === "income" || draft.type === "transfer" ? "" : draft.type}
            onChange={(event) => changeType(event.target.value as TxType)}
          >
            <option value="">More types…</option>
            {(["refund", "reimbursement", "loan_disbursement", "loan_repayment", "goal_contribution", "goal_withdrawal", "adjustment"] as TxType[]).map((type) => (
              <option key={type} value={type}>
                {TYPE_META[type].label}
              </option>
            ))}
          </Select>
        </div>
        <div className="mt-4">
          <AmountInput
            aria-label="Amount"
            size="lg"
            symbol={currencyInfo(draft.currency).symbol}
            value={draft.amountMinor}
            invalid={!!error && (draft.amountMinor === null || draft.amountMinor <= 0)}
            onChange={(minor) => update({ amountMinor: minor })}
          />
          {draft.type === "adjustment" ? (
            <div className="mt-3">
              <Segmented
                ariaLabel="Adjustment direction"
                size="sm"
                options={[
                  { value: "in", label: "Balance goes up" },
                  { value: "out", label: "Balance goes down" }
                ]}
                value={draft.direction ?? "out"}
                onChange={(direction) => update({ direction })}
              />
            </div>
          ) : null}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Field label="Date" htmlFor="tx-date">
            <TextInput id="tx-date" type="date" value={draft.date} max={todayKey()} onChange={(event) => update({ date: event.target.value || todayKey() })} />
          </Field>
          <Field label="Time (optional)" htmlFor="tx-time">
            <TextInput id="tx-time" type="time" value={draft.time ?? ""} onChange={(event) => update({ time: event.target.value || null })} />
          </Field>
        </div>
      </Section>

      <Section title="Accounts">
        <div className="flex flex-col gap-3">
          <Field label={needsCounter && draft.type !== "transfer" ? "Paying account" : "Account"} htmlFor="tx-account">
            <Select id="tx-account" value={draft.accountId} onChange={(event) => update({ accountId: event.target.value })}>
              {active.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </Field>
          {needsCounter ? (
            <Field label={draft.type === "transfer" ? "To account" : "Loan account"} htmlFor="tx-counter">
              <Select id="tx-counter" aria-invalid={!!error && !draft.counterAccountId || undefined} value={draft.counterAccountId ?? ""} onChange={(event) => update({ counterAccountId: event.target.value || null })}>
                <option value="">Choose…</option>
                {[...active]
                  .sort((a, b) => (a.id === draft.accountId ? 2 : 0) - (b.id === draft.accountId ? 2 : 0))
                  .map((account) => (
                    <option key={account.id} value={account.id} disabled={account.id === draft.accountId}>
                      {account.name} · {accountTypeLabel(account.type)}
                    </option>
                  ))}
              </Select>
            </Field>
          ) : null}
          {needsGoal ? (
            <Field label="Goal" htmlFor="tx-goal" hint={activeGoals.length === 0 ? "Create a goal first (Goals, under More)." : undefined}>
              <Select id="tx-goal" value={draft.goalId ?? ""} onChange={(event) => update({ goalId: event.target.value || null })} disabled={activeGoals.length === 0}>
                <option value="">Choose…</option>
                {activeGoals.map((goal) => (
                  <option key={goal.id} value={goal.id}>
                    {goal.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>
      </Section>

      {CATEGORISED_TYPES.has(draft.type) ? (
        <Section title="Category">
          {!editing && (draft.type === "expense" || draft.type === "income") ? (
            <button
              type="button"
              role="switch"
              aria-checked={splitOpen}
              onClick={() => setSplitOpen((open) => !open)}
              className="mb-3 flex w-full cursor-pointer items-center justify-between rounded-xl border border-line bg-bg-2 px-3.5 py-3 text-left text-sm text-fg transition-colors hover:border-line-strong"
            >
              <span>
                <span className="font-medium">Split across categories</span>
                <span className="block text-xs text-fg-3">For entries that cover more than one purpose</span>
              </span>
              <span className={cn("relative h-6 w-11 shrink-0 rounded-full border transition-colors", splitOpen ? "border-lime bg-lime" : "border-line-strong bg-surface-3")}>
                <span className={cn("absolute top-[2px] h-[18px] w-[18px] rounded-full transition-[left,background-color]", splitOpen ? "left-[22px] bg-ink" : "left-[2px] bg-fg")} />
              </span>
            </button>
          ) : null}
          {splitOpen ? (
            <div className="flex flex-col gap-2">
              {parts.map((part, index) => (
                <div key={index} className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <CategoryButton compact categoryId={part.categoryId} subcategoryId={part.subcategoryId} onClick={() => setPicker(index)} />
                  </div>
                  <div className="w-36 shrink-0">
                    <AmountInput aria-label={`Part ${index + 1} amount`} value={part.amountMinor} onChange={(minor) => setPart(index, { amountMinor: minor })} />
                  </div>
                  <Button variant="ghost" size="icon" aria-label={`Remove part ${index + 1}`} onClick={() => setParts((current) => current.filter((_, i) => i !== index))}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setParts((current) => [...current, { categoryId: null, subcategoryId: null, amountMinor: null }])}>
                  Add part
                </Button>
                <Button variant="ghost" size="sm" onClick={splitEvenly} disabled={!parts.length}>
                  Split equally
                </Button>
                <span className={cn("tnum ml-auto text-xs", splitSum === total && total > 0 ? "text-positive" : "text-fg-3")}>
                  {formatMoney(splitSum, draft.currency)} of {formatMoney(total, draft.currency)}
                </span>
              </div>
            </div>
          ) : (
            <CategoryButton categoryId={draft.categoryId} subcategoryId={draft.subcategoryId} invalid={!!error && uncategorised} onClick={() => setPicker("category")} />
          )}
        </Section>
      ) : null}

      <Section title="Details">
        <div className="flex flex-col gap-3">
          <Field label="Description" htmlFor="tx-description">
            <TextInput id="tx-description" value={draft.description} placeholder="What was this for?" maxLength={200} onChange={(event) => update({ description: event.target.value })} />
          </Field>
          <Field label="Merchant (optional)" htmlFor="tx-merchant">
            <TextInput id="tx-merchant" value={draft.merchant ?? ""} placeholder="Amazon, Swiggy, Dr. Rao…" maxLength={80} onChange={(event) => update({ merchant: event.target.value || null })} />
          </Field>
          {shares.length && draft.type === "expense" ? (
            <Field label="Share" htmlFor="tx-share" hint="Counts towards this share of a zero-based budget.">
              <Select id="tx-share" value={allocation ?? ""} onChange={(event) => setAllocation(event.target.value || null)}>
                <option value="">No share</option>
                {shares.map((share) => (
                  <option key={share} value={share}>
                    {share}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {!editing ? (
            <Field label="Repeat" htmlFor="tx-repeat">
              <Select id="tx-repeat" value={draft.recurring ?? ""} onChange={(event) => update({ recurring: (event.target.value || null) as EntryDraft["recurring"] })}>
                {REPEAT_OPTIONS.map((option) => (
                  <option key={option.label} value={option.value ?? ""}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label="Note (optional)" htmlFor="tx-note">
            <TextArea id="tx-note" value={draft.note ?? ""} placeholder="Anything worth remembering later" maxLength={500} onChange={(event) => update({ note: event.target.value || null })} />
          </Field>
          <Field label="Tags" htmlFor="tx-tags" hint="Separate tags with commas.">
            <TextInput id="tx-tags" value={draft.tags.join(", ")} placeholder="work, shared, trip" onChange={(event) => update({ tags: event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean) })} />
          </Field>
        </div>
      </Section>

      {error ? (
        <p className="px-5 pt-3 text-sm text-negative" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2 px-5 py-4">
        <Button variant="secondary" className="flex-1" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button variant="primary" className="flex-[2]" loading={saving} onClick={() => save()}>
          {submitLabel ?? (editing ? "Save changes" : splitOpen ? "Save split entry" : "Add entry")}
        </Button>
      </div>

      <CategoryPicker open={picker === "category" || typeof picker === "number"} onClose={() => setPicker(null)} kind={kind} categoryId={typeof picker === "number" ? (parts[picker]?.categoryId ?? null) : draft.categoryId} subcategoryId={typeof picker === "number" ? (parts[picker]?.subcategoryId ?? null) : draft.subcategoryId} onPick={changeCategory} />
      <AccountPicker open={picker === "account"} onClose={() => setPicker(null)} accounts={accounts} value={draft.accountId} onPick={(accountId) => update({ accountId })} />
      <AccountPicker open={picker === "counter"} onClose={() => setPicker(null)} accounts={accounts} value={draft.counterAccountId} onPick={(counterAccountId) => update({ counterAccountId })} title="Destination account" />

      <ConfirmDialog
        open={duplicate !== null}
        title="This entry may already exist"
        message={`A similar entry was saved before: ${duplicate?.duplicates[0] ? `${TYPE_META[duplicate.duplicates[0].transaction.type].label} of ${formatMoney(duplicate.duplicates[0].transaction.amountMinor, duplicate.duplicates[0].transaction.currency)} on ${duplicate.duplicates[0].transaction.date}` : ""}. Save it anyway?`}
        confirmLabel="Save anyway"
        onClose={() => setDuplicate(null)}
        loading={saving}
        onConfirm={() => {
          setDuplicate(null);
          void save(true);
        }}
      />
    </div>
  );
}
