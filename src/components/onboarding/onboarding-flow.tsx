"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, Fingerprint, Lock, ShieldCheck, Sparkles } from "lucide-react";
import type { AccountType, AppSettings, GoalKind } from "@/types/finance";
import type { SettingsPatch } from "@/lib/validation/schemas";
import { BrandMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AmountInput, Field, Select, TextInput, Toggle } from "@/components/ui/field";
import { Pill, toast } from "@/components/ui/feedback";
import { ACCOUNT_TYPE_META, accountTypeLabel } from "@/components/ui/finance";
import { PinForm } from "@/components/app/pin-form";
import { parseWithRules } from "@/lib/transactions/interpreter/rules";
import { resolveDateExpr } from "@/lib/transactions/interpreter/resolve";
import { categoryText, TYPE_META } from "@/components/ui/finance";
import { formatMoney } from "@/lib/finance/money";
import { useSettingsValue } from "@/lib/db/queries";
import { ONBOARDING_STEPS, applyCountryProfile, updateSettings } from "@/lib/db/settings";
import { getDb, getMeta, persistentStorageStatus, requestPersistentStorage, setMeta } from "@/lib/db/schema";
import { saveAccount, saveBill, saveBudget, saveGoal } from "@/lib/finance/repos";
import { COUNTRIES, currencyInfo } from "@/config/currencies";
import { seedDemoData } from "@/lib/demo/seed";
import { clearPin } from "@/lib/security/pin";
import { biometricAvailable, registerBiometric } from "@/lib/security/biometric";
import { isStandalone } from "@/lib/pwa/standalone";
import { MODEL_CATALOG } from "@/lib/ai/runtime/models";
import { formatBytes } from "@/lib/ai/runtime/protocol";
import { useAiStore } from "@/lib/ai/runtime/store";
import { addMonths, monthKeyOf, todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";

/* ------------------------------------------------------------------ */
/* Draft                                                               */
/* ------------------------------------------------------------------ */

interface StarterAccount {
  id: string | null;
  type: AccountType;
  name: string;
  /** Ledger balance, or outstanding dues for a card or loan. */
  openingMinor: number | null;
  creditLimitMinor: number | null;
  include: boolean;
}

interface DraftBudget {
  id: string | null;
  categoryId: string;
  name: string;
  amountMinor: number | null;
  enabled: boolean;
}

interface DraftBill {
  id: string | null;
  name: string;
  amountMinor: number | null;
  dueDay: number;
}

interface Draft {
  country: string;
  name: string;
  accounts: StarterAccount[];
  incomeMinor: number | null;
  payday: number;
  budgets: DraftBudget[];
  bills: DraftBill[];
  goal: { id: string | null; name: string; targetMinor: number | null; month: string; kind: GoalKind };
}

const STARTER_ACCOUNTS: StarterAccount[] = [
  { id: null, type: "savings", name: "Bank account", openingMinor: null, creditLimitMinor: null, include: true },
  { id: null, type: "cash", name: "Cash", openingMinor: null, creditLimitMinor: null, include: true },
  { id: null, type: "credit_card", name: "Credit card", openingMinor: null, creditLimitMinor: null, include: false }
];

/** Starter budgets; amounts are suggestions for the rupee profile. */
const STARTER_BUDGETS = (currency: string): DraftBudget[] => [
  { id: null, categoryId: "food", name: "Food", amountMinor: currency === "INR" ? 1200000 : null, enabled: false },
  { id: null, categoryId: "transport", name: "Transport", amountMinor: currency === "INR" ? 600000 : null, enabled: false },
  { id: null, categoryId: "shopping", name: "Shopping", amountMinor: currency === "INR" ? 800000 : null, enabled: false }
];

const EXTRA_TYPES: AccountType[] = ["current", "wallet", "investment", "fixed_deposit", "loan", "other_asset", "liability"];

const ordinal = (day: number): string => {
  const tail = day % 100;
  if (tail >= 11 && tail <= 13) return `${day}th`;
  return `${day}${["th", "st", "nd", "rd"][day % 10] ?? "th"}`;
};

/* ------------------------------------------------------------------ */
/* Stage shell                                                         */
/* ------------------------------------------------------------------ */

const TITLES = ["Welcome", "Country and currency", "Your name", "Accounts", "Income", "Budgets", "Bills", "First goal", "Privacy and security", "On-device companion"];

function Stage({ eyebrow, title, body, children }: { eyebrow: string; title: string; body: string; children: ReactNode }) {
  return (
    <div className="animate-rise">
      <p className="mono-label text-lime">{eyebrow}</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{title}</h1>
      <p className="mt-2 max-w-md text-sm leading-relaxed text-fg-2">{body}</p>
      <div className="mt-6 flex flex-col gap-3">{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Flow                                                                */
/* ------------------------------------------------------------------ */

/**
 * Ten short stages, each skippable. Progress is saved after every step, so
 * closing the app and coming back resumes where the person left off.
 */
export function OnboardingFlow() {
  const { settings, update } = useSettingsValue();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drafted = useRef(false);

  useEffect(() => {
    if (!settings || drafted.current) return;
    drafted.current = true;
    setStep(Math.min(settings.onboardingStep, ONBOARDING_STEPS - 1));
    setDraft({
      country: settings.country,
      name: "",
      accounts: STARTER_ACCOUNTS,
      incomeMinor: settings.monthlyIncomeMinor,
      payday: settings.paydayDay,
      budgets: STARTER_BUDGETS(settings.baseCurrency),
      bills: [],
      goal: { id: null, name: "", targetMinor: null, month: addMonths(todayKey(), 6), kind: "custom" }
    });
    void getMeta<string | null>("user.name", null).then((name) => setDraft((current) => (current ? { ...current, name: name ?? "" } : current)));
  }, [settings]);

  if (!settings || !draft) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg">
        <span className="animate-pulse-soft text-lime">
          <BrandMark className="h-12 w-12" />
        </span>
      </div>
    );
  }

  const currency = currencyInfo(settings.baseCurrency);
  const patch = (partial: Partial<Draft>) => setDraft((current) => (current ? { ...current, ...partial } : current));

  const go = async (next: number): Promise<void> => {
    setError(null);
    setStep(next);
    await update({ onboardingStep: next });
    window.scrollTo({ top: 0 });
  };

  const finish = async (): Promise<void> => {
    setBusy(true);
    try {
      await update({ onboardingComplete: true, onboardingStep: ONBOARDING_STEPS });
    } catch {
      setError("Your progress could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const loadDemo = async (): Promise<void> => {
    setBusy(true);
    try {
      await seedDemoData();
      await update({ onboardingComplete: true, onboardingStep: ONBOARDING_STEPS });
      toast("Demo ledger loaded", { body: "It is labelled wherever it appears. Remove it any time from Settings." });
    } catch {
      setError("The demo ledger could not be written on this device.");
    } finally {
      setBusy(false);
    }
  };

  const run = async (work: () => Promise<unknown>, next: number | "finish"): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      await work();
      if (next === "finish") await finish();
      else await go(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  /* ---- save steps, each one an upsert so going back never duplicates ---- */
  const saveAccounts = async (): Promise<void> => {
    const ids = [...draft.accounts];
    for (const [index, account] of draft.accounts.entries()) {
      if (!account.include) continue;
      const result = await saveAccount({
        id: account.id ?? undefined,
        name: account.name.trim() || accountTypeLabel(account.type),
        type: account.type,
        currency: settings.baseCurrency,
        openingMinor: account.openingMinor ?? 0,
        creditLimitMinor: account.creditLimitMinor,
        includeInNetWorth: true,
        archived: false,
        valuationMode: "ledger"
      });
      if (!result.ok) throw new Error(result.error);
      ids[index] = { ...account, id: result.id };
    }
    patch({ accounts: ids });
  };

  const saveBudgets = async (): Promise<void> => {
    const ids = [...draft.budgets];
    for (const [index, budget] of draft.budgets.entries()) {
      if (!budget.enabled || budget.amountMinor === null) continue;
      const result = await saveBudget({
        id: budget.id ?? undefined,
        name: budget.name,
        period: "monthly",
        amountMinor: budget.amountMinor,
        currency: settings.baseCurrency,
        categoryId: budget.categoryId,
        strategy: "simple",
        rollover: false,
        active: true
      });
      if (!result.ok) throw new Error(result.error);
      ids[index] = { ...budget, id: result.id };
    }
    patch({ budgets: ids });
  };

  const saveBills = async (): Promise<void> => {
    const account = (await getDb().accounts.toArray()).find((row) => !row.archived);
    if (!account) return;
    const ids = [...draft.bills];
    for (const [index, bill] of draft.bills.entries()) {
      if (!bill.name.trim() || bill.amountMinor === null) continue;
      const result = await saveBill({
        id: bill.id ?? undefined,
        name: bill.name.trim(),
        kind: "other",
        amountMinor: bill.amountMinor,
        currency: settings.baseCurrency,
        frequency: "monthly",
        interval: 1,
        dueDay: bill.dueDay,
        startDate: `${todayKey()}-01`,
        accountId: account.id,
        active: true
      });
      if (!result.ok) throw new Error(result.error);
      ids[index] = { ...bill, id: result.id };
    }
    patch({ bills: ids });
  };

  const saveGoalDraft = async (): Promise<void> => {
    const goal = draft.goal;
    if (!goal.name.trim() || goal.targetMinor === null) return;
    const result = await saveGoal({ id: goal.id ?? undefined, name: goal.name.trim(), kind: goal.kind, targetMinor: goal.targetMinor, currency: settings.baseCurrency, targetDate: goal.month ? `${goal.month}-01` : null });
    if (!result.ok) throw new Error(result.error);
    patch({ goal: { ...goal, id: result.id } });
  };

  const props = { settings, draft, patch, currency: settings.baseCurrency, symbol: currency.symbol, busy };

  return (
    <div className="flex min-h-dvh flex-col bg-bg text-fg">
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-bg px-4">
        <span className="flex items-center gap-2 text-lime">
          <BrandMark className="h-7 w-7" />
          <span className="text-sm font-semibold tracking-wide text-fg">ARTHA</span>
        </span>
        <button type="button" onClick={() => void finish()} className="cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg">
          Skip setup
        </button>
      </header>
      <div className="h-0.5 w-full bg-surface-2" aria-hidden>
        <div className="h-full bg-lime transition-[width] duration-300" style={{ width: `${((step + 1) / ONBOARDING_STEPS) * 100}%` }} />
      </div>

      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col px-5 pb-10 pt-8 sm:pt-12">
        <p className="mb-4 text-xs text-fg-3">
          Step {step + 1} of {ONBOARDING_STEPS} · {TITLES[step]}
        </p>

        {step === 0 ? (
          <Stage eyebrow="ARTHA" title="Your money. Your purpose." body="A calm home for your ledger, budgets, goals and bills, with a companion that understands everyday language. Everything stays on this device.">
            <Button size="lg" icon={<ArrowRight className="h-4 w-4" aria-hidden />} onClick={() => void go(1)}>
              Set up my ARTHA
            </Button>
            <Button size="lg" variant="outline" loading={busy} onClick={() => void loadDemo()}>
              Explore with demo data
            </Button>
            <p className="text-xs text-fg-3">The demo ledger is labelled wherever it appears and can be removed in Settings.</p>
          </Stage>
        ) : null}

        {step === 1 ? (
          <Stage eyebrow="Profile" title="Where do you bank?" body="This sets the default currency, how amounts are grouped and when your financial year starts. You can add accounts in other currencies later.">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Country">
              {COUNTRIES.map((country) => {
                const active = draft.country === country.code;
                return (
                  <button
                    key={country.code}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => patch({ country: country.code })}
                    className={cn(
                      "flex cursor-pointer flex-col items-start gap-1 rounded-xl border px-3.5 py-3 text-left transition-colors",
                      active ? "border-lime bg-lime/10" : "border-line bg-surface hover:border-line-strong"
                    )}
                  >
                    <span className="text-sm font-medium text-fg">{country.label}</span>
                    <span className="text-xs text-fg-3">{country.currency}</span>
                  </button>
                );
              })}
            </div>
            <Card tone="raised" className="mt-2">
              <p className="text-xs text-fg-3">
                {(() => {
                  const profile = COUNTRIES.find((country) => country.code === draft.country) ?? COUNTRIES[0]!;
                  const sample = new Intl.NumberFormat(profile.locale, { style: "currency", currency: profile.currency, maximumFractionDigits: 0 }).format(123456);
                  return `${sample} · Financial year starts in ${new Intl.DateTimeFormat("en", { month: "long" }).format(new Date(2026, profile.fyStartMonth - 1, 1))}`;
                })()}
              </p>
            </Card>
            <Footer busy={busy} onBack={() => void go(0)} onNext={() => void run(async () => applyCountryProfile(draft.country), 2)} nextLabel="Continue" />
          </Stage>
        ) : null}

        {step === 2 ? (
          <Stage eyebrow="Profile" title="What should ARTHA call you?" body="Only for a greeting on your home screen. Leave it empty if you prefer.">
            <Field label="Name" htmlFor="ob-name">
              <TextInput id="ob-name" value={draft.name} onChange={(event) => patch({ name: event.target.value })} placeholder="Meera" autoComplete="given-name" maxLength={40} />
            </Field>
            <Footer busy={busy} onBack={() => void go(1)} onNext={() => void run(async () => setMeta("user.name", draft.name.trim() || null), 3)} nextLabel="Continue" />
          </Stage>
        ) : null}

        {step === 3 ? (
          <Stage eyebrow="Money" title="Start with your accounts" body="Tell ARTHA which accounts you have and what is in them today. ARTHA never connects to a bank; balances come from what you enter.">
            {draft.accounts.map((account, index) => {
              const meta = ACCOUNT_TYPE_META[account.type];
              const Icon = meta.icon;
              const liability = account.type === "credit_card" || account.type === "loan" || account.type === "liability";
              return (
                <Card key={index} className={cn("transition-opacity", !account.include && "opacity-60")}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2 text-fg-2">
                        <Icon className="h-5 w-5" aria-hidden />
                      </span>
                      <TextInput
                        value={account.name}
                        aria-label="Account name"
                        onChange={(event) => patch({ accounts: draft.accounts.map((row, at) => (at === index ? { ...row, name: event.target.value } : row)) })}
                        className="h-10 max-w-48 border-transparent bg-transparent px-1 font-medium"
                      />
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={account.include}
                      aria-label={`Include ${account.name || accountTypeLabel(account.type)}`}
                      onClick={() => patch({ accounts: draft.accounts.map((row, at) => (at === index ? { ...row, include: !row.include } : row)) })}
                      className={cn("relative h-7 w-12 shrink-0 cursor-pointer rounded-full border transition-colors", account.include ? "border-lime bg-lime" : "border-line-strong bg-surface-3")}
                    >
                      <span className={cn("absolute top-[2px] h-[22px] w-[22px] rounded-full transition-[left]", account.include ? "left-[22px] bg-ink" : "left-[2px] bg-fg")} />
                    </button>
                  </div>
                  {account.include ? (
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <Field label={liability ? "Amount owed today" : "Balance today"} htmlFor={`ob-opening-${index}`}>
                        <AmountInput id={`ob-opening-${index}`} value={account.openingMinor} symbol={currency.symbol} onChange={(minor) => patch({ accounts: draft.accounts.map((row, at) => (at === index ? { ...row, openingMinor: minor } : row)) })} />
                      </Field>
                      {account.type === "credit_card" ? (
                        <Field label="Credit limit" htmlFor={`ob-limit-${index}`}>
                          <AmountInput id={`ob-limit-${index}`} value={account.creditLimitMinor} symbol={currency.symbol} onChange={(minor) => patch({ accounts: draft.accounts.map((row, at) => (at === index ? { ...row, creditLimitMinor: minor } : row)) })} />
                        </Field>
                      ) : null}
                    </div>
                  ) : null}
                </Card>
              );
            })}
            <Select
              aria-label="Add another account"
              value=""
              onChange={(event) => {
                const type = event.target.value as AccountType;
                if (!type) return;
                patch({ accounts: [...draft.accounts, { id: null, type, name: accountTypeLabel(type), openingMinor: null, creditLimitMinor: null, include: true }] });
                event.target.value = "";
              }}
            >
              <option value="">Add another account type…</option>
              {EXTRA_TYPES.map((type) => (
                <option key={type} value={type}>
                  {accountTypeLabel(type)}
                </option>
              ))}
            </Select>
            <Footer busy={busy} onBack={() => void go(2)} onNext={() => void run(saveAccounts, 4)} nextLabel="Continue" />
          </Stage>
        ): null}

        {step === 4 ? (
          <Stage eyebrow="Money" title="What comes in each month?" body="A typical month helps ARTHA set a savings-first budget and tell you how much is free to spend. You can leave this empty.">
            <Field label="Monthly income after tax" htmlFor="ob-income" hint="Salary plus anything else that arrives regularly.">
              <AmountInput id="ob-income" size="lg" value={draft.incomeMinor} symbol={currency.symbol} onChange={(minor) => patch({ incomeMinor: minor })} />
            </Field>
            <Field label="Pay day" htmlFor="ob-payday">
              <Select id="ob-payday" value={String(draft.payday)} onChange={(event) => patch({ payday: Number(event.target.value) })}>
                {Array.from({ length: 28 }, (_, at) => at + 1).map((day) => (
                  <option key={day} value={day}>
                    {ordinal(day)}
                  </option>
                ))}
              </Select>
            </Field>
            <Footer busy={busy} onBack={() => void go(3)} onNext={() => void run(() => update({ monthlyIncomeMinor: draft.incomeMinor, paydayDay: draft.payday }), 5)} nextLabel="Continue" />
          </Stage>
        ) : null}

        {step === 5 ? (
          <Stage eyebrow="Money" title="Give every rupee a job" body="Budgets are limits per category for the month. Start with these three, or set your own later in Budgets.">
            {draft.budgets.map((budget, index) => (
              <div key={budget.categoryId} className="flex items-center gap-3">
                <Toggle checked={budget.enabled} onChange={(enabled) => patch({ budgets: draft.budgets.map((row, at) => (at === index ? { ...row, enabled } : row)) })} label={budget.name} className="w-36 shrink-0 py-0" />
                <div className="min-w-0 flex-1">
                  <AmountInput aria-label={`${budget.name} budget`} value={budget.amountMinor} symbol={currency.symbol} onChange={(minor) => patch({ budgets: draft.budgets.map((row, at) => (at === index ? { ...row, amountMinor: minor } : row)) })} />
                </div>
              </div>
            ))}
            <p className="text-xs text-fg-3">
              You can also choose zero-based and savings-first budgets, weekly or custom periods, rollover and shared allocations in Budgets.
            </p>
            <Footer busy={busy} onBack={() => void go(4)} onNext={() => void run(saveBudgets, 6)} nextLabel="Continue" />
          </Stage>
        ) : null}

        {step === 6 ? (
          <Stage eyebrow="Money" title="Bills you pay every month" body="Rent, EMI, phone, subscriptions. ARTHA reminds you before they are due and keeps the history.">
            {draft.bills.map((bill, index) => (
              <div key={index} className="grid grid-cols-[1fr_auto] items-end gap-2 sm:grid-cols-[1fr_140px_96px]">
                <Field label="Bill">
                  <TextInput value={bill.name} placeholder="Rent, EMI, Netflix…" onChange={(event) => patch({ bills: draft.bills.map((row, at) => (at === index ? { ...row, name: event.target.value } : row)) })} />
                </Field>
                <Field label="Amount">
                  <AmountInput aria-label="Amount" value={bill.amountMinor} symbol={currency.symbol} onChange={(minor) => patch({ bills: draft.bills.map((row, at) => (at === index ? { ...row, amountMinor: minor } : row)) })} />
                </Field>
                <Field label="Due day" className="col-span-2 sm:col-span-1">
                  <Select aria-label="Due day" value={String(bill.dueDay)} onChange={(event) => patch({ bills: draft.bills.map((row, at) => (at === index ? { ...row, dueDay: Number(event.target.value) } : row)) })}>
                    {Array.from({ length: 28 }, (_, at) => at + 1).map((day) => (
                      <option key={day} value={day}>
                        {ordinal(day)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            ))}
            <Button
              icon={<span aria-hidden>+</span>}
              onClick={() => patch({ bills: [...draft.bills, { id: null, name: "", amountMinor: null, dueDay: 5 }] })}
              disabled={draft.bills.length >= 6}
            >
              Add a bill
            </Button>
            <Footer busy={busy} onBack={() => void go(5)} onNext={() => void run(saveBills, 7)} nextLabel="Continue" />
          </Stage>
        ) : null}

        {step === 7 ? (
          <Stage eyebrow="Purpose" title="Save toward something" body="A goal reserves money as you contribute. ARTHA works out the monthly amount and when you will get there.">
            <Field label="What are you saving for?" htmlFor="ob-goal-name">
              <TextInput id="ob-goal-name" value={draft.goal.name} placeholder="Japan trip" onChange={(event) => patch({ goal: { ...draft.goal, name: event.target.value } })} maxLength={60} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Target amount" htmlFor="ob-goal-target">
                <AmountInput id="ob-goal-target" value={draft.goal.targetMinor} symbol={currency.symbol} onChange={(minor) => patch({ goal: { ...draft.goal, targetMinor: minor } })} />
              </Field>
              <Field label="Target month" htmlFor="ob-goal-month">
                <TextInput id="ob-goal-month" type="month" value={draft.goal.month} onChange={(event) => patch({ goal: { ...draft.goal, month: event.target.value } })} />
              </Field>
            </div>
            <Field label="Kind of goal" htmlFor="ob-goal-kind">
              <Select id="ob-goal-kind" value={draft.goal.kind} onChange={(event) => patch({ goal: { ...draft.goal, kind: event.target.value as GoalKind } })}>
                {GOAL_KINDS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Footer busy={busy} onBack={() => void go(6)} onNext={() => void run(saveGoalDraft, 8)} nextLabel={draft.goal.name.trim() && draft.goal.targetMinor !== null ? "Save goal" : "Skip for now"} />
          </Stage>
        ) : null}

        {step === 8 ? <SecurityStage {...props} onBack={() => void go(7)} onNext={() => void go(9)} /> : null}
        {step === 9 ? <CompanionStage {...props} onBack={() => void go(8)} onFinish={() => void finish()} /> : null}

        {error ? (
          <p className="mt-4 text-sm text-negative" role="alert">
            {error}
          </p>
        ) : null}
      </main>
    </div>
  );
}

const GOAL_KINDS: Array<[GoalKind, string]> = [
  ["custom", "Something else"],
  ["emergency_fund", "Emergency fund"],
  ["travel", "Travel"],
  ["education", "Education"],
  ["electronics", "Electronics"],
  ["vehicle", "Vehicle"],
  ["home", "Home"],
  ["debt_repayment", "Debt repayment"]
];

function Footer({ onBack, onNext, nextLabel, busy }: { onBack: () => void; onNext: () => void; nextLabel: string; busy: boolean }) {
  return (
    <div className="sticky bottom-0 -mx-1 mt-2 flex gap-2 border-t border-line bg-bg px-1 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3">
      <Button variant="ghost" icon={<ArrowLeft className="h-4 w-4" aria-hidden />} onClick={onBack} disabled={busy} className="px-3">
        Back
      </Button>
      <Button variant="primary" className="flex-1" loading={busy} onClick={onNext} icon={<ArrowRight className="h-4 w-4" aria-hidden />}>
        {nextLabel}
      </Button>
    </div>
  );
}

interface StageProps {
  settings: AppSettings;
  draft: Draft;
  patch: (partial: Partial<Draft>) => void;
  currency: AppSettings["baseCurrency"];
  symbol: string;
  busy: boolean;
}

function SecurityStage({ settings, onBack, onNext }: StageProps & { onBack: () => void; onNext: () => void }) {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [bioAvailable, setBioAvailable] = useState(false);
  const [bioBusy, setBioBusy] = useState(false);

  useEffect(() => {
    void persistentStorageStatus().then((status) => setPersisted(status.persisted));
    void biometricAvailable().then(setBioAvailable);
  }, []);

  const enableBiometrics = async (): Promise<void> => {
    setBioBusy(true);
    const ok = await registerBiometric();
    setBioBusy(false);
    if (ok) {
      await updateSettings({ biometricEnabled: true });
      toast("Biometric unlock is on");
    } else toast("The device could not set up biometrics", { tone: "info" });
  };

  return (
    <Stage eyebrow="Privacy" title="Yours alone" body="Your ledger lives in this browser's storage on this device. There is no account, no server copy and no analytics. Add a lock so only you can open it.">
      <Card>
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-lime" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-fg">Keep data on this device</p>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-3">Asks the browser to keep ARTHA's storage from being cleared when space runs low.</p>
            {persisted ? (
              <p className="mt-2 flex items-center gap-1.5 text-xs text-positive">
                <Check className="h-3.5 w-3.5" aria-hidden /> Storage is persistent
              </p>
            ) : (
              <Button
                size="sm"
                className="mt-3"
                onClick={() =>
                  void requestPersistentStorage().then((granted) => {
                    setPersisted(granted);
                    toast(granted ? "Storage is now persistent" : "The browser declined for now", { tone: granted ? "success" : "info" });
                  })
                }
              >
                Request persistent storage
              </Button>
            )}
          </div>
        </div>
      </Card>

      <Card>
        <div className="flex items-start gap-3">
          <Lock className="mt-0.5 h-5 w-5 shrink-0 text-lime" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-fg">App lock</p>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-3">A four-digit PIN, asked each time ARTHA opens. Only a salted hash of it is stored.</p>
            {settings.lockEnabled ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Pill tone="lime">
                  <Check className="mr-1 h-3 w-3" aria-hidden /> PIN is on
                </Pill>
                <Button size="sm" onClick={() => setPinOpen(true)}>
                  Change PIN
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
                    void clearPin().then(() => {
                      setPinOpen(false);
                      toast("App lock turned off");
                    })
                  }
                >
                  Turn off
                </Button>
              </div>
            ) : pinOpen ? null : (
              <Button size="sm" className="mt-3" onClick={() => setPinOpen(true)}>
                Set a PIN
              </Button>
            )}
          </div>
        </div>
        {pinOpen ? (
          <div className="mt-4">
            <PinForm
              onSaved={() => {
                setPinOpen(false);
                toast("App lock is on");
              }}
              onCancel={() => setPinOpen(false)}
            />
          </div>
        ) : null}
      </Card>

      {bioAvailable || settings.biometricEnabled ? (
        <Card>
          <div className="flex items-start gap-3">
            <Fingerprint className="mt-0.5 h-5 w-5 shrink-0 text-lime" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-fg">Unlock with biometrics</p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-3">Face or fingerprint instead of the PIN. The check happens on your device; ARTHA only learns that it passed.</p>
              <div className="mt-3 flex items-center gap-2">
                <Toggle checked={settings.biometricEnabled} onChange={(checked) => void (checked ? enableBiometrics() : updateSettings({ biometricEnabled: false }))} label="" className="w-auto py-0" disabled={!settings.lockEnabled || bioBusy} />
                <span className="text-xs text-fg-3">{!settings.lockEnabled ? "Set a PIN first" : settings.biometricEnabled ? "On" : "Off"}</span>
              </div>
            </div>
          </div>
        </Card>
      ) : null}

      <Footer busy={false} onBack={onBack} onNext={onNext} nextLabel="Continue" />
    </Stage>
  );
}

function CompanionStage({ onFinish, onBack }: StageProps & { onFinish: () => void; onBack: () => void }) {
  const [standalone] = useState(() => isStandalone());
  const [modelId, setModelId] = useState(MODEL_CATALOG[0]!.id);
  const status = useAiStore((state) => state.status);
  const downloadedId = useAiStore((state) => state.downloadedId);
  const options = MODEL_CATALOG.filter((model) => model.runtime === "transformers");
  const model = options.find((entry) => entry.id === modelId) ?? options[0]!;
  const alreadyOnDevice = downloadedId === model.id;

  const download = (): void => {
    void useAiStore.getState().select(model.id);
    void useAiStore.getState().load();
    onFinish();
  };

  return (
    <Stage eyebrow="Companion" title="An assistant that never phones home" body="The companion turns everyday language into entries and answers questions about your money. A small language model runs entirely on this device, so nothing you type leaves it.">
      <Card tone="lime">
        <div className="flex items-start gap-3">
          <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-lime" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-fg">{standalone ? "Add the on-device model" : "Install ARTHA to add the on-device model"}</p>
            <p className="mt-1 text-xs leading-relaxed text-fg-2">
              {standalone
                ? `About ${formatBytes(model.approxBytes)} download. It needs roughly 1 GB of free memory and uses WebGPU when the device has it, otherwise the CPU (slower). ARTHA works fully without it.`
                : "The model is offered once ARTHA is installed as an app. Until then, entries are understood with the built-in rules, and everything else works as usual."}
            </p>
          </div>
        </div>
        {standalone ? (
          <>
            <Select aria-label="Model" value={model.id} onChange={(event) => setModelId(event.target.value)} className="mt-4">
              {options.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.label} · {formatBytes(entry.approxBytes)}
                </option>
              ))}
            </Select>
            <Button variant="primary" className="mt-3 w-full" onClick={download} loading={status === "downloading" || status === "loading"} disabled={alreadyOnDevice}>
              {alreadyOnDevice ? "Already on this device" : `Download and continue`}
            </Button>
            <p className="mt-2 text-xs text-fg-3">Downloads in the background. Cancel or retry any time in Companion.</p>
          </>
        ) : null}
      </Card>
      <NlTryIt />
      <Card>
        <p className="text-sm font-medium text-fg">What the dashboard tells you</p>
        <ul className="mt-2 flex flex-col gap-2 text-xs leading-relaxed text-fg-3">
          <li><span className="text-fg-2">Free to spend</span> — your liquid accounts minus bills due within 30 days.</li>
          <li><span className="text-fg-2">Net worth</span> — everything you own, minus everything you owe.</li>
          <li><span className="text-fg-2">Budget used</span> — how far through this month's limits you are, with the days left.</li>
          <li><span className="text-fg-2">Saved</span> — what you kept of what came in this month.</li>
        </ul>
      </Card>
      <p className="text-xs text-fg-3">Not now: you can add the model later from Companion.</p>
      <Footer busy={false} onBack={onBack} onNext={onFinish} nextLabel="Finish" />
    </Stage>
  );
}


/** A small live demonstration of natural-language entry, using the real parser. */
function NlTryIt() {
  const [text, setText] = useState("Spent 450 on dinner with friends.");
  const today = todayKey();
  const result = parseWithRules(text, { today, accounts: [{ name: "HDFC Bank", type: "savings" }, { name: "Cash", type: "cash" }] });
  return (
    <Card>
      <p className="text-sm font-medium text-fg">Try plain-language entry</p>
      <p className="mt-1 text-xs text-fg-3">This is the actual parser. In the app you confirm before anything is saved.</p>
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-label="Try a phrase"
        className="mt-3 w-full rounded-2xl border border-line bg-bg-2 px-4 py-3 text-sm text-fg focus:border-lime-line focus:outline-none"
      />
      <div className="mt-2 flex flex-wrap gap-1.5">
        <span className="rounded-full border border-line bg-bg-2 px-2.5 py-1 text-xs text-fg">{TYPE_META[result.type === "unclear" ? "expense" : result.type].label}</span>
        <span className="rounded-full border border-line bg-bg-2 px-2.5 py-1 text-xs tnum text-fg">{formatMoney(result.amountMinor ?? 0, "INR", { hideDecimals: true })}</span>
        <span className="rounded-full border border-line bg-bg-2 px-2.5 py-1 text-xs text-fg">{categoryText(result.categoryId, result.subcategoryId)}</span>
        <span className="rounded-full border border-line bg-bg-2 px-2.5 py-1 text-xs text-fg">{resolveDateExpr(result.dateExpr, today)}</span>
      </div>
    </Card>
  );
}
