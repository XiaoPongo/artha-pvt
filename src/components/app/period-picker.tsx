"use client";

import { useState } from "react";
import { CalendarRange } from "lucide-react";
import type { PeriodKind } from "@/lib/reporting/engine";
import { useAppStore } from "@/lib/app/store";
import { formatDate, isValidDateKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";

const OPTIONS: Array<{ kind: PeriodKind; label: string }> = [
  { kind: "month", label: "This month" },
  { kind: "previous_month", label: "Last month" },
  { kind: "last_3_months", label: "3 months" },
  { kind: "last_6_months", label: "6 months" },
  { kind: "fy", label: "This FY" },
  { kind: "calendar_year", label: "This year" },
  { kind: "all", label: "All time" }
];

const chip = "h-9 shrink-0 cursor-pointer rounded-full border px-3.5 text-sm font-medium whitespace-nowrap transition-colors";

/** Chooses the period every figure on the screen refers to. Custom opens a date range. */
export function PeriodPicker() {
  const period = useAppStore((state) => state.period);
  const setPeriod = useAppStore((state) => state.setPeriod);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);

  const rangeLabel = isValidDateKey(period.from) && isValidDateKey(period.to) ? `${formatDate(period.from)} – ${formatDate(period.to, { day: "numeric", month: "short", year: "numeric" })}` : "Custom";
  const valid = isValidDateKey(from) && isValidDateKey(to) && from <= to;

  return (
    <>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:px-0" role="group" aria-label="Period">
        {OPTIONS.map((option) => (
          <button
            key={option.kind}
            type="button"
            aria-pressed={period.kind === option.kind}
            onClick={() => setPeriod({ kind: option.kind, from: "", to: "" })}
            className={cn(chip, period.kind === option.kind ? "border-lime-line bg-lime/10 text-lime" : "border-line bg-surface text-fg-2 hover:border-line-strong hover:text-fg")}
          >
            {option.label}
          </button>
        ))}
        <button
          type="button"
          aria-pressed={period.kind === "custom"}
          onClick={() => {
            setFrom(period.kind === "custom" ? period.from : "");
            setTo(period.kind === "custom" ? period.to : "");
            setRangeOpen(true);
          }}
          className={cn(chip, "inline-flex items-center gap-1.5", period.kind === "custom" ? "border-lime-line bg-lime/10 text-lime" : "border-line bg-surface text-fg-2 hover:border-line-strong hover:text-fg")}
        >
          <CalendarRange className="h-3.5 w-3.5" aria-hidden />
          {period.kind === "custom" ? rangeLabel : "Custom"}
        </button>
      </div>

      <Sheet
        open={rangeOpen}
        onClose={() => setRangeOpen(false)}
        title="Custom period"
        description="Figures on this screen will cover these dates, both included."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRangeOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!valid}
              onClick={() => {
                setPeriod({ kind: "custom", from, to });
                setRangeOpen(false);
              }}
            >
              Apply
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <DateField label="From" value={from} onChange={setFrom} />
          <DateField label="To" value={to} onChange={setTo} max={undefined} />
        </div>
        {from && to && !valid ? <p className="mt-3 text-sm text-negative">The start date must be on or before the end date.</p> : null}
      </Sheet>
    </>
  );
}

function DateField({ label, value, onChange, max }: { label: string; value: string; onChange: (value: string) => void; max?: string }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="text-xs font-medium text-fg-2">{label}</span>
      <input
        type="date"
        value={value}
        max={max}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 rounded-xl border border-line bg-bg-2 px-3 text-fg focus:border-lime-line focus:outline-none focus:ring-2 focus:ring-lime/15"
      />
    </label>
  );
}
