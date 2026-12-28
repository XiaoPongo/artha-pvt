"use client";

import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import type { Account, ValuationEntry } from "@/types/finance";
import { createTransaction } from "@/lib/transactions/service";
import { addValuation, deleteValuation } from "@/lib/finance/repos";
import { currencyInfo } from "@/config/currencies";
import { formatMoney } from "@/lib/finance/money";
import { formatDate, todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button, IconButton } from "@/components/ui/button";
import { AmountInput, Field, Select, TextArea, TextInput } from "@/components/ui/field";
import { toast } from "@/components/ui/feedback";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";

function noteDuplicates(count: number) {
  if (count > 0) toast("Saved. A similar entry already exists", { body: `${count} ${count === 1 ? "entry looks" : "entries look"} close to this one. Check the list if that is unexpected.`, tone: "info" });
}

/* ------------------------------------------------------------------ */
/* Transfer                                                            */
/* ------------------------------------------------------------------ */

interface TransferSheetProps {
  open: boolean;
  onClose: () => void;
  accounts: Account[];
  /** Account to preselect as the source, when it is an asset. */
  fromId?: string | null;
}

/** Moves money between two accounts. A transfer is never income or expense. */
export function TransferSheet({ open, onClose, accounts, fromId = null }: TransferSheetProps) {
  const active = accounts.filter((account) => !account.archived);
  const first = active.find((account) => account.id === fromId) ?? active[0] ?? null;
  const [from, setFrom] = useState(first?.id ?? "");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(todayKey());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const source = active.find((account) => account.id === from) ?? null;
  const target = active.find((account) => account.id === to) ?? null;
  const symbol = currencyInfo(source?.currency ?? "INR").symbol;
  const sameCurrency = !!source && !!target && source.currency === target.currency;
  const sameAccount = !!source && !!target && source.id === target.id;

  async function submit() {
    if (!source || !target || amount === null) return;
    setBusy(true);
    setError(null);
    try {
      const result = await createTransaction({
        amountMinor: amount,
        currency: source.currency,
        type: "transfer",
        accountId: source.id,
        counterAccountId: target.id,
        description: note.trim() || `To ${target.name}`,
        date,
        time: null,
        source: "manual"
      });
      if (result.ok) {
        noteDuplicates(result.duplicates.length);
        toast("Transfer added", { body: `${formatMoney(amount, source.currency)} from ${source.name} to ${target.name}.`, tone: "info" });
        onClose();
      } else setError(result.error ?? "The transfer could not be saved.");
    } catch {
      setError("The transfer could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Transfer"
      description="Moving money between your own accounts. It does not change your income or spending."
      footer={
        <Button variant="primary" className="w-full" loading={busy} disabled={!source || !target || !sameCurrency || sameAccount || amount === null || amount <= 0} onClick={() => void submit()}>
          Add transfer
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="From" htmlFor="transfer-from">
          <Select id="transfer-from" value={from} onChange={(event) => setFrom(event.target.value)}>
            {active.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="To" htmlFor="transfer-to" error={sameAccount ? "Pick a different account." : undefined}>
          <Select id="transfer-to" value={to} onChange={(event) => setTo(event.target.value)}>
            <option value="">Choose an account</option>
            {active
              .filter((account) => account.id !== from)
              .map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
          </Select>
        </Field>
        {source && target && !sameCurrency ? (
          <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning" role="alert">
            {source.name} uses {source.currency} and {target.name} uses {target.currency}. ARTHA does not convert between currencies yet, so record this as two entries in each account's own currency.
          </p>
        ) : null}
        <AmountField label="Amount" value={amount} onChange={setAmount} symbol={symbol} id="transfer-amount" />
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Date" htmlFor="transfer-date">
            <TextInput id="transfer-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
          <Field label="Note" htmlFor="transfer-note" hint="Optional.">
            <TextInput id="transfer-note" value={note} maxLength={200} placeholder="Rent to savings" onChange={(event) => setNote(event.target.value)} autoComplete="off" />
          </Field>
        </div>
        {error ? (
          <p className="text-xs text-negative" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}

function AmountField({ id, label, value, onChange, symbol, hint }: { id: string; label: string; value: number | null; onChange: (minor: number | null) => void; symbol: string; hint?: string }) {
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <AmountInput id={id} symbol={symbol} value={value} onChange={onChange} size="lg" />
    </Field>
  );
}

/* ------------------------------------------------------------------ */
/* Reconcile                                                           */
/* ------------------------------------------------------------------ */

interface ReconcileSheetProps {
  open: boolean;
  onClose: () => void;
  account: Account | null;
  /** Ledger balance in minor units at today's date. */
  ledgerMinor: number | null;
}

/**
 * Balance check: the user types the balance their bank or wallet shows right
 * now and the difference becomes one adjustment entry, so the ledger keeps a
 * complete history of every correction.
 */
export function ReconcileSheet({ open, onClose, account, ledgerMinor }: ReconcileSheetProps) {
  const [counted, setCounted] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const difference = useMemo(() => (counted === null || ledgerMinor === null ? null : counted - ledgerMinor), [counted, ledgerMinor]);
  const currency = account?.currency ?? "INR";

  async function submit() {
    if (!account || difference === null || difference === 0) return;
    setBusy(true);
    setError(null);
    try {
      const result = await createTransaction({
        amountMinor: Math.abs(difference),
        currency,
        type: "adjustment",
        direction: difference > 0 ? "in" : "out",
        accountId: account.id,
        description: note.trim() || "Balance check",
        date: todayKey(),
        time: null,
        source: "adjustment"
      });
      if (result.ok) {
        toast("Ledger brought in line", { body: `An adjustment of ${formatMoney(Math.abs(difference), currency)} was added to ${account.name}.`, tone: "info" });
        onClose();
      } else setError(result.error ?? "The adjustment could not be saved.");
    } catch {
      setError("The adjustment could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Check the balance"
      description="Compare your ledger with what the bank or wallet shows. The difference is saved as one adjustment."
      footer={
        <Button variant="primary" className="w-full" loading={busy} disabled={difference === null || difference === 0} onClick={() => void submit()}>
          {difference === null ? "Enter the balance you see" : difference === 0 ? "Balances match" : `Adjust by ${formatMoney(Math.abs(difference), currency)}`}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <dl className="overflow-hidden rounded-2xl border border-line text-sm">
          <div className="flex items-center justify-between gap-4 border-b border-line px-4 py-3">
            <dt className="text-fg-3">Ledger balance</dt>
            <dd className="tnum font-medium text-fg">{ledgerMinor === null ? "—" : formatMoney(ledgerMinor, currency)}</dd>
          </div>
          <div className="flex items-center justify-between gap-4 px-4 py-3">
            <dt className="text-fg-3">Difference</dt>
            <dd className={cn("tnum font-medium", difference === null ? "text-fg-3" : difference === 0 ? "text-positive" : "text-fg")}>
              {difference === null ? "—" : difference === 0 ? "None" : `${difference > 0 ? "+" : "−"}${formatMoney(Math.abs(difference), currency)}`}
            </dd>
          </div>
        </dl>
        <AmountField id="reconcile-counted" label="Balance right now" hint="What the bank's app or your wallet shows, including paise." value={counted} onChange={setCounted} symbol={currencyInfo(currency).symbol} />
        <Field label="Note" htmlFor="reconcile-note" hint="Optional. Shown on the adjustment.">
          <TextArea id="reconcile-note" value={note} maxLength={200} placeholder="Cash counted, missed UPI payment" onChange={(event) => setNote(event.target.value)} />
        </Field>
        {difference !== null && difference !== 0 ? (
          <p className="text-xs text-fg-3">
            {difference > 0 ? "Your ledger is lower than the real balance, so the adjustment adds money to the account." : "Your ledger is higher than the real balance, so the adjustment removes money from the account."}
          </p>
        ) : null}
        {error ? (
          <p className="text-xs text-negative" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */
/* Manual valuations                                                   */
/* ------------------------------------------------------------------ */

interface ValuationSheetProps {
  open: boolean;
  onClose: () => void;
  account: Account | null;
  valuations: ValuationEntry[];
}

/** Records what a manually valued account (property, portfolio, deposit) is worth on a date. */
export function ValuationSheet({ open, onClose, account, valuations }: ValuationSheetProps) {
  const [value, setValue] = useState<number | null>(null);
  const [date, setDate] = useState(todayKey());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<ValuationEntry | null>(null);
  const currency = account?.currency ?? "INR";
  const ordered = [...valuations].sort((a, b) => (a.date < b.date ? 1 : -1));

  async function submit() {
    if (!account || value === null) return;
    setBusy(true);
    setError(null);
    try {
      const result = await addValuation({ accountId: account.id, date, valueMinor: value, note: note.trim() || null });
      if (result.ok) {
        toast("Valuation saved", { body: `${account.name} is now ${formatMoney(value, currency)} as of ${formatDate(date)}.`, tone: "info" });
        setValue(null);
        setNote("");
      } else setError(result.error ?? "The valuation could not be saved.");
    } catch {
      setError("The valuation could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!removing) return;
    await deleteValuation(removing.id);
    setRemoving(null);
  }

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title="Record a valuation"
        description={account ? `What ${account.name} is worth on a given day. ARTHA uses the latest valuation on or before each date.` : undefined}
        footer={
          <Button variant="primary" className="w-full" loading={busy} disabled={value === null} onClick={() => void submit()}>
            Save valuation
          </Button>
        }
      >
        <div className="flex flex-col gap-5">
          <AmountField id="valuation-value" label="Value" value={value} onChange={setValue} symbol={currencyInfo(currency).symbol} />
          <Field label="Date" htmlFor="valuation-date">
            <TextInput id="valuation-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </Field>
          <Field label="Note" htmlFor="valuation-note" hint="Optional.">
            <TextInput id="valuation-note" value={note} maxLength={300} placeholder="After the December statement" onChange={(event) => setNote(event.target.value)} autoComplete="off" />
          </Field>
          {error ? (
            <p className="text-xs text-negative" role="alert">
              {error}
            </p>
          ) : null}

          {ordered.length ? (
            <div>
              <p className="mono-label mb-2">History</p>
              <ul className="overflow-hidden rounded-2xl border border-line">
                {ordered.map((entry) => (
                  <li key={entry.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
                    <div className="min-w-0 flex-1">
                      <p className="tnum text-sm font-medium text-fg">{formatMoney(entry.valueMinor, currency)}</p>
                      <p className="truncate text-xs text-fg-3">
                        {formatDate(entry.date, { day: "numeric", month: "short", year: "numeric" })}
                        {entry.note ? ` · ${entry.note}` : ""}
                      </p>
                    </div>
                    <IconButton label={`Remove the valuation from ${formatDate(entry.date)}`} className="text-fg-3 hover:bg-negative/10 hover:text-negative" onClick={() => setRemoving(entry)}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </IconButton>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </Sheet>
      <ConfirmDialog
        open={removing !== null}
        title="Remove this valuation?"
        message={removing ? `${formatMoney(removing.valueMinor, currency)} on ${formatDate(removing.date)} is removed. The balance goes back to the earlier valuation.` : ""}
        confirmLabel="Remove"
        tone="danger"
        onClose={() => setRemoving(null)}
        onConfirm={() => void remove()}
      />
    </>
  );
}
