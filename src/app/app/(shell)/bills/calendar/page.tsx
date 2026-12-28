"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, CircleDashed } from "lucide-react";
import { useLedger, useSettingsValue } from "@/lib/db/queries";
import { calendarEvents } from "@/lib/finance/bills";
import { formatMoney } from "@/lib/finance/money";
import { addMonths, daysInMonth, fromDateKey, monthKeyOf, monthLabelLong, monthRange, todayKey, weekdayIndex } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button, IconButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { IconTile } from "@/components/ui/card";
import { Pill } from "@/components/ui/feedback";
import { categoryIconFor } from "@/components/ui/finance";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function CalendarPage() {
  const { data, ready } = useLedger();
  const { settings } = useSettingsValue();
  const [monthKey, setMonthKey] = useState(monthKeyOf(todayKey()));
  const [selected, setSelected] = useState<string | null>(todayKey());
  const today = todayKey();
  const currency = settings?.baseCurrency ?? "INR";

  const events = useMemo(() => (ready ? calendarEvents(data.bills, data.payments, monthKey, today) : []), [ready, data.bills, data.payments, monthKey, today]);
  const byDate = useMemo(() => {
    const map = new Map<string, typeof events>();
    for (const event of events) {
      const list = map.get(event.dueDate);
      if (list) list.push(event);
      else map.set(event.dueDate, [event]);
    }
    return map;
  }, [events]);

  if (!ready) {
    return (
      <div className="flex items-center justify-center py-20" aria-busy="true">
        <CircleDashed className="h-6 w-6 animate-spin text-fg-3" aria-hidden />
      </div>
    );
  }

  const range = monthRange(monthKey);
  const days = daysInMonth(monthKey);
  const firstWeekday = weekdayIndex(range.start);
  const paydayDay = settings?.paydayDay ?? null;
  const selectedEvents = selected ? (byDate.get(selected) ?? []) : [];

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Financial calendar</h1>
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">Financial calendar</h2>
          <p className="mt-1 text-sm text-fg-3">Bills, EMIs and paydays for the month, in one place.</p>
        </div>
        <div className="flex items-center gap-1">
          <IconButton label="Previous month" onClick={() => { setMonthKey(addMonths(monthKey, -1)); setSelected(null); }}>
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </IconButton>
          <Button size="sm" variant="outline" onClick={() => { setMonthKey(monthKeyOf(today)); setSelected(today); }}>
            Today
          </Button>
          <IconButton label="Next month" onClick={() => { setMonthKey(addMonths(monthKey, 1)); setSelected(null); }}>
            <ChevronRight className="h-5 w-5" aria-hidden />
          </IconButton>
        </div>
      </div>

      <Card className="p-3 sm:p-4">
        <div className="grid grid-cols-7 gap-px text-center">
          {WEEKDAYS.map((day) => (
            <div key={day} className="mono-label pb-2">
              {day}
            </div>
          ))}
          {Array.from({ length: firstWeekday }, (_, index) => (
            <div key={`pad-${index}`} />
          ))}
          {Array.from({ length: days }, (_, index) => {
            const date = `${monthKey}-${String(index + 1).padStart(2, "0")}`;
            const dayEvents = byDate.get(date) ?? [];
            const isToday = date === today;
            const isSelected = date === selected;
            const isPayday = paydayDay === index + 1;
            const overdue = dayEvents.some((event) => event.status === "overdue");
            return (
              <button
                key={date}
                type="button"
                onClick={() => setSelected(date)}
                aria-pressed={isSelected}
                aria-label={`${fromDateKey(date).toLocaleDateString("en-IN", { day: "numeric", month: "long" })}${dayEvents.length ? `, ${dayEvents.length} due` : ""}`}
                className={cn(
                  "flex h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl text-sm transition-colors sm:h-16",
                  isSelected ? "bg-surface-3 text-fg" : "text-fg-2 hover:bg-surface-2",
                  isToday && !isSelected && "bg-lime/10 text-lime"
                )}
              >
                <span className={cn("tnum", isToday && "font-semibold")}>{index + 1}</span>
                <span className="flex h-2 items-center gap-0.5">
                  {dayEvents.slice(0, 3).map((event) => (
                    <span key={`${event.bill.id}-${event.dueDate}`} className={cn("h-1.5 w-1.5 rounded-full", event.status === "overdue" ? "bg-warning" : event.status === "paid" ? "bg-fg-3" : "bg-lime")} />
                  ))}
                </span>
                {isPayday && !dayEvents.length ? <span className="h-1.5 w-1.5 rounded-full bg-positive" /> : null}
              </button>
            );
          })}
        </div>
      </Card>

      <section>
        <h2 className="mb-2 text-sm font-medium text-fg-3">{selected ? fromDateKey(selected).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" }) : "Pick a day"}</h2>
        {selectedEvents.length || (selected && paydayDay === Number(selected.slice(8))) ? (
          <ul className="flex flex-col gap-2">
            {selected && paydayDay === Number(selected.slice(8)) && settings?.monthlyIncomeMinor ? (
              <li>
                <Card className="border-positive/30">
                  <div className="flex items-center gap-3">
                    <IconTile tone="lime">
                      <span className="tnum text-sm font-semibold">₹</span>
                    </IconTile>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-fg">Payday</p>
                      <p className="truncate text-xs text-fg-3">Income usually arrives on day {paydayDay}</p>
                    </div>
                    <span className="tnum shrink-0 text-sm font-semibold text-positive">{formatMoney(settings.monthlyIncomeMinor, currency, { hideDecimals: true })}</span>
                  </div>
                </Card>
              </li>
            ) : null}
            {selectedEvents.map((event) => (
              <li key={`${event.bill.id}-${event.dueDate}`}>
                <Card className={event.status === "overdue" ? "border-warning/40" : undefined}>
                  <div className="flex items-center gap-3">
                    <IconTile>{categoryIconFor(event.bill.categoryId)}</IconTile>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-fg">{event.bill.name}</p>
                      <p className="truncate text-xs text-fg-3">{event.bill.kind === "emi" ? "EMI" : event.bill.kind === "income" ? "Recurring income" : "Bill"}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="tnum text-sm font-semibold text-fg">{formatMoney(event.bill.amountMinor, event.bill.currency, { hideDecimals: true })}</p>
                      {event.status === "paid" ? <Pill> Paid</Pill> : event.status === "overdue" ? <Pill tone="warning">Overdue</Pill> : <Pill tone="lime">Due</Pill>}
                    </div>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-2xl border border-dashed border-line-strong px-4 py-8 text-center text-sm text-fg-3">Nothing due on this day.</p>
        )}
      </section>

      <p className="text-center text-xs text-fg-3">
        Mark bills paid from{" "}
        <Link href="/app/bills" className="text-lime hover:underline">
          Bills
        </Link>
        .
      </p>
    </div>
  );
}
