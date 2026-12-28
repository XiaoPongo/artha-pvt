"use client";

import { useMemo, useState } from "react";
import { Pause, Pencil, Play, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import type { Budget, CurrencyCode } from "@/types/finance";
import type { BudgetStatus } from "@/lib/budgeting/engine";
import { categoryById } from "@/config/categories";
import { useLedger } from "@/lib/db/queries";
import { useLedgerView, paceLabel, type ChartData } from "@/lib/app/selectors";
import { deleteBudget, saveBudget } from "@/lib/finance/repos";
import { formatCompact, formatMoney } from "@/lib/finance/money";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Meter } from "@/components/ui/meter";
import { EmptyState, Skeleton, toast } from "@/components/ui/feedback";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { Chart } from "@/components/charts/chart";
import { BudgetForm } from "@/components/budgets/budget-form";

const STRATEGY_LABEL: Record<Budget["strategy"], string> = { simple: "Simple limit", zero_based: "Zero-based shares", savings_first: "Savings first" };

function scopeLabel(budget: Budget): string {
  if (!budget.categoryId) return "Everything you spend";
  const category = categoryById(budget.categoryId);
  if (!budget.subcategoryId) return category?.label ?? budget.categoryId;
  const sub = category?.subcategories.find((item) => item.id === budget.subcategoryId);
  return sub ? `${category?.label} › ${sub.label}` : (category?.label ?? budget.categoryId);
}

export default function BudgetsPage() {
  const { ready, view } = useLedgerView();
  const { data } = useLedger();
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Budget | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<Budget | null>(null);
  const [busy, setBusy] = useState(false);
  const currency: CurrencyCode = "INR";

  const running = useMemo(() => view?.budgets.filter((status) => status.status === "ok" || status.status === "warning" || status.status === "exceeded") ?? [], [view]);
  const scheduled = useMemo(() => view?.budgets.filter((status) => status.status === "scheduled") ?? [], [view]);
  const closed = useMemo(() => view?.budgets.filter((status) => status.status === "closed") ?? [], [view]);
  const paused = useMemo(() => data.budgets.filter((budget) => !budget.active), [data.budgets]);

  if (!ready || !view) return <BudgetsSkeleton />;

  // Paused budgets are not in view.budgets, so their status is computed here when opened.
  const openPaused = paused.find((budget) => budget.id === openId);
  const openActive = view.budgets.find((status) => status.budget.id === openId);
  const summary = view.budgetSummary;
  const overall = view.budgets.find((status) => !status.budget.categoryId);

  async function toggleActive(budget: Budget) {
    const result = await saveBudget({ ...budget, active: !budget.active });
    if (result.ok) toast(budget.active ? `“${budget.name}” paused` : `“${budget.name}” resumed`, { tone: "info" });
    else toast("The change could not be saved", { tone: "error" });
  }

  async function remove(budget: Budget) {
    setBusy(true);
    try {
      await deleteBudget(budget.id);
      toast(`“${budget.name}” deleted`, { tone: "info" });
      setConfirmDelete(null);
      setOpenId(null);
    } catch {
      toast("The budget could not be deleted", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Budgets</h1>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">Budgets</h2>
          <p className="mt-1 text-sm text-fg-3">Limits that keep spending on purpose, with pace and projection worked out from your entries.</p>
        </div>
        <Button variant="primary" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>
          Add
        </Button>
      </div>

      {summary.source !== "none" ? (
        <Card className={cn(overall?.status === "exceeded" ? "border-negative/30" : overall?.status === "warning" ? "border-warning/30" : "border-lime-line")}>
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="mono-label">{summary.source === "overall" ? "Total budget" : `Across ${summary.budgetsIncluded} budgets`}</p>
              <p className="display-figure mt-1 text-4xl text-fg">
                {formatMoney(summary.spentMinor, currency, { hideDecimals: true })}
                <span className="text-lg font-normal text-fg-3"> of {formatMoney(summary.limitMinor, currency, { hideDecimals: true })}</span>
              </p>
            </div>
            <div className="text-right">
              <p className={cn("display-figure text-3xl", summary.usedFraction > 1 ? "text-negative" : summary.usedFraction > 0.85 ? "text-warning" : "text-fg")}>{Math.round(summary.usedFraction * 100)}%</p>
              <p className="text-xs text-fg-3">{summary.remainingMinor >= 0 ? `${formatCompact(summary.remainingMinor, currency)} left` : `${formatCompact(-summary.remainingMinor, currency)} over`}</p>
            </div>
          </div>
          <Meter value={summary.usedFraction} className="mt-3" />
          {overall ? (
            <p className="mt-2 text-xs text-fg-3">
              {overall.daysLeft > 0 ? `${overall.daysLeft} ${overall.daysLeft === 1 ? "day" : "days"} left · ` : ""}
              {paceLabel(overall)}
              {overall.projectionOverMinor > 0 ? ` · on pace to pass the limit by ${formatCompact(overall.projectionOverMinor, currency)}` : ""}
            </p>
          ) : null}
        </Card>
      ) : null}

      {data.budgets.length === 0 ? (
        <EmptyState
          icon={<SlidersHorizontal className="h-6 w-6" aria-hidden />}
          title="Give every rupee a job"
          body="Set one limit for everything you spend, or a limit per category: Food, Transport, Shopping — whatever you want to keep an eye on."
          action={
            <Button variant="primary" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>
              Set a budget
            </Button>
          }
        />
      ) : (
        <>
          {group("Running now", running, currency, setOpenId)}
          {group("Scheduled", scheduled, currency, setOpenId)}
          {group("Ended", closed, currency, setOpenId)}
          {paused.length ? (
            <section>
              <h2 className="mb-2 text-sm font-medium text-fg-3">Paused</h2>
              <ul className="overflow-hidden rounded-2xl border border-line bg-surface">
                {paused.map((budget) => (
                  <li key={budget.id} className="flex items-center gap-2 border-b border-line pr-2 last:border-b-0">
                    <button type="button" onClick={() => setOpenId(budget.id)} className="min-w-0 flex-1 cursor-pointer px-4 py-3 text-left">
                      <p className="truncate text-sm font-medium text-fg">{budget.name}</p>
                      <p className="truncate text-xs text-fg-3">
                        {scopeLabel(budget)} · {formatMoney(budget.amountMinor, budget.currency, { hideDecimals: true })}
                      </p>
                    </button>
                    <Button size="sm" icon={<Play className="h-3.5 w-3.5" aria-hidden />} onClick={() => void toggleActive(budget)}>
                      Resume
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {openActive ? (
        <BudgetDetailSheet
          status={openActive}
          currency={currency}
          onClose={() => setOpenId(null)}
          onEdit={(budget) => {
            setOpenId(null);
            setEditing(budget);
          }}
          onToggle={toggleActive}
          onDelete={(budget) => setConfirmDelete(budget)}
        />
      ) : openPaused ? (
        <Sheet open onClose={() => setOpenId(null)} title={openPaused.name} description={scopeLabel(openPaused)}>
          <div className="flex flex-col gap-4">
            <p className="text-sm text-fg-2">This budget is paused, so nothing is counted against it. Resume it to start tracking again.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" icon={<Play className="h-4 w-4" aria-hidden />} onClick={() => void toggleActive(openPaused)}>
                Resume
              </Button>
              <Button variant="ghost" className="text-fg-3 hover:text-negative" icon={<Trash2 className="h-4 w-4" aria-hidden />} onClick={() => setConfirmDelete(openPaused)}>
                Delete
              </Button>
            </div>
          </div>
        </Sheet>
      ) : null}

      <Sheet open={editing !== null || creating} onClose={() => { setEditing(null); setCreating(false); }} title={editing ? "Edit budget" : "Add a budget"} size="lg">
        <BudgetForm
          key={editing?.id ?? "new"}
          initial={editing}
          defaultCurrency={currency}
          onCancel={() => { setEditing(null); setCreating(false); }}
          onSaved={() => {
            setEditing(null);
            setCreating(false);
            toast(editing ? "Budget updated" : "Budget added", { tone: "info" });
          }}
        />
      </Sheet>

      <ConfirmDialog
        open={confirmDelete !== null}
        title={`Delete “${confirmDelete?.name ?? ""}”?`}
        message="The budget and its history are removed. Your entries stay in the ledger untouched."
        confirmLabel="Delete"
        tone="danger"
        loading={busy}
        onClose={() => setConfirmDelete(null)}
        onConfirm={() => confirmDelete && void remove(confirmDelete)}
      />
    </div>
  );
}

function group(title: string, statuses: BudgetStatus[], currency: CurrencyCode, onOpen: (id: string) => void) {
  if (!statuses.length) return null;
  return (
    <section>
      <h2 className="mb-2 text-sm font-medium text-fg-3">{title}</h2>
      <ul className="flex flex-col gap-3">
        {statuses.map((status) => (
          <li key={status.budget.id}>
            <Card interactive onClick={() => onOpen(status.budget.id)}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-fg">{status.budget.name}</p>
                  <p className="mt-0.5 truncate text-xs text-fg-3">
                    {scopeLabel(status.budget)} · {status.window.label}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="tnum text-sm font-semibold text-fg">
                    {formatCompact(status.spentMinor, currency)} <span className="font-normal text-fg-3">of {formatCompact(status.limitMinor, currency)}</span>
                  </p>
                  <p className={cn("tnum text-xs", status.status === "exceeded" ? "text-negative" : status.status === "warning" ? "text-warning" : "text-fg-3")}>
                    {status.remainingMinor >= 0 ? `${formatCompact(status.remainingMinor, currency)} left` : `${formatCompact(-status.remainingMinor, currency)} over`} · {Math.round(status.usedFraction * 100)}%
                  </p>
                </div>
              </div>
              <Meter value={status.usedFraction} className="mt-3" />
              <p className="mt-2 text-xs text-fg-3">
                {status.daysLeft > 0 ? `${status.daysLeft} ${status.daysLeft === 1 ? "day" : "days"} left · ` : ""}
                {paceLabel(status)}
                {status.projectionOverMinor > 0 ? ` · on pace to pass by ${formatCompact(status.projectionOverMinor, currency)}` : ""}
                {status.carriedMinor > 0 ? ` · ${formatCompact(status.carriedMinor, currency)} carried over` : ""}
              </p>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BudgetDetailSheet({
  status,
  currency,
  onClose,
  onEdit,
  onToggle,
  onDelete
}: {
  status: BudgetStatus;
  currency: CurrencyCode;
  onClose: () => void;
  onEdit: (budget: Budget) => void;
  onToggle: (budget: Budget) => void;
  onDelete: (budget: Budget) => void;
}) {
  const { budget } = status;
  const history: ChartData = {
    labels: status.history.map((point) => point.window.label.split(" ")[0] ?? point.window.label),
    series: [
      { key: "spent", label: "Spent", colour: "#C0FF35", values: status.history.map((point) => point.spentMinor) },
      { key: "limit", label: "Limit", colour: "#6F786F", values: status.history.map((point) => point.limitMinor) }
    ]
  };
  const facts: Array<[string, string]> = [
    ["Covers", scopeLabel(budget)],
    ["Window", `${status.window.label}${budget.period === "monthly" ? " · every month" : budget.period === "weekly" ? " · every week" : ""}`],
    ["Style", STRATEGY_LABEL[budget.strategy]],
    ["Pace", paceLabel(status)],
    ["Days left", status.daysLeft > 0 ? String(status.daysLeft) : "Window closed"],
    ["Projection", status.projectionOverMinor > 0 ? `Over by ${formatMoney(status.projectionOverMinor, currency)} at this pace` : `Ends at ${formatMoney(status.projectedMinor, currency, { hideDecimals: true })}`]
  ];
  if (status.carriedMinor > 0) facts.push(["Carried over", formatMoney(status.carriedMinor, currency)]);
  if (status.unassignedMinor > 0) facts.push(["Not yet assigned", formatMoney(status.unassignedMinor, currency)]);

  return (
    <Sheet open onClose={onClose} title={budget.name} description={scopeLabel(budget)} size="md">
      <div className="flex flex-col gap-5">
        <div>
          <div className="flex items-end justify-between gap-4">
            <p className="display-figure text-4xl text-fg">
              {formatMoney(status.spentMinor, currency, { hideDecimals: true })}
              <span className="text-lg font-normal text-fg-3"> of {formatMoney(status.limitMinor, currency, { hideDecimals: true })}</span>
            </p>
            <p className={cn("display-figure text-3xl", status.status === "exceeded" ? "text-negative" : status.status === "warning" ? "text-warning" : "text-fg")}>{Math.round(status.usedFraction * 100)}%</p>
          </div>
          <Meter value={status.usedFraction} className="mt-3" />
        </div>

        {status.allocations.length ? (
          <div>
            <p className="mono-label mb-2">Shares</p>
            <ul className="flex flex-col gap-3">
              {status.allocations.map((share) => (
                <li key={share.allocation.id}>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="truncate text-fg">{share.allocation.name}</span>
                    <span className="tnum text-xs text-fg-3">
                      <span className={cn("font-medium", share.spentMinor > share.allocation.amountMinor ? "text-negative" : "text-fg")}>{formatCompact(share.spentMinor, currency)}</span> of {formatCompact(share.allocation.amountMinor, currency)}
                    </span>
                  </div>
                  <Meter value={share.usedFraction} className="mt-1.5" />
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <dl className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-line">
          {facts.map(([label, value]) => (
            <div key={label} className="flex items-start justify-between gap-4 px-4 py-3">
              <dt className="shrink-0 text-xs text-fg-3">{label}</dt>
              <dd className="text-right text-sm text-fg">{value}</dd>
            </div>
          ))}
        </dl>

        {status.history.length > 1 ? (
          <div>
            <p className="mono-label mb-2">Spent against the limit</p>
            <Chart data={history} kind="grouped" height={180} currency={currency} />
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" icon={<Pencil className="h-4 w-4" aria-hidden />} onClick={() => onEdit(budget)}>
            Edit
          </Button>
          <Button icon={budget.active ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />} onClick={() => onToggle(budget)}>
            {budget.active ? "Pause" : "Resume"}
          </Button>
          <Button variant="ghost" className="ml-auto text-fg-3 hover:text-negative" icon={<Trash2 className="h-4 w-4" aria-hidden />} onClick={() => onDelete(budget)}>
            Delete
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

function BudgetsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-36 rounded-2xl" />
      <Skeleton className="h-28 rounded-2xl" />
      <Skeleton className="h-28 rounded-2xl" />
    </div>
  );
}
