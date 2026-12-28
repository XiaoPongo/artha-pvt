"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { Budget, CurrencyCode } from "@/types/finance";
import { saveBudget } from "@/lib/finance/repos";
import { currencyInfo } from "@/config/currencies";
import { monthRange, monthKeyOf, todayKey } from "@/lib/utils/date";
import { cn, uid } from "@/lib/utils/misc";
import { Button, IconButton } from "@/components/ui/button";
import { AmountInput, Field, Select, TextInput, Toggle } from "@/components/ui/field";
import { CategoryPicker, categoryText } from "@/components/ui/finance";

type Strategy = Budget["strategy"];
type Period = Budget["period"];

interface Share { id: string; name: string; amountMinor: number | null }

interface BudgetFormProps {
  /** Existing budget to edit, or null for a new one. */
  initial: Budget | null;
  defaultCurrency: CurrencyCode;
  onSaved: () => void;
  onCancel: () => void;
}

const STRATEGIES: Array<{ value: Strategy; label: string; hint: string }> = [
  { value: "simple", label: "Simple", hint: "One limit for the period." },
  { value: "zero_based", label: "Zero-based", hint: "The whole amount is divided between named shares. Money not yet given a share is shown as unassigned." },
  { value: "savings_first", label: "Savings first", hint: "A fixed amount is set aside before spending. The limit is your income in the period minus that amount." }
];

export function BudgetForm({ initial, defaultCurrency, onSaved, onCancel }: BudgetFormProps) {
  const today = todayKey();
  const [name, setName] = useState(initial?.name ?? "");
  const [categoryId, setCategoryId] = useState<string | null>(initial?.categoryId ?? null);
  const [subcategoryId, setSubcategoryId] = useState<string | null>(initial?.subcategoryId ?? null);
  const [period, setPeriod] = useState<Period>(initial?.period ?? "monthly");
  const [startDate, setStartDate] = useState(initial?.startDate ?? today);
  const [endDate, setEndDate] = useState(initial?.endDate ?? "");
  const [amount, setAmount] = useState<number | null>(initial?.amountMinor ?? null);
  const [strategy, setStrategy] = useState<Strategy>(initial?.strategy ?? "simple");
  const [savings, setSavings] = useState<number | null>(initial?.savingsMinor ?? null);
  const [rollover, setRollover] = useState(initial?.rollover ?? false);
  const [shares, setShares] = useState<Share[]>(() => (initial?.allocations ?? []).map((share) => ({ id: share.id, name: share.name, amountMinor: share.amountMinor })));
  const [active, setActive] = useState(initial?.active ?? true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const currency = initial?.currency ?? defaultCurrency;
  const symbol = currencyInfo(currency).symbol;
  const custom = period === "custom";

  function patchShare(id: string, patch: Partial<Share>) {
    setShares((current) => current.map((share) => (share.id === id ? { ...share, ...patch } : share)));
  }

  async function save() {
    const dateInvalid = custom && (!startDate || !endDate || startDate > endDate);
    if (!name.trim() || amount === null || amount <= 0 || dateInvalid) {
      setError(dateInvalid ? "Choose a start and an end date, in that order." : "Give the budget a name and an amount.");
      return;
    }
    const invalidShare = shares.find((share) => !share.name.trim() || share.amountMinor === null || share.amountMinor <= 0);
    if (invalidShare) {
      setError("Every share needs a name and an amount.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await saveBudget({
        id: initial?.id,
        name: name.trim(),
        period,
        amountMinor: amount,
        currency,
        categoryId,
        subcategoryId,
        strategy,
        savingsMinor: strategy === "savings_first" ? (savings ?? 0) : null,
        rollover,
        // Rollover starts counting with the window that is running now.
        rolloverStart: rollover ? (initial?.rolloverStart ?? (custom ? startDate : monthRange(monthKeyOf(today)).start)) : null,
        startDate: custom ? startDate : null,
        endDate: custom ? endDate : null,
        allocations: shares.map((share) => ({ id: share.id, name: share.name.trim(), amountMinor: share.amountMinor ?? 0 })),
        active
      });
      if (result.ok) onSaved();
      else setError(result.error ?? "The budget could not be saved.");
    } catch {
      setError("The budget could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Field label="Name" htmlFor="budget-name">
        <TextInput id="budget-name" value={name} maxLength={80} placeholder="Eating out" onChange={(event) => setName(event.target.value)} autoComplete="off" />
      </Field>

      <Field label="Covers" hint="A whole category, one subcategory, or everything you spend." htmlFor="budget-scope">
        <button id="budget-scope" type="button" onClick={() => setPickerOpen(true)} className={cn("h-11 w-full cursor-pointer rounded-xl border border-line bg-bg-2 px-3.5 text-left text-sm text-fg transition-colors hover:border-line-strong")}>
          {categoryId ? categoryText(categoryId, subcategoryId) : "Everything"}
        </button>
      </Field>
      <CategoryPicker open={pickerOpen} onClose={() => setPickerOpen(false)} kind="expense" categoryId={categoryId} subcategoryId={subcategoryId} onPick={(parent, sub) => { setCategoryId(parent); setSubcategoryId(sub); }} />

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Period" htmlFor="budget-period">
          <Select id="budget-period" value={period} onChange={(event) => setPeriod(event.target.value as Period)}>
            <option value="monthly">Every month</option>
            <option value="weekly">Every week</option>
            <option value="custom">Custom dates</option>
          </Select>
        </Field>
        <AmountField
          id="budget-amount"
          label={strategy === "savings_first" ? "Expected income" : "Budget amount"}
          hint={strategy === "savings_first" ? "Used until income is recorded for the period. Your spending limit is that income minus the amount set aside." : undefined}
          value={amount}
          onChange={setAmount}
          symbol={symbol}
        />
      </div>

      {custom ? (
        <div className="grid gap-5 sm:grid-cols-2">
          <DateField id="budget-start" label="From" value={startDate} onChange={setStartDate} />
          <DateField id="budget-end" label="Until" value={endDate} onChange={setEndDate} />
        </div>
      ) : null}

      <Field label="Style" hint={STRATEGIES.find((item) => item.value === strategy)?.hint} htmlFor="budget-strategy">
        <div id="budget-strategy" role="radiogroup" aria-label="Budget style" className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-bg-2 p-1">
          {STRATEGIES.map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={strategy === option.value}
              onClick={() => setStrategy(option.value)}
              className={cn("cursor-pointer rounded-xl px-2 py-2 text-sm font-medium transition-colors", strategy === option.value ? "bg-surface-3 text-fg" : "text-fg-3 hover:text-fg-2")}
            >
              {option.label}
            </button>
          ))}
        </div>
      </Field>

      {strategy === "savings_first" ? <AmountField id="budget-savings" label="Set aside first" hint="Saved before any spending. The limit is your income in the period minus this amount." value={savings} onChange={setSavings} symbol={symbol} /> : null}

      <Toggle checked={rollover} onChange={setRollover} label="Carry unspent money forward" description="Money left at the end of a period adds to the next one." />

      {strategy === "zero_based" || shares.length ? (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-medium text-fg-2">Shares</p>
            <Button size="sm" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setShares((current) => [...current, { id: uid("share"), name: "", amountMinor: null }])}>
              Add share
            </Button>
          </div>
          {shares.length === 0 ? <p className="rounded-xl border border-dashed border-line-strong px-3 py-4 text-center text-xs text-fg-3">Divide the budget between people or purposes, such as “Household” and “Personal”.</p> : null}
          <div className="flex flex-col gap-3">
            {shares.map((share, index) => (
              <div key={share.id} className="flex items-start gap-2">
                <div className="grid flex-1 gap-3 sm:grid-cols-2">
                  <TextInput aria-label={`Share ${index + 1} name`} value={share.name} maxLength={60} placeholder="Household" onChange={(event) => patchShare(share.id, { name: event.target.value })} autoComplete="off" />
                  <AmountInput aria-label={`Share ${index + 1} amount`} symbol={symbol} value={share.amountMinor} onChange={(minor) => patchShare(share.id, { amountMinor: minor })} />
                </div>
                <IconButton label={`Remove share ${index + 1}`} className="mt-0.5 text-fg-3 hover:bg-negative/10 hover:text-negative" onClick={() => setShares((current) => current.filter((item) => item.id !== share.id))}>
                  <Trash2 className="h-4 w-4" aria-hidden />
                </IconButton>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <Toggle checked={active} onChange={setActive} label="Active" description="Paused budgets keep their history and are skipped on Home." />

      {error ? (
        <p className="text-xs text-negative" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex gap-2">
        <Button onClick={onCancel} className="flex-1">
          Cancel
        </Button>
        <Button variant="primary" className="flex-1" loading={busy} onClick={() => void save()}>
          {initial ? "Save changes" : "Add budget"}
        </Button>
      </div>
    </div>
  );
}

function AmountField({ id, label, hint, value, onChange, symbol }: { id: string; label: string; hint?: string; value: number | null; onChange: (minor: number | null) => void; symbol: string }) {
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <AmountInput id={id} symbol={symbol} value={value} onChange={onChange} />
    </Field>
  );
}

function DateField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label={label} htmlFor={id}>
      <TextInput id={id} type="date" value={value} onChange={(event) => onChange(event.target.value)} />
    </Field>
  );
}
