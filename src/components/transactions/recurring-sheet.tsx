"use client";

import { useState } from "react";
import { Plus, Repeat2, Trash2 } from "lucide-react";
import type { RecurringSeries } from "@/types/finance";
import { deleteRecurring, saveRecurring } from "@/lib/finance/repos";
import { formatMoney } from "@/lib/finance/money";
import { formatDate } from "@/lib/utils/date";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/button";
import { EmptyState, toast } from "@/components/ui/feedback";
import { Toggle } from "@/components/ui/field";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type SeriesShape = Pick<RecurringSeries, "frequency" | "interval" | "dayOfMonth" | "weekday" | "startDate">;

/** "Every month on day 5", "Weekly on Monday", "Every 2 weeks on Friday". */
export function frequencyLabel(series: SeriesShape): string {
  const many = series.interval > 1;
  const every = many ? `Every ${series.interval} ` : "Every ";
  switch (series.frequency) {
    case "weekly":
      return `${every}week${many ? "s" : ""} on ${WEEKDAYS[series.weekday ?? 0]}`;
    case "monthly":
      return `${every}month${many ? "s" : ""}${series.dayOfMonth ? ` on day ${series.dayOfMonth}` : ""}`;
    case "quarterly":
      return `${every}quarter${many ? "s" : ""}${series.dayOfMonth ? `, day ${series.dayOfMonth}` : ""}`;
    case "yearly":
      return `${every}year${many ? "s" : ""} on ${formatDate(series.startDate)}`;
  }
}

interface RecurringSheetProps {
  open: boolean;
  onClose: () => void;
  series: RecurringSeries[];
  /** Opens the entry form, where "Repeats" is chosen. */
  onAdd: () => void;
}

/**
 * Repeating entries: rent, salaries, subscriptions and EMIs that ARTHA adds to
 * the ledger on their day. A series can be paused and resumed; stopping one
 * leaves the entries it already created in the ledger.
 */
export function RecurringSheet({ open, onClose, series, onAdd }: RecurringSheetProps) {
  const [stopping, setStopping] = useState<RecurringSeries | null>(null);
  const [busy, setBusy] = useState(false);
  const ordered = [...series].sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));

  async function toggle(item: RecurringSeries) {
    const result = await saveRecurring({ ...item, active: !item.active });
    if (result.ok) toast(item.active ? `Paused “${item.name}”` : `Resumed “${item.name}”`, { tone: "info" });
    else toast("The change could not be saved", { tone: "error" });
  }

  async function stop() {
    if (!stopping) return;
    setBusy(true);
    try {
      await deleteRecurring(stopping.id);
      toast(`Stopped “${stopping.name}”`, { body: "Entries already added to your ledger stay.", tone: "info" });
      setStopping(null);
    } catch {
      toast("The series could not be stopped", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title="Repeating entries"
        description="Added to your ledger on their day, whenever you open ARTHA. Nothing is sent from your device."
        footer={
          <Button variant="primary" className="w-full" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={onAdd}>
            New repeating entry
          </Button>
        }
      >
        {ordered.length === 0 ? (
          <EmptyState
            icon={<Repeat2 className="h-6 w-6" aria-hidden />}
            title="Nothing repeats yet"
            body="Choose “Repeats” while entering rent, a salary or a subscription and it will be added for you every time."
          />
        ) : (
          <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-line">
            {ordered.map((item) => (
              <li key={item.id} className="flex items-center gap-1 pl-4">
                <Toggle
                  className="flex-1 py-3"
                  checked={item.active}
                  onChange={() => void toggle(item)}
                  label={item.name}
                  description={`${formatMoney(item.amountMinor, item.currency, { hideDecimals: true })} · ${frequencyLabel(item)}${item.lastGeneratedDate ? ` · last added ${formatDate(item.lastGeneratedDate)}` : ` · starts ${formatDate(item.startDate)}`}`}
                />
                <IconButton
                  label={`Stop “${item.name}”`}
                  className="mr-1 text-fg-3 hover:bg-negative/10 hover:text-negative"
                  onClick={() => setStopping(item)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
      <ConfirmDialog
        open={stopping !== null}
        title={`Stop “${stopping?.name ?? ""}”?`}
        message="It will not be added again. Entries it already created stay in your ledger."
        confirmLabel="Stop it"
        tone="danger"
        loading={busy}
        onClose={() => setStopping(null)}
        onConfirm={() => void stop()}
      />
    </>
  );
}
