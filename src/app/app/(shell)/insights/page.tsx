"use client";

import { useMemo } from "react";
import { Lightbulb, Repeat2, Store } from "lucide-react";
import { useLedgerView, categoryDonut, incomeExpenseChart, observations, spendingChart, type ChartData } from "@/lib/app/selectors";
import { lifestyleInflation } from "@/lib/reporting/engine";
import { formatCompact, formatMoney, formatPercent } from "@/lib/finance/money";
import { todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Card, CardHeader, IconTile } from "@/components/ui/card";
import { Pill, Skeleton } from "@/components/ui/feedback";
import { Chart } from "@/components/charts/chart";
import { PeriodPicker } from "@/components/app/period-picker";
import { categoryIconFor } from "@/components/ui/finance";
import { subcategoryName } from "@/components/ui/finance";

export default function InsightsPage() {
  const { ready, view } = useLedgerView();
  const today = todayKey();

  const slices = useMemo(() => (view ? categoryDonut(view.rows) : []), [view]);
  const spend = useMemo(() => (view ? spendingChart(view.rows, view.period) : { labels: [], series: [] }), [view]);
  const flow = useMemo(() => (view ? incomeExpenseChart(view) : { labels: [], series: [] }), [view]);
  const inflation = useMemo(() => (view ? lifestyleInflation(view.leaves, today) : null), [view, today]);
  const notes = useMemo(() => (view ? observations(view, today) : []), [view, today]);

  if (!ready || !view) return <InsightsSkeleton />;

  const totals = view.report.totals;
  const previous = view.report.previousTotals;
  const merchants = view.report.merchants.slice(0, 8);
  const currency = "INR";

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Insights</h1>
      <div>
        <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">Insights</h2>
        <p className="mt-1 text-sm text-fg-3">Where the money really went, worked out from your entries with fixed rules.</p>
      </div>
      <PeriodPicker />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <p className="mono-label">Received</p>
          <p className="display-figure mt-1 text-2xl text-fg">{formatMoney(totals.incomeMinor, currency, { hideDecimals: true })}</p>
          {previous.incomeMinor > 0 ? <p className="mt-1 text-xs text-fg-3">was {formatCompact(previous.incomeMinor, currency)}</p> : null}
        </Card>
        <Card>
          <p className="mono-label">Spent</p>
          <p className="display-figure mt-1 text-2xl text-fg">{formatMoney(totals.expenseMinor, currency, { hideDecimals: true })}</p>
          {previous.expenseMinor > 0 ? (
            <p className={cn("mt-1 text-xs", totals.expenseMinor > previous.expenseMinor ? "text-negative" : "text-positive")}>
              {totals.expenseMinor > previous.expenseMinor ? "up" : "down"} from {formatCompact(previous.expenseMinor, currency)}
            </p>
          ) : null}
        </Card>
        <Card className={totals.savingsMinor >= 0 ? "border-lime-line" : "border-negative/40"}>
          <p className="mono-label">Saved</p>
          <p className={cn("display-figure mt-1 text-2xl", totals.savingsMinor >= 0 ? "text-lime" : "text-negative")}>{formatMoney(totals.savingsMinor, currency, { hideDecimals: true })}</p>
          <p className="mt-1 text-xs text-fg-3">{totals.savingsRate !== null ? formatPercent(totals.savingsRate, true) : ""} of what came in</p>
        </Card>
      </div>

      <Card>
        <CardHeader title="Where the money went" hint={`${view.period.label} · ${formatMoney(totals.grossExpenseMinor, currency, { hideDecimals: true })} before refunds`} />
        {totals.grossExpenseMinor > 0 ? (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,280px)]">
            <Chart data={spend} kind="stacked" height={230} currency={currency} />
            <ul className="flex flex-col justify-center gap-3">
              {slices.slice(0, 6).map((slice) => (
                <li key={slice.key}>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2 text-fg">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: slice.colour }} aria-hidden />
                      <span className="truncate">{slice.label}</span>
                    </span>
                    <span className="tnum font-medium text-fg">{formatCompact(slice.value, currency)}</span>
                  </div>
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-3">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.round((slice.value / Math.max(1, totals.grossExpenseMinor)) * 100))}%`, background: slice.colour }} />
                  </div>
                </li>
              ))}
              {slices.length > 6 ? <li className="text-xs text-fg-3">and {slices.length - 6} more below</li> : null}
            </ul>
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-fg-3">No spending in this period.</p>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Money in and out" hint="The last six months" />
          <Chart data={flow} kind="grouped" height={200} currency={currency} />
        </Card>

        <Card>
          <CardHeader title="Every category" hint={view.period.label} />
          {slices.length ? (
            <ul className="overflow-hidden rounded-2xl border border-line">
              {slices.slice(0, 8).map((slice) => {
                const bucket = view.report.categories.find((entry) => entry.categoryId === slice.key);
                return (
                  <li key={slice.key} className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
                    <span className="flex min-w-0 items-center gap-2 text-sm text-fg">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: slice.colour }} aria-hidden />
                      <span className="truncate">{slice.label}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="tnum block text-sm font-medium text-fg">{formatMoney(slice.value, currency, { hideDecimals: true })}</span>
                      {bucket?.change !== null && bucket?.change !== undefined ? (
                        <span className={cn("tnum text-xs", bucket.change > 0 ? "text-negative" : "text-positive")}>
                          {bucket.change > 0 ? "▲" : "▼"} {Math.round(Math.abs(bucket.change) * 100)}%
                        </span>
                      ) : (
                        <span className="text-xs text-fg-3">—</span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="py-8 text-center text-sm text-fg-3">Nothing to compare yet.</p>
          )}
        </Card>

        <Card>
          <CardHeader title="Where you shop" hint="Your top merchants this period" />
          {merchants.length ? (
            <ul className="overflow-hidden rounded-2xl border border-line">
              {merchants.map((bucket) => (
                <li key={bucket.merchant} className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-fg">{bucket.merchant}</span>
                    <span className="block text-xs text-fg-3">
                      {bucket.count} {bucket.count === 1 ? "entry" : "entries"} · {bucket.categoryLabel ?? "Uncategorised"}
                    </span>
                  </span>
                  <span className="tnum shrink-0 text-sm font-medium text-fg">{formatMoney(bucket.amountMinor, currency, { hideDecimals: true })}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-8 text-center text-sm text-fg-3">No merchants recorded in this period.</p>
          )}
        </Card>

        <Card>
          <CardHeader title="Regular payments" hint="Found by looking for repeats in your entries" />
          {view.recurring.length ? (
            <ul className="overflow-hidden rounded-2xl border border-line">
              {view.recurring.slice(0, 7).map((entry) => (
                <li key={entry.key} className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
                  <IconTile className="h-9 w-9 rounded-xl">{categoryIconFor(entry.categoryId)}</IconTile>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-fg">{entry.name}</span>
                    <span className="block text-xs text-fg-3">
                      {entry.cadence} · {entry.occurrences} times
                    </span>
                  </span>
                  <span className="tnum shrink-0 text-sm font-medium text-fg">{formatMoney(entry.monthlyMinor, currency, { hideDecimals: true })}<span className="text-xs font-normal text-fg-3">/mo</span></span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-8 text-center text-sm text-fg-3">No regular payments found yet.</p>
          )}
        </Card>
      </div>

      {inflation && inflation.change !== null ? (
        <Card className={inflation.change > 0 ? "border-warning/40" : undefined}>
          <CardHeader title="Lifestyle inflation" hint={`Your last three months against the three before them`} />
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
            <p className="text-sm text-fg-2">
              Spending on the good stuff: <span className="tnum font-semibold text-fg">{formatMoney(inflation.recentMonthlyMinor, currency)}</span> a month
            </p>
            <p className={cn("tnum text-sm font-semibold", inflation.change > 0 ? "text-warning" : "text-positive")}>
              {inflation.change > 0 ? "▲" : "▼"} {formatPercent(Math.abs(inflation.change), true)} vs earlier months
            </p>
          </div>
          {inflation.drivers.length ? (
            <ul className="mt-3 flex flex-wrap gap-2">
              {inflation.drivers.slice(0, 3).map((driver) => (
                <li key={driver.subcategoryId ?? driver.label} className="text-xs text-fg-3">
                  {driver.label} +{formatCompact(driver.changeMinor, currency)} a month
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}

      {notes.length ? (
        <section>
          <h2 className="mb-2 flex items-center gap-2 text-sm font-medium text-fg-3">
            <Lightbulb className="h-4 w-4 text-lime" aria-hidden /> Worth noticing
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {notes.map((note) => (
              <li key={note.id}>
                <Card className="h-full">
                  <p className="text-sm font-medium text-fg">{note.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-fg-3">{note.body}</p>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function InsightsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-9 w-32" />
      <Skeleton className="h-9 w-full max-w-xl" />
      <div className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
      </div>
      <Skeleton className="h-72 rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-56 rounded-2xl" />
        <Skeleton className="h-56 rounded-2xl" />
      </div>
    </div>
  );
}
