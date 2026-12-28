"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, CalendarClock, ChartColumn, FlaskConical, Info, Plus, Target, TrendingUp, type LucideIcon } from "lucide-react";
import type { CurrencyCode } from "@/types/finance";
import type { BillOccurrence } from "@/lib/finance/bills";
import type { GoalStatus } from "@/lib/finance/goals";
import type { BudgetStatus } from "@/lib/budgeting/engine";
import {
  availableToSpend,
  categoryDonut,
  greeting,
  netWorthChange,
  netWorthChart,
  observations,
  paceLabel,
  recentEntries,
  spendingChart,
  useLedgerView,
  type LedgerView,
  type ObservationTone
} from "@/lib/app/selectors";
import { useMetaValue, useSettingsValue } from "@/lib/db/queries";
import { removeDemoData, seedDemoData } from "@/lib/demo/seed";
import { useAppStore } from "@/lib/app/store";
import { formatCompact, formatMoney, formatPercent } from "@/lib/finance/money";
import { formatDate, formatDateLong, relativeDateLabel, todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, IconTile, Label } from "@/components/ui/card";
import { EmptyState, Pill, Skeleton, toast } from "@/components/ui/feedback";
import { ConfirmDialog } from "@/components/ui/sheet";
import { CATEGORISED_TYPES, TYPE_META, amountText, categoryIconFor, categoryText } from "@/components/ui/finance";
import { Chart } from "@/components/charts/chart";
import { PeriodPicker } from "@/components/app/period-picker";

const sectionLink = "inline-flex items-center gap-0.5 text-sm font-medium text-fg-2 transition-colors hover:text-lime";

export default function HomePage() {
  const { ready, view } = useLedgerView();
  const { settings } = useSettingsValue();
  const name = useMetaValue<string>("user.name", "");
  const today = todayKey();

  if (!ready || !view) return <HomeSkeleton />;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4">
        <div>
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-fg lg:text-4xl">
            {greeting()}
            {name ? `, ${name}` : ""}
          </h1>
          <p className="mt-1 text-sm text-fg-3">{formatDateLong(today)}</p>
        </div>
        <PeriodPicker />
      </header>

      {settings?.demoData ? <DemoBanner /> : null}

      {view.activeAccounts.length === 0 ? (
        <EmptyState
          icon={<Target className="h-6 w-6" aria-hidden />}
          title="Your ledger is ready for its first account"
          body="Add the account you spend from most, or look around with sample data that you can remove at any time."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link href="/app/accounts">
                <Button variant="primary">Add an account</Button>
              </Link>
              <SeedButton />
            </div>
          }
        />
      ) : view.leaves.length === 0 ? (
        <EmptyState
          icon={<Plus className="h-6 w-6" aria-hidden />}
          title="Nothing recorded yet"
          body="Type an entry the way you would say it: “Kal 450 ka petrol liya” is enough. Or explore with sample data."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => useAppStore.getState().openEntry()}>
                Add your first entry
              </Button>
              <SeedButton />
            </div>
          }
        />
      ) : (
        <Dashboard view={view} today={today} currency={settings?.baseCurrency ?? "INR"} />
      )}
    </div>
  );
}

function SeedButton() {
  const [loading, setLoading] = useState(false);
  return (
    <Button
      variant="secondary"
      loading={loading}
      onClick={async () => {
        setLoading(true);
        try {
          const summary = await seedDemoData();
          toast("Sample data loaded", { body: `${summary.transactions} entries for Meera in Bengaluru. Remove it any time from Home.`, tone: "info" });
        } catch {
          toast("Could not load sample data", { tone: "error" });
        } finally {
          setLoading(false);
        }
      }}
    >
      Explore with sample data
    </Button>
  );
}

function DemoBanner() {
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(false);
  return (
    <>
      <div className="flex items-center gap-3 rounded-2xl border border-warning/25 bg-warning/8 px-4 py-3">
        <FlaskConical className="h-4.5 w-4.5 shrink-0 text-warning" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-fg">You are looking at sample data</p>
          <p className="text-xs text-fg-3">A six-month ledger for Meera in Bengaluru. Entries you add yourself are kept.</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => setConfirm(true)}>
          Remove
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        title="Remove the sample data?"
        message="Every sample entry, bill, budget and goal is deleted. Accounts and goals you added yourself stay, and any of your own entries are kept."
        confirmLabel="Remove sample data"
        tone="danger"
        loading={removing}
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          setRemoving(true);
          try {
            const result = await removeDemoData();
            setConfirm(false);
            toast("Sample data removed", { body: `${result.transactions} entries deleted.`, tone: "info" });
          } catch {
            toast("Could not remove the sample data", { tone: "error" });
          } finally {
            setRemoving(false);
          }
        }}
      />
    </>
  );
}

function Dashboard({ view, today, currency }: { view: LedgerView; today: string; currency: CurrencyCode }) {
  const spendable = availableToSpend(view);
  const change = netWorthChange(view);
  const { totals } = view.report;
  const accountsById = useMemo(() => new Map(view.accounts.map((account) => [account.id, account])), [view.accounts]);
  const recent = useMemo(() => recentEntries(view.leaves, view.txById, 6), [view.leaves, view.txById]);
  const notes = observations(view, today);
  const categories = categoryDonut(view.rows);
  const chart = spendingChart(view.rows, view.period);
  const trend = netWorthChart(view).series.find((series) => series.key === "net")?.values ?? [];
  const spark = useMemo(
    () => {
      const full = netWorthChart(view);
      return { labels: full.labels, series: full.series.filter((series) => series.key === "net") };
    },
    [view]
  );

  const budget = view.budgetSummary;
  const overallBudget = view.budgets.find((item) => !item.budget.categoryId);
  const categoryBudgets = [...view.budgets.filter((item) => !!item.budget.categoryId)].sort((a, b) => b.spentMinor - a.spentMinor).slice(0, 3);
  const dueSoon = view.bills.upcoming.slice(0, 4);
  const fundedLast = (goal: GoalStatus) => (goal.progress >= 1 ? 1 : 0);
  const goals = [...view.goals].sort((a, b) => fundedLast(a) - fundedLast(b) || (a.monthsLeft ?? 999) - (b.monthsLeft ?? 999)).slice(0, 3);

  return (
    <div className="flex flex-col gap-4">
      <Link
        href="/app/net-worth"
        aria-label={`Net worth ${formatMoney(view.netWorth.netWorthMinor, currency, { hideDecimals: true })}. Open net worth`}
        className="group block rounded-3xl border border-lime-line bg-[linear-gradient(160deg,rgb(192_255_53/0.14),rgb(192_255_53/0.02)_55%)] p-5 transition-colors hover:border-lime/60 sm:p-6"
      >
        <div className="flex items-center justify-between">
          <Label tone="lime">Net worth</Label>
          <ArrowUpRight className="h-4 w-4 text-fg-3 transition-colors group-hover:text-lime" aria-hidden />
        </div>
        <div className="display-figure mt-2 text-[44px] leading-none text-fg sm:text-6xl">{formatMoney(view.netWorth.netWorthMinor, currency, { hideDecimals: true })}</div>
        <p className="mt-3 text-sm text-fg-2">
          Assets {formatCompact(view.netWorth.assetsMinor, currency)} <span className="mx-1 text-fg-3">·</span> You owe {formatCompact(view.netWorth.liabilitiesMinor, currency)}
        </p>
        {trend.length > 1 ? (
          <div className="-mx-1 mt-4">
            <Chart data={spark} kind="area" height={72} minimal />
          </div>
        ) : null}
        <p className="mt-2 flex items-baseline gap-2 text-xs text-fg-3">
          {change ? (
            <>
              <span className={cn("tnum text-sm font-semibold", change.minor >= 0 ? "text-positive" : "text-negative")}>
                {formatMoney(change.minor, currency, { hideDecimals: true, sign: true })}
                {change.fraction !== null ? ` ${formatPercent(change.fraction, true)}` : ""}
              </span>
              <span>since last month</span>
            </>
          ) : (
            <span>Twelve months of history will appear here as your ledger grows.</span>
          )}
        </p>
      </Link>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="flex flex-col">
          <Label>Available to spend</Label>
          <div className="display-figure mt-2 text-3xl text-fg">{formatMoney(spendable.minor, currency, { hideDecimals: true })}</div>
          <p className="mt-2 text-xs leading-relaxed text-fg-3">
            {formatCompact(view.netWorth.liquidMinor, currency)} in your accounts, less {formatCompact(spendable.reserved, currency)} for bills due within 30 days.
          </p>
          <Link href="/app/bills" className={cn(sectionLink, "mt-4")}>
            See what is due <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </Card>
        <Card>
          <Label>{view.period.label}</Label>
          <dl className="mt-3 flex flex-col gap-2.5 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-fg-2">Received</dt>
              <dd className="tnum font-medium text-fg">{formatMoney(totals.incomeMinor, currency, { hideDecimals: true })}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-fg-2">Spent</dt>
              <dd className="tnum font-medium text-fg">{formatMoney(totals.expenseMinor, currency, { hideDecimals: true })}</dd>
            </div>
            {totals.grossExpenseMinor - totals.expenseMinor > 0 ? (
              <div className="flex items-center justify-between text-xs text-fg-3">
                <dt>Refunds and money paid back</dt>
                <dd className="tnum">{formatMoney(totals.grossExpenseMinor - totals.expenseMinor, currency, { hideDecimals: true })}</dd>
              </div>
            ) : null}
            <div className="flex items-end justify-between border-t border-line pt-3">
              <dt>
                <span className="block text-fg">Saved</span>
                <span className="block text-xs text-fg-3">{totals.savingsRate !== null ? `${formatPercent(totals.savingsRate, true)} of what came in` : "No income recorded"}</span>
              </dt>
              <dd className={cn("display-figure text-3xl", totals.savingsMinor >= 0 ? "text-lime" : "text-negative")}>{formatMoney(totals.savingsMinor, currency, { hideDecimals: true })}</dd>
            </div>
          </dl>
        </Card>
      </div>

      <Card>
        <CardHeader title="Where the money went" hint={totals.grossExpenseMinor > 0 ? `${formatMoney(totals.grossExpenseMinor, currency, { hideDecimals: true })} in ${view.period.label}` : view.period.label} action={<Link href="/app/insights" className={sectionLink}>Insights <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></Link>} />
        {totals.grossExpenseMinor > 0 ? (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,300px)]">
            <Chart data={chart} kind="stacked" height={230} currency={currency} />
            <ul className="flex flex-col justify-center gap-3">
              {categories.slice(0, 5).map((slice) => (
                <li key={slice.key}>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="flex min-w-0 items-center gap-2 text-fg">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: slice.colour }} aria-hidden />
                      <span className="truncate">{slice.label}</span>
                    </span>
                    <span className="tnum font-medium text-fg">{formatCompact(slice.value, currency)}</span>
                  </div>
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-3">
                    <div className="h-full rounded-full" style={{ width: `${Math.max(2, Math.round(slice.value / Math.max(1, totals.grossExpenseMinor) * 100))}%`, background: slice.colour }} />
                  </div>
                </li>
              ))}
              {categories.length > 5 ? <li className="text-xs text-fg-3">and {categories.length - 5} more in Insights</li> : null}
            </ul>
          </div>
        ) : (
          <p className="py-10 text-center text-sm text-fg-3">No spending in this period.</p>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Budgets" hint={budget.source !== "none" ? `${formatMoney(budget.spentMinor, currency, { hideDecimals: true })} of ${formatMoney(budget.limitMinor, currency, { hideDecimals: true })} used` : undefined} action={<Link href="/app/budgets" className={sectionLink}>Budgets <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></Link>} />
          {budget.source === "none" ? (
            <EmptyState
              className="py-6"
              icon={<ChartColumn className="h-5 w-5" aria-hidden />}
              title="No budget for this period"
              body="Set one limit for everything, or a limit per category."
              action={
                <Link href="/app/budgets">
                  <Button size="sm" variant="secondary">
                    Set a budget
                  </Button>
                </Link>
              }
            />
          ) : (
            <div className="flex flex-col gap-4">
              <div>
                <div className="flex items-end justify-between">
                  <span className={cn("display-figure text-3xl", budget.usedFraction > 1 ? "text-negative" : budget.usedFraction > 0.85 ? "text-warning" : "text-fg")}>{Math.round(budget.usedFraction * 100)}%</span>
                  <span className="text-sm text-fg-2">{budget.remainingMinor >= 0 ? `${formatMoney(budget.remainingMinor, currency, { hideDecimals: true })} left` : `${formatMoney(-budget.remainingMinor, currency, { hideDecimals: true })} over`}</span>
                </div>
                <Meter value={budget.usedFraction} className="mt-3" />
                <p className="mt-2 text-xs text-fg-3">
                  {overallBudget ? `${cap(paceLabel(overallBudget))} · ${overallBudget.daysLeft} ${overallBudget.daysLeft === 1 ? "day" : "days"} left` : `Across ${budget.budgetsIncluded} category budgets`}
                </p>
              </div>
              {categoryBudgets.length ? (
                <ul className="flex flex-col gap-3 border-t border-line pt-4">
                  {categoryBudgets.map((item) => (
                    <li key={item.budget.id}>
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="truncate text-fg">{item.budget.name}</span>
                        <span className="tnum text-xs text-fg-3">
                          <span className={cn("font-medium", item.status === "exceeded" ? "text-negative" : "text-fg")}>{formatCompact(item.spentMinor, currency)}</span> of {formatCompact(item.limitMinor, currency)}
                        </span>
                      </div>
                      <Meter value={item.usedFraction} className="mt-1.5" />
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Upcoming bills"
            hint={view.bills.upcoming.length ? `${view.bills.upcoming.length} due in the next 30 days · ${formatMoney(view.bills.nextPaymentsMinor, currency, { hideDecimals: true })}` : "Nothing due in the next 30 days"}
            action={<Link href="/app/bills" className={sectionLink}>Bills <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></Link>}
          />
          {view.bills.overdue.length || dueSoon.length ? (
            <ul className="flex flex-col">
              {view.bills.overdue.slice(0, 2).map((occurrence) => (
                <BillRow key={`${occurrence.bill.id}-${occurrence.dueDate}`} occurrence={occurrence} today={today} />
              ))}
              {dueSoon.map((occurrence) => (
                <BillRow key={`${occurrence.bill.id}-${occurrence.dueDate}`} occurrence={occurrence} today={today} />
              ))}
            </ul>
          ) : view.activeAccounts.length ? (
            <EmptyState
              className="py-6"
              icon={<CalendarClock className="h-5 w-5" aria-hidden />}
              title="No bills yet"
              body="Add rent, EMIs and subscriptions and ARTHA keeps their due dates in view."
              action={
                <Link href="/app/bills">
                  <Button size="sm" variant="secondary">
                    Add a bill
                  </Button>
                </Link>
              }
            />
          ) : null}
        </Card>

        <Card>
          <CardHeader title="Goals" action={<Link href="/app/goals" className={sectionLink}>Goals <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></Link>} />
          {goals.length ? (
            <ul className="flex flex-col gap-4">
              {goals.map((goal) => (
                <GoalRow key={goal.goal.id} goal={goal} />
              ))}
            </ul>
          ) : (
            <EmptyState
              className="py-6"
              icon={<Target className="h-5 w-5" aria-hidden />}
              title="No goals yet"
              body="Save for something specific and see how long it will take."
              action={
                <Link href="/app/goals">
                  <Button size="sm" variant="secondary">
                    Create a goal
                  </Button>
                </Link>
              }
            />
          )}
        </Card>

        <Card>
          <CardHeader title="Worth noticing" hint="Noticed from your entries, with fixed rules" />
          {notes.length ? (
            <ul className="flex flex-col gap-2">
              {notes.map((note) => (
                <li key={note.id}>
                  <Link href={note.href} className="group flex items-start gap-3 rounded-xl border border-line bg-bg-2 p-3 transition-colors hover:border-line-strong">
                    <NoteIcon tone={note.tone} />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-fg">{note.title}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-fg-3">{note.body}</p>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-center text-sm text-fg-3">Nothing stands out in this period.</p>
          )}
        </Card>
      </div>

      <Card>
        <CardHeader title="Recent entries" action={<Link href="/app/transactions" className={sectionLink}>All entries <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></Link>} />
        <ul className="flex flex-col">
          {recent.map(({ tx, amountMinor, split }) => {
            const account = accountsById.get(tx.accountId);
            const counter = tx.counterAccountId ? accountsById.get(tx.counterAccountId) : null;
            const amount = amountText(amountMinor, tx.currency, tx.type, tx.direction, { hideDecimals: true });
            const summary = CATEGORISED_TYPES.has(tx.type) ? categoryText(tx.categoryId, tx.subcategoryId) : TYPE_META[tx.type].label;
            return (
              <li key={tx.id} className="border-b border-line last:border-b-0">
                <Link href="/app/transactions" className="flex items-center gap-3 rounded-xl px-1 py-3 transition-colors hover:bg-surface-2">
                  <IconTile>{categoryIconFor(tx.categoryId)}</IconTile>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-fg">
                      {tx.description || tx.merchant || summary}
                      {split ? <span className="ml-1.5 text-xs font-normal text-fg-3">split</span> : null}
                      {tx.source === "demo" ? <span className="ml-1.5 rounded-full border border-line px-1.5 py-px text-[10px] font-medium text-fg-3">Sample</span> : null}
                    </p>
                    <p className="truncate text-xs text-fg-3">
                      {counter ? `${account?.name ?? "Account"} → ${counter.name}` : summary}
                      <span className="mx-1.5">·</span>
                      {relativeDateLabel(tx.date, today)}
                    </p>
                  </div>
                  <span className={cn("tnum text-sm font-semibold", amount.startsWith("+") ? "text-positive" : amount.startsWith("−") ? "text-fg" : "text-fg-2")}>{amount}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}

function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function Meter({ value, className }: { value: number; className?: string }) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const tone = value > 1 ? "bg-negative" : value > 0.85 ? "bg-warning" : "bg-lime";
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-surface-3", className)} role="progressbar" aria-valuenow={Math.round(clamped * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full transition-[width] duration-500 ease-out", tone)} style={{ width: `${clamped * 100}%` }} />
    </div>
  );
}

function BillRow({ occurrence, today }: { occurrence: BillOccurrence; today: string }) {
  const overdue = occurrence.status === "overdue";
  return (
    <li className="flex items-center gap-3 border-b border-line py-3 first:pt-0 last:border-b-0 last:pb-0">
      <IconTile>{categoryIconFor(occurrence.bill.categoryId)}</IconTile>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-fg">{occurrence.bill.name}</p>
        <p className={cn("text-xs", overdue ? "text-negative" : "text-fg-3")}>{overdue ? `Was due ${formatDate(occurrence.dueDate)}` : relativeDateLabel(occurrence.dueDate, today)}</p>
      </div>
      <span className="tnum text-sm font-medium text-fg">{formatMoney(occurrence.bill.amountMinor, occurrence.bill.currency, { hideDecimals: true })}</span>
      {overdue ? <Pill tone="negative">Overdue</Pill> : null}
    </li>
  );
}

function GoalRow({ goal }: { goal: GoalStatus }) {
  const done = goal.progress >= 1;
  return (
    <li>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="truncate text-fg">{goal.goal.name}</span>
        <span className="tnum text-xs text-fg-3">
          <span className="font-medium text-fg">{formatCompact(goal.savedMinor, goal.goal.currency)}</span> of {formatCompact(goal.goal.targetMinor, goal.goal.currency)}
        </span>
      </div>
      <Meter value={goal.progress} className="mt-1.5" />
      <p className="mt-1.5 text-xs text-fg-3">{goalNote(goal)}</p>
    </li>
  );
}

function goalNote(goal: GoalStatus): string {
  if (goal.progress >= 1) return "Funded";
  if (goal.isOverdue) return `Past its target date — ${formatCompact(goal.remainingMinor, goal.goal.currency)} still to save`;
  if (goal.requiredMonthlyMinor !== null) {
    return `${formatCompact(goal.requiredMonthlyMinor, goal.goal.currency)} a month to reach it by ${formatDate(goal.goal.targetDate!, { month: "short", year: "numeric" })}`;
  }
  if (goal.estimatedMonth) {
    return goal.onTrack === false ? `At this pace it is reached in ${formatDate(`${goal.estimatedMonth}-01`, { month: "short", year: "numeric" })}` : `On pace for ${formatDate(`${goal.estimatedMonth}-01`, { month: "short", year: "numeric" })}`;
  }
  return goal.goal.targetDate ? `Target ${formatDate(goal.goal.targetDate, { month: "short", year: "numeric" })}` : "Add contributions to see when it will be reached";
}

function NoteIcon({ tone }: { tone: ObservationTone }) {
  const Icon: LucideIcon = tone === "positive" ? TrendingUp : tone === "warning" ? AlertTriangle : Info;
  return (
    <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full border", tone === "positive" ? "border-positive/25 bg-positive/10 text-positive" : tone === "warning" ? "border-warning/25 bg-warning/10 text-warning" : "border-line bg-surface-2 text-fg-2")}>
      <Icon className="h-4 w-4" aria-hidden />
    </span>
  );
}

function HomeSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading your money" className="flex flex-col gap-6">
      <div>
        <Skeleton className="h-8 w-56" />
        <Skeleton className="mt-3 h-4 w-40" />
        <div className="mt-4 flex gap-2 overflow-hidden">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-9 w-24 rounded-full" />
          ))}
        </div>
      </div>
      <Skeleton className="h-56 rounded-3xl" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Skeleton className="h-44 rounded-2xl" />
        <Skeleton className="h-44 rounded-2xl" />
      </div>
      <Skeleton className="h-80 rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    </div>
  );
}
