"use client";

import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Copy, Pencil, ReceiptText, Sparkles, Trash2, Upload } from "lucide-react";
import type { Transaction } from "@/types/finance";
import { getDb } from "@/lib/db/schema";
import { useLedger, useAccountMap } from "@/lib/db/queries";
import { deleteTransaction, duplicateTransaction } from "@/lib/transactions/service";
import { formatMoney } from "@/lib/finance/money";
import { formatDate, relativeDateLabel, toDateKey, todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { toast } from "@/components/ui/feedback";
import { TYPE_META, amountText, categoryIconFor, categoryText, signedMinor } from "@/components/ui/finance";

const SOURCE_LABEL: Record<Transaction["source"], string> = {
  manual: "Entered by hand",
  companion: "Typed in everyday language",
  import: "Imported from a statement",
  recurring: "Added by a repeating entry",
  bill: "Paid from a bill",
  goal: "Saved towards a goal",
  adjustment: "Added by a balance check",
  demo: "Sample data"
};

interface DetailProps {
  txId: string | null;
  onClose: () => void;
  /** Opens the full form for an existing entry. */
  onEdit: (tx: Transaction) => void;
}

/** Everything recorded about one entry, with the actions that change it. */
export function TransactionDetail({ txId, onClose, onEdit }: DetailProps) {
  const tx = useLiveQuery(async () => (txId ? getDb().transactions.get(txId) : null), [txId]);
  const parts = useLiveQuery(async () => (txId ? getDb().transactions.where("parentId").equals(txId).toArray() : []), [txId]) ?? [];
  const series = useLiveQuery(async () => (tx?.seriesId ? getDb().recurringSeries.get(tx.seriesId) : Promise.resolve(null)), [tx?.seriesId]);
  const bill = useLiveQuery(async () => (tx?.billId ? getDb().bills.get(tx.billId) : null), [tx?.billId]);
  const goal = useLiveQuery(async () => (tx?.goalId ? getDb().goals.get(tx.goalId) : null), [tx?.goalId]);
  const { data } = useLedger();
  const accounts = useAccountMap(data.accounts);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = todayKey();

  if (!tx) return null;
  const account = accounts.get(tx.accountId);
  const counter = tx.counterAccountId ? accounts.get(tx.counterAccountId) : undefined;
  const signed = signedMinor(tx.amountMinor, tx.type, tx.direction);
  const amount = amountText(tx.amountMinor, tx.currency, tx.type, tx.direction);
  const summary = tx.categoryId ? categoryText(tx.categoryId, tx.subcategoryId) : TYPE_META[tx.type].label;
  const longDate = formatDate(tx.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" });

  async function remove() {
    setBusy(true);
    try {
      const result = await deleteTransaction(tx!.id);
      setConfirmDelete(false);
      onClose();
      toast("Entry deleted", { body: result.deleted > 1 ? `The entry and its ${result.deleted - 1} split parts were removed.` : undefined, tone: "info" });
    } catch {
      toast("Could not delete the entry", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function duplicate() {
    setBusy(true);
    try {
      const result = await duplicateTransaction(tx!.id, { date: today });
      if (result.ok) {
        onClose();
        toast("Entry copied", { body: `A copy was added for today. ${TYPE_META[tx!.type].label} of ${formatMoney(tx!.amountMinor, tx!.currency)}.` });
      } else toast("Could not copy the entry", { body: result.error, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  const facts: Array<[string, string]> = [
    ["Date", tx.time ? `${longDate} · ${tx.time}` : longDate],
    ["Account", counter ? `${account?.name ?? "Account"} → ${counter.name}` : (account?.name ?? "Account")],
    ["Category", summary]
  ];
  if (tx.merchant) facts.push(["Merchant", tx.merchant]);
  if (tx.note) facts.push(["Note", tx.note]);
  if (tx.tags.length) facts.push(["Tags", tx.tags.join(", ")]);
  if (series) facts.push(["Repeats", `${series.name} · ${series.frequency}`]);
  if (bill) facts.push(["Bill", bill.name]);
  if (goal) facts.push(["Goal", goal.name]);
  facts.push(["Added", SOURCE_LABEL[tx.source]]);
  facts.push(["Recorded", formatDate(toDateKey(new Date(tx.createdAt)), { day: "numeric", month: "short", year: "numeric" })]);

  return (
    <>
      <Sheet open onClose={onClose} title="Entry" description={relativeDateLabel(tx.date, today)} size="md">
        <div className="flex flex-col gap-5">
          <div>
            <p className={cn("display-figure text-4xl", signed > 0 ? "text-positive" : "text-fg")}>{amount}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-bg-2 px-2.5 py-1 text-xs font-medium text-fg-2">
                {tx.source === "companion" ? <Sparkles className="h-3.5 w-3.5 text-lime" aria-hidden /> : tx.source === "import" ? <Upload className="h-3.5 w-3.5" aria-hidden /> : <ReceiptText className="h-3.5 w-3.5" aria-hidden />}
                {TYPE_META[tx.type].label}
              </span>
              {tx.parentId ? <span className="rounded-full border border-line bg-bg-2 px-2.5 py-1 text-xs text-fg-2">Part of a split entry</span> : null}
            </div>
            <p className="mt-3 text-sm leading-relaxed text-fg-2">{tx.description || summary}</p>
          </div>

          <dl className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-line">
            {facts.map(([label, value]) => (
              <div key={label} className="flex items-start justify-between gap-4 px-4 py-3">
                <dt className="shrink-0 text-xs text-fg-3">{label}</dt>
                <dd className="text-right text-sm text-fg">{value}</dd>
              </div>
            ))}
          </dl>

          {parts.length ? (
            <div>
              <p className="mono-label mb-2">Split into {parts.length}</p>
              <ul className="overflow-hidden rounded-2xl border border-line">
                {parts.map((part) => (
                  <li key={part.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface-2 text-fg-2">{categoryIconFor(part.categoryId)}</span>
                    <span className="min-w-0 flex-1 truncate text-sm text-fg">{part.description || categoryText(part.categoryId, part.subcategoryId)}</span>
                    <span className="tnum text-sm font-medium text-fg">{formatMoney(part.amountMinor, part.currency, { hideDecimals: true })}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" icon={<Pencil className="h-4 w-4" aria-hidden />} onClick={() => onEdit(tx)}>
              Edit
            </Button>
            <Button icon={<Copy className="h-4 w-4" aria-hidden />} loading={busy} onClick={() => void duplicate()}>
              Copy for today
            </Button>
            <Button variant="ghost" className="ml-auto text-negative hover:bg-negative/10 hover:text-negative" icon={<Trash2 className="h-4 w-4" aria-hidden />} onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          </div>
        </div>
      </Sheet>
      <ConfirmDialog
        open={confirmDelete}
        title={parts.length ? "Delete this split entry?" : "Delete this entry?"}
        message={parts.length ? `The ${formatMoney(tx.amountMinor, tx.currency)} entry and its ${parts.length} parts are removed. Your account balances are recalculated.` : `${formatMoney(tx.amountMinor, tx.currency)} for ${tx.description || summary.toLowerCase()} is removed. Your account balances are recalculated.`}
        confirmLabel="Delete"
        tone="danger"
        loading={busy}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
      />
    </>
  );
}
