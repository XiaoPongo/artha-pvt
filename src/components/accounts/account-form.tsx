"use client";

import { useState } from "react";
import type { Account, AccountType, CurrencyCode, ValuationMode } from "@/types/finance";
import { CURRENCIES, currencyInfo } from "@/config/currencies";
import { accountTypes } from "@/lib/validation/schemas";
import { saveAccount } from "@/lib/finance/repos";
import { accountKind } from "@/lib/finance/ledger";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { AmountInput, Field, Select, TextArea, TextInput, Toggle } from "@/components/ui/field";
import { ACCOUNT_TYPE_META, accountTypeLabel } from "@/components/ui/finance";

const MANUAL_TYPES: AccountType[] = ["investment", "fixed_deposit", "other_asset"];

interface AccountFormProps {
  initial: Account | null;
  onSaved: (id: string) => void;
  onCancel: () => void;
}

/** Creates or edits an account. The opening balance is the only amount typed here; everything else comes from entries. */
export function AccountForm({ initial, onSaved, onCancel }: AccountFormProps) {
  const [name, setName] = useState(initial?.name ?? "");
  const [type, setType] = useState<AccountType>(initial?.type ?? "savings");
  const [currency, setCurrency] = useState<CurrencyCode>(initial?.currency ?? "INR");
  const [institution, setInstitution] = useState(initial?.institution ?? "");
  const [opening, setOpening] = useState<number | null>(initial ? initial.openingMinor : null);
  const [limit, setLimit] = useState<number | null>(initial?.creditLimitMinor ?? null);
  const [billingDay, setBillingDay] = useState(initial?.billingDay ?? 1);
  const [valuationMode, setValuationMode] = useState<ValuationMode>(initial?.valuationMode ?? "ledger");
  const [inNetWorth, setInNetWorth] = useState(initial?.includeInNetWorth ?? true);
  const [note, setNote] = useState(initial?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const kind = accountKind(type);
  const symbol = currencyInfo(currency).symbol;
  const manualAvailable = MANUAL_TYPES.includes(type);
  const mode: ValuationMode = manualAvailable ? valuationMode : "ledger";

  function pickType(next: AccountType) {
    setType(next);
    // A card is the only account with a limit and a billing day.
    if (next !== "credit_card") {
      setLimit(null);
    }
    if (!MANUAL_TYPES.includes(next)) setValuationMode("ledger");
  }

  async function save() {
    setError(null);
    setBusy(true);
    try {
      const result = await saveAccount({
        id: initial?.id,
        name,
        type,
        currency,
        openingMinor: opening ?? 0,
        creditLimitMinor: type === "credit_card" ? limit : null,
        institution: institution.trim() || null,
        billingDay: type === "credit_card" ? billingDay : null,
        note: note.trim() || null,
        includeInNetWorth: inNetWorth,
        archived: initial?.archived ?? false,
        valuationMode: mode
      });
      if (result.ok) onSaved(result.id);
      else setError(result.error ?? "Check the details and try again.");
    } catch {
      setError("The account could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Field label="Name" htmlFor="account-name" error={error}>
        <TextInput id="account-name" value={name} maxLength={60} placeholder={type === "credit_card" ? "SBI Credit Card" : type === "cash" ? "Cash in wallet" : "HDFC Savings"} onChange={(event) => setName(event.target.value)} autoComplete="off" />
      </Field>

      <Field label="Type" htmlFor="account-type-grid">
        <div id="account-type-grid" role="radiogroup" aria-label="Account type" className="grid grid-cols-3 gap-2">
          {accountTypes.map((option) => {
            const active = option === type;
            const Icon = ACCOUNT_TYPE_META[option].icon;
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => pickType(option)}
                className={cn(
                  "flex cursor-pointer flex-col items-center gap-2 rounded-2xl border px-2 py-4 text-center transition-colors",
                  active ? "border-lime-line bg-lime/10" : "border-line bg-bg-2 hover:border-line-strong"
                )}
              >
                <span className={cn("flex h-10 w-10 items-center justify-center rounded-xl border", active ? "border-lime-line text-lime" : "border-line text-fg-2")}>
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="text-xs leading-tight font-medium text-fg">{accountTypeLabel(option)}</span>
              </button>
            );
          })}
        </div>
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Currency" htmlFor="account-currency" hint="Each account keeps its own currency. ARTHA does not convert between them.">
          <Select id="account-currency" value={currency} onChange={(event) => setCurrency(event.target.value as CurrencyCode)}>
            {Object.values(CURRENCIES).map((item) => (
              <option key={item.code} value={item.code}>
                {item.label} ({item.code})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Bank or provider" htmlFor="account-institution" hint="Optional. Shown on the account.">
          <TextInput id="account-institution" value={institution} maxLength={80} placeholder="HDFC Bank" onChange={(event) => setInstitution(event.target.value)} autoComplete="off" />
        </Field>
      </div>

      <Field
        label={kind === "liability" ? "Amount you owe right now" : "Opening balance"}
        hint={kind === "liability" ? "The outstanding amount when you start using ARTHA. Paying it off is recorded as a transfer." : "The balance when you start using ARTHA. Leave empty for a new account."}
        htmlFor="account-opening"
      >
        <AmountInput id="account-opening" symbol={symbol} value={opening} onChange={setOpening} />
      </Field>

      {type === "credit_card" ? (
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Credit limit" htmlFor="account-limit">
            <AmountInput id="account-limit" symbol={symbol} value={limit} onChange={setLimit} />
          </Field>
          <Field label="Billing day" htmlFor="account-billing" hint="The day each month your statement is generated.">
            <Select id="account-billing" value={billingDay} onChange={(event) => setBillingDay(Number(event.target.value))}>
              {Array.from({ length: 28 }, (_, index) => (
                <option key={index + 1} value={index + 1}>
                  {index + 1}
                  {index === 0 ? "st" : index === 1 ? "nd" : index === 2 ? "rd" : "th"}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      ) : null}

      {manualAvailable ? (
        <Field label="Balance comes from" hint={mode === "manual" ? "You record the value now and then; ARTHA keeps the history." : "Entries in and out of this account."} htmlFor="account-valuation">
          <div id="account-valuation" className="grid grid-cols-2 gap-2 rounded-2xl border border-line bg-bg-2 p-1" role="radiogroup" aria-label="Balance source">
            {(
              [
                ["ledger", "Entries"],
                ["manual", "Manual valuation"]
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={mode === value}
                onClick={() => setValuationMode(value)}
                className={cn("cursor-pointer rounded-xl px-3 py-2 text-sm font-medium transition-colors", mode === value ? "bg-surface-3 text-fg" : "text-fg-3 hover:text-fg-2")}
              >
                {label}
              </button>
            ))}
          </div>
        </Field>
      ) : null}

      <Toggle checked={inNetWorth} onChange={setInNetWorth} label="Count in net worth" description="Turn off for accounts you only want to track." />

      <Field label="Note" htmlFor="account-note">
        <TextArea id="account-note" value={note} maxLength={300} placeholder="Anything worth remembering about this account" onChange={(event) => setNote(event.target.value)} />
      </Field>

      <div className="flex gap-2">
        <Button onClick={onCancel} className="flex-1">
          Cancel
        </Button>
        <Button variant="primary" className="flex-1" loading={busy} disabled={!name.trim()} onClick={() => void save()}>
          {initial ? "Save changes" : "Add account"}
        </Button>
      </div>
    </div>
  );
}

