"use client";

import { useMemo, useState } from "react";
import { CalendarDays, Check, Pencil, Plus, Trash2, Undo2, Wallet } from "lucide-react";
import type { Bill, CurrencyCode } from "@/types/finance";
import type { BillOccurrence } from "@/lib/finance/bills";
import { useLedger, useSettingsValue } from "@/lib/db/queries";
import { useLedgerView } from "@/lib/app/selectors";
import { payBill, unpayBill } from "@/lib/finance/workflows";
import { paymentHistory } from "@/lib/finance/bills";
import { deleteBill, saveBill } from "@/lib/finance/repos";
import { formatCompact, formatMoney } from "@/lib/finance/money";
import { relativeDateLabel, todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AmountInput, Field, Select, TextInput } from "@/components/ui/field";
import { EmptyState, Pill, Skeleton, toast } from "@/components/ui/feedback";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { IconTile } from "@/components/ui/card";
import { categoryIconFor, accountTypeLabel } from "@/components/ui/finance";
import { ACCOUNT_TYPE_META } from "@/components/ui/finance";

const BILL_KINDS: Array<[Bill["kind"], string]> = [
  ["rent", "Rent"],
  ["utilities", "Utilities"],
  ["internet", "Internet"],
  ["mobile", "Mobile"],
  ["insurance", "Insurance"],
  ["subscription", "Subscription"],
  ["emi", "EMI"],
  ["credit_card", "Credit card bill"],
  ["membership", "Membership"],
  ["income", "Recurring income"],
  ["other", "Other"]
];

const FREQUENCIES: Array<[Bill["frequency"], string]> = [
  ["monthly", "Every month"],
  ["weekly", "Every week"],
  ["quarterly", "Every quarter"],
  ["half_yearly", "Every six months"],
  ["yearly", "Every year"]
];

function kindLabel(kind: Bill["kind"]): string {
  return BILL_KINDS.find(([value]) => value === kind)?.[1] ?? "Bill";
}

export default function BillsPage() {
  const { ready, view } = useLedgerView();
  const { data } = useLedger();
  const { settings } = useSettingsValue();
  const [editing, setEditing] = useState<Bill | null>(null);
  const [creating, setCreating] = useState(false);
  const [paying, setPaying] = useState<BillOccurrence | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Bill | null>(null);
  const [busy, setBusy] = useState(false);
  const today = todayKey();
  const currency: CurrencyCode = settings?.baseCurrency ?? "INR";

  const history = useMemo(() => (ready ? paymentHistory(data.bills, data.payments, 8) : []), [ready, data.bills, data.payments]);

  if (!ready || !view) return <BillsSkeleton />;

  const { upcoming, overdue, nextPaymentsMinor, monthlyCommitmentsMinor } = view.bills;

  async function remove(bill: Bill) {
    setBusy(true);
    try {
      const result = await deleteBill(bill.id);
      toast(result.archived ? `“${bill.name}” set inactive` : `“${bill.name}” deleted`, { body: result.message, tone: "info" });
      setConfirmDelete(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Bills</h1>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">Bills</h2>
          <p className="mt-1 text-sm text-fg-3">Rent, EMIs, subscriptions and every recurring commitment, with their due dates kept in view.</p>
        </div>
        <Button variant="primary" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>
          Add
        </Button>
      </div>

      {data.bills.length === 0 ? (
        <EmptyState
          icon={<Wallet className="h-6 w-6" aria-hidden />}
          title="Nothing due yet"
          body="Add rent, EMIs, phone and streaming bills. ARTHA keeps the due dates and the payment history."
          action={
            <Button variant="primary" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>
              Add a bill
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Card>
              <p className="mono-label">Due in the next 30 days</p>
              <p className="display-figure mt-1 text-3xl text-fg">{formatMoney(nextPaymentsMinor, currency, { hideDecimals: true })}</p>
              <p className="mt-1 text-xs text-fg-3">
                {upcoming.length} {upcoming.length === 1 ? "bill" : "bills"} upcoming
              </p>
            </Card>
            <Card className={overdue.length ? "border-warning/40" : undefined}>
              <p className="mono-label">Costs per month on average</p>
              <p className="display-figure mt-1 text-3xl text-fg">{formatMoney(monthlyCommitmentsMinor, currency, { hideDecimals: true })}</p>
              <p className="mt-1 text-xs text-fg-3">
                {overdue.length ? (
                  <span className="text-warning">
                    {overdue.length} {overdue.length === 1 ? "bill is" : "bills are"} overdue
                  </span>
                ) : (
                  "Nothing overdue"
                )}
              </p>
            </Card>
          </div>

          {overdue.length ? (
            <section>
              <h2 className="mb-2 text-sm font-medium text-warning">Overdue</h2>
              <ul className="flex flex-col gap-2">
                {overdue.map((occurrence) => (
                  <li key={`${occurrence.bill.id}-${occurrence.dueDate}`}>
                    <BillRow occurrence={occurrence} today={today} onPay={() => setPaying(occurrence)} onEdit={() => setEditing(occurrence.bill)} onDelete={() => setConfirmDelete(occurrence.bill)} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section>
            <h2 className="mb-2 text-sm font-medium text-fg-3">Upcoming</h2>
            {upcoming.length ? (
              <ul className="flex flex-col gap-2">
                {upcoming.map((occurrence) => (
                  <li key={`${occurrence.bill.id}-${occurrence.dueDate}`}>
                    <BillRow occurrence={occurrence} today={today} onPay={() => setPaying(occurrence)} onEdit={() => setEditing(occurrence.bill)} onDelete={() => setConfirmDelete(occurrence.bill)} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center text-sm text-fg-3">Nothing due in the next 30 days.</p>
            )}
          </section>

          {history.length ? (
            <section>
              <h2 className="mb-2 text-sm font-medium text-fg-3">Recently paid</h2>
              <ul className="overflow-hidden rounded-2xl border border-line bg-surface">
                {history.map((entry) => (
                  <li key={`${entry.billId}-${entry.dueDate}`} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-surface-2 text-fg-2">
                      <Check className="h-4 w-4" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm text-fg">{entry.billName}</p>
                      <p className="truncate text-xs text-fg-3">Due {entry.dueDate} · paid {entry.paidOn}</p>
                    </div>
                    <span className="tnum text-sm font-medium text-fg">{formatMoney(entry.amountMinor, currency, { hideDecimals: true })}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {paying ? <PaySheet occurrence={paying} accounts={data.accounts.filter((account) => !account.archived)} onClose={() => setPaying(null)} /> : null}

      <BillFormSheet
        open={editing !== null || creating}
        bill={editing}
        accounts={data.accounts.filter((account) => !account.archived)}
        onClose={() => { setEditing(null); setCreating(false); }}
        onSaved={() => {
          setEditing(null);
          setCreating(false);
          toast(editing ? "Bill updated" : "Bill added", { tone: "info" });
        }}
      />

      <ConfirmDialog
        open={confirmDelete !== null}
        title={`Delete “${confirmDelete?.name ?? ""}”?`}
        message="The bill and its payment records are removed. Entries already in your ledger stay."
        confirmLabel="Delete"
        tone="danger"
        loading={busy}
        onClose={() => setConfirmDelete(null)}
        onConfirm={() => confirmDelete && void remove(confirmDelete)}
      />
    </div>
  );
}

function BillRow({ occurrence, today, onPay, onEdit, onDelete }: { occurrence: BillOccurrence; today: string; onPay: () => void; onEdit: () => void; onDelete: () => void }) {
  const overdue = occurrence.status === "overdue";
  return (
    <Card className={cn(overdue && "border-warning/40")}>
      <div className="flex items-center gap-3">
        <IconTile>{categoryIconFor(occurrence.bill.categoryId)}</IconTile>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-fg">{occurrence.bill.name}</p>
          <p className="truncate text-xs text-fg-3">
            {kindLabel(occurrence.bill.kind)} · <span className={overdue ? "text-warning" : undefined}>{relativeDateLabel(occurrence.dueDate, today)}</span>
          </p>
        </div>
        <span className="tnum shrink-0 text-sm font-semibold text-fg">{formatMoney(occurrence.bill.amountMinor, occurrence.bill.currency, { hideDecimals: true })}</span>
      </div>
      <div className="mt-3 flex items-center gap-2">
        {overdue ? <Pill tone="warning">Overdue</Pill> : <Pill>{relativeLabel(occurrence.daysUntil)}</Pill>}
        <div className="ml-auto flex items-center gap-1">
          <Button size="sm" variant="primary" onClick={onPay}>
            Mark paid
          </Button>
          <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" aria-hidden />} aria-label={`Edit ${occurrence.bill.name}`} onClick={onEdit} />
          <Button size="sm" variant="ghost" className="text-fg-3 hover:text-negative" icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />} aria-label={`Delete ${occurrence.bill.name}`} onClick={onDelete} />
        </div>
      </div>
    </Card>
  );
}

function relativeLabel(daysUntil: number): string {
  if (daysUntil <= 0) return "Due";
  if (daysUntil === 1) return "Due tomorrow";
  return `Due in ${daysUntil} days`;
}

function PaySheet({ occurrence, accounts, onClose }: { occurrence: BillOccurrence; accounts: { id: string; name: string; type: Parameters<typeof accountTypeLabel>[0] }[]; onClose: () => void }) {
  const { bill } = occurrence;
  const [amount, setAmount] = useState<number | null>(bill.amountMinor);
  const [paidOn, setPaidOn] = useState(todayKey());
  const [accountId, setAccountId] = useState(bill.accountId);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function pay() {
    if (amount === null || amount <= 0) {
      setError("Enter the amount paid.");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await payBill(bill.id, { dueDate: occurrence.dueDate, paidOn, amountMinor: amount, accountId });
    if (result.ok) {
      toast("Bill marked paid", { body: `${formatMoney(amount, bill.currency)} for ${bill.name} recorded in your ledger.`, tone: "info" });
      onClose();
    } else {
      setError(result.error);
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={`Pay ${bill.name}`}
      description={`Due ${relativeDateLabel(occurrence.dueDate, todayKey())}`}
      footer={
        <div className="flex gap-2">
          <Button onClick={onClose} className="flex-1">Cancel</Button>
          <Button variant="primary" className="flex-1" loading={busy} onClick={() => void pay()}>
            Record payment
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="Amount" htmlFor="pay-amount" hint={amount !== bill.amountMinor ? "The bill is usually " + formatMoney(bill.amountMinor, bill.currency) : undefined}>
          <AmountInput id="pay-amount" symbol="₹" size="lg" value={amount} onChange={setAmount} />
        </Field>
        <Field label="Paid on" htmlFor="pay-date">
          <TextInput id="pay-date" type="date" value={paidOn} onChange={(event) => setPaidOn(event.target.value)} />
        </Field>
        <Field label="From account" htmlFor="pay-account">
          <Select id="pay-account" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </Select>
        </Field>
        {occurrence.payment ? (
          <p className="flex items-center gap-2 text-xs text-fg-3">
            <Undo2 className="h-3.5 w-3.5" aria-hidden />A payment for this due date is already recorded.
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

function BillFormSheet({ open, bill, accounts, onClose, onSaved }: { open: boolean; bill: Bill | null; accounts: { id: string; name: string; type: Parameters<typeof accountTypeLabel>[0] }[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(bill?.name ?? "");
  const [kind, setKind] = useState<Bill["kind"]>(bill?.kind ?? "utilities");
  const [amount, setAmount] = useState<number | null>(bill?.amountMinor ?? null);
  const [frequency, setFrequency] = useState<Bill["frequency"]>(bill?.frequency ?? "monthly");
  const [dueDay, setDueDay] = useState(bill?.dueDay ?? 5);
  const [accountId, setAccountId] = useState(bill?.accountId ?? accounts[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!name.trim() || amount === null || amount <= 0 || !accountId) {
      setError("Give the bill a name, an amount and an account.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await saveBill({
        id: bill?.id,
        name: name.trim(),
        kind,
        amountMinor: amount,
        currency: bill?.currency ?? "INR",
        frequency,
        interval: bill?.interval ?? 1,
        dueDay: frequency === "monthly" || frequency === "quarterly" || frequency === "half_yearly" || frequency === "yearly" ? dueDay : null,
        dueMonth: null,
        weekday: null,
        startDate: bill?.startDate ?? `${todayKey().slice(0, 7)}-01`,
        endDate: null,
        categoryId: bill?.categoryId ?? null,
        accountId,
        active: bill?.active ?? true,
        note: bill?.note ?? null
      });
      if (result.ok) onSaved();
      else setError(result.error ?? "Check the details and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={bill ? "Edit bill" : "Add a bill"}
      description="Recurring commitments appear on the calendar and on Home before they fall due."
      footer={
        <div className="flex gap-2">
          <Button onClick={onClose} className="flex-1">Cancel</Button>
          <Button variant="primary" className="flex-1" loading={busy} onClick={() => void save()}>
            {bill ? "Save changes" : "Add bill"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="Name" htmlFor="bill-name">
          <TextInput id="bill-name" value={name} maxLength={80} placeholder="House rent" onChange={(event) => setName(event.target.value)} autoComplete="off" />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Kind" htmlFor="bill-kind">
            <Select id="bill-kind" value={kind} onChange={(event) => setKind(event.target.value as Bill["kind"])}>
              {BILL_KINDS.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </Select>
          </Field>
          <Field label="Amount" htmlFor="bill-amount">
            <AmountInput id="bill-amount" symbol="₹" value={amount} onChange={setAmount} />
          </Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="How often" htmlFor="bill-frequency">
            <Select id="bill-frequency" value={frequency} onChange={(event) => setFrequency(event.target.value as Bill["frequency"])}>
              {FREQUENCIES.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </Select>
          </Field>
          {frequency !== "weekly" ? (
            <Field label="Due day" htmlFor="bill-day" hint="Day of the month.">
              <Select id="bill-day" value={String(dueDay)} onChange={(event) => setDueDay(Number(event.target.value))}>
                {Array.from({ length: 28 }, (_, index) => (
                  <option key={index + 1} value={index + 1}>
                    {index + 1}
                    {index === 0 ? "st" : index === 1 ? "nd" : index === 2 ? "rd" : "th"}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
        </div>
        <Field label="Paid from" htmlFor="bill-account">
          <Select id="bill-account" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} · {accountTypeLabel(account.type)}
              </option>
            ))}
          </Select>
        </Field>
        {error ? (
          <p className="text-xs text-negative" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}

function BillsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-9 w-32" />
      <div className="grid gap-3 sm:grid-cols-2">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
      </div>
      <Skeleton className="h-24 rounded-2xl" />
      <Skeleton className="h-24 rounded-2xl" />
    </div>
  );
}
