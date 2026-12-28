"use client";

import { useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Pencil, Plus, Target, Trash2 } from "lucide-react";
import type { Goal, GoalKind } from "@/types/finance";
import { useLedger, useSettingsValue } from "@/lib/db/queries";
import { useLedgerView, type ChartData } from "@/lib/app/selectors";
import { contributeToGoal, withdrawFromGoal } from "@/lib/finance/workflows";
import { deleteGoal, saveGoal } from "@/lib/finance/repos";
import { formatCompact, formatMoney } from "@/lib/finance/money";
import { todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AmountInput, Field, Select, TextInput } from "@/components/ui/field";
import { Meter } from "@/components/ui/meter";
import { EmptyState, Pill, Skeleton, toast } from "@/components/ui/feedback";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { Chart } from "@/components/charts/chart";

const GOAL_KINDS: Array<[GoalKind, string]> = [
  ["custom", "Something else"],
  ["emergency_fund", "Emergency fund"],
  ["travel", "Travel"],
  ["education", "Education"],
  ["electronics", "Electronics"],
  ["vehicle", "Vehicle"],
  ["home", "Home"],
  ["debt_repayment", "Debt repayment"]
];

function kindLabel(kind: GoalKind): string {
  return GOAL_KINDS.find(([value]) => value === kind)?.[1] ?? "Goal";
}

export default function GoalsPage() {
  const { ready, view } = useLedgerView();
  const { data } = useLedger();
  const { settings } = useSettingsValue();
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Goal | null>(null);
  const [creating, setCreating] = useState(false);
  const [contributing, setContributing] = useState<Goal | null>(null);
  const [withdrawing, setWithdrawing] = useState<Goal | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Goal | null>(null);
  const [busy, setBusy] = useState(false);
  const today = todayKey();
  const currency = settings?.baseCurrency ?? "INR";

  if (!ready || !view) return <GoalsSkeleton />;

  const open = data.goals.find((goal) => goal.id === openId) ?? null;
  const openStatus = view.goals.find((status) => status.goal.id === openId) ?? null;
  const funded = view.goals.filter((status) => status.progress >= 1);
  const active = view.goals.filter((status) => status.progress < 1);

  async function remove(goal: Goal) {
    setBusy(true);
    try {
      const result = await deleteGoal(goal.id);
      toast(result.ok ? `“${goal.name}” removed` : "The goal could not be removed", { body: result.ok ? undefined : result.message, tone: "info" });
      setConfirmDelete(null);
      setOpenId(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Goals</h1>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">Goals</h2>
          <p className="mt-1 text-sm text-fg-3">Money reserved for something specific. ARTHA works out the monthly amount and the finish line.</p>
        </div>
        <Button variant="primary" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>
          Add
        </Button>
      </div>

      {view.goals.length === 0 ? (
        <EmptyState
          icon={<Target className="h-6 w-6" aria-hidden />}
          title="Save towards something"
          body="A trip, an emergency fund, a new laptop. Each contribution is kept in your ledger, and ARTHA tells you when you will get there."
          action={
            <Button variant="primary" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>
              Create a goal
            </Button>
          }
        />
      ) : (
        <>
          {active.length ? (
            <section>
              <h2 className="mb-2 text-sm font-medium text-fg-3">In progress</h2>
              <ul className="flex flex-col gap-3">
                {active.map((status) => (
                  <li key={status.goal.id}>
                    <GoalCard status={status} today={today} onClick={() => setOpenId(status.goal.id)} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {funded.length ? (
            <section>
              <h2 className="mb-2 text-sm font-medium text-fg-3">Funded</h2>
              <ul className="flex flex-col gap-3">
                {funded.map((status) => (
                  <li key={status.goal.id}>
                    <GoalCard status={status} today={today} onClick={() => setOpenId(status.goal.id)} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {open && openStatus ? (
        <Sheet open onClose={() => setOpenId(null)} title={open.name} description={kindLabel(open.kind)} size="md">
          <div className="flex flex-col gap-5">
            <div>
              <div className="flex items-end justify-between gap-4">
                <p className="display-figure text-4xl text-fg">
                  {formatMoney(openStatus.savedMinor, currency, { hideDecimals: true })}
                  <span className="text-lg font-normal text-fg-3"> of {formatMoney(open.targetMinor, currency, { hideDecimals: true })}</span>
                </p>
                <p className={cn("display-figure text-3xl", openStatus.progress >= 1 ? "text-lime" : "text-fg")}>{Math.round(openStatus.progress * 100)}%</p>
              </div>
              <Meter value={openStatus.progress} className="mt-3" />
              <p className="mt-2 text-xs text-fg-3">{goalNote(openStatus, today)}</p>
            </div>

            <dl className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-line">
              {[
                ["Target date", open.targetDate ? new Date(`${open.targetDate}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "No date set"],
                ["Needed per month", openStatus.requiredMonthlyMinor !== null ? formatMoney(openStatus.requiredMonthlyMinor, currency) : "—"],
                ["Your pace", `${formatMoney(openStatus.averageMonthlyMinor, currency)} a month`],
                ["At this pace", openStatus.estimatedMonth ? `reached around ${openStatus.estimatedMonth}` : "—"],
                ["Contributions", String(openStatus.contributionCount)],
                openStatus.linkedBalanceMinor !== null ? ["Linked account balance", formatMoney(openStatus.linkedBalanceMinor, currency)] : null,
                open.note ? ["Note", open.note] : null
              ]
                .filter(Boolean)
                .map((entry) => {
                  const [label, value] = entry as [string, string];
                  return (
                    <div key={label} className="flex items-start justify-between gap-4 px-4 py-3">
                      <dt className="shrink-0 text-xs text-fg-3">{label}</dt>
                      <dd className="text-right text-sm text-fg">{value}</dd>
                    </div>
                  );
                })}
            </dl>

            {openStatus.history.some((point) => point.contributedMinor !== 0) ? (
              <div>
                <p className="mono-label mb-2">Saved over time</p>
                <Chart data={historyChart(openStatus, currency)} kind="area" height={150} currency={currency} minimal />
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button variant="primary" icon={<ArrowDownToLine className="h-4 w-4" aria-hidden />} onClick={() => { setOpenId(null); setContributing(open); }}>
                Add money
              </Button>
              {openStatus.savedMinor > 0 ? (
                <Button icon={<ArrowUpFromLine className="h-4 w-4" aria-hidden />} onClick={() => { setOpenId(null); setWithdrawing(open); }}>
                  Take out
                </Button>
              ) : null}
              <Button variant="ghost" className="ml-auto text-fg-3 hover:text-negative" icon={<Trash2 className="h-4 w-4" aria-hidden />} onClick={() => setConfirmDelete(open)}>
                Delete
              </Button>
            </div>
          </div>
        </Sheet>
      ) : null}

      <GoalFormSheet
        open={editing !== null || creating}
        goal={editing}
        accounts={data.accounts.filter((account) => !account.archived)}
        onClose={() => { setEditing(null); setCreating(false); }}
        onSaved={() => {
          setEditing(null);
          setCreating(false);
          toast(editing ? "Goal updated" : "Goal created", { tone: "info" });
        }}
      />

      {contributing ? (
        <MovementSheet
          title="Add money"
          goal={contributing}
          accounts={data.accounts.filter((account) => !account.archived)}
          onClose={() => setContributing(null)}
          submit={async (input) => {
            const result = await contributeToGoal(contributing.id, input);
            if (result.ok) toast("Contribution saved", { body: `${formatMoney(input.amountMinor, currency)} towards “${contributing.name}”.`, tone: "info" });
            return result.ok ? null : (result.issues[0] ?? result.error);
          }}
        />
      ) : null}

      {withdrawing ? (
        <MovementSheet
          title="Take money out"
          goal={withdrawing}
          accounts={data.accounts.filter((account) => !account.archived)}
          onClose={() => setWithdrawing(null)}
          submit={async (input) => {
            const result = await withdrawFromGoal(withdrawing.id, input);
            if (result.ok) toast("Withdrawal saved", { body: `${formatMoney(input.amountMinor, currency)} taken out of “${withdrawing.name}”.`, tone: "info" });
            return result.ok ? null : (result.issues[0] ?? result.error);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={confirmDelete !== null}
        title={`Delete “${confirmDelete?.name ?? ""}”?`}
        message="A goal with contributions is archived so your entries keep their home; otherwise it is deleted. Your ledger is not changed."
        confirmLabel="Remove goal"
        tone="danger"
        loading={busy}
        onClose={() => setConfirmDelete(null)}
        onConfirm={() => confirmDelete && void remove(confirmDelete)}
      />
    </div>
  );
}

function goalNote(status: { progress: number; isOverdue: boolean; remainingMinor: number; requiredMonthlyMinor: number | null; estimatedMonth: string | null; onTrack: boolean | null; goal: Goal; averageMonthlyMinor: number }, today: string): string {
  if (status.progress >= 1) return "Funded. Well done.";
  if (status.isOverdue) {
    const still = formatCompact(status.remainingMinor, status.goal.currency);
    return status.goal.targetDate === today
      ? `Target date is today — ${still} still to save`
      : `Past its target date — ${still} still to save`;
  }
  if (status.requiredMonthlyMinor !== null) {
    const onTrack = status.onTrack === true;
    return `${formatCompact(status.requiredMonthlyMinor, status.goal.currency)} a month reaches it by ${new Date(`${status.goal.targetDate}T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}${onTrack ? "" : ` — you are saving ${formatCompact(status.averageMonthlyMinor, status.goal.currency)} now`}`;
  }
  if (status.estimatedMonth) return `At ${formatCompact(status.averageMonthlyMinor, status.goal.currency)} a month, reached around ${status.estimatedMonth}`;
  return "Add contributions to see when it will be reached";
}

function historyChart(status: { history: Array<{ monthKey: string; cumulativeMinor: number }> }, currency: string): ChartData {
  return {
    labels: status.history.map((point) => point.monthKey.slice(5)),
    series: [{ key: "saved", label: "Saved", colour: "#C0FF35", values: status.history.map((point) => point.cumulativeMinor) }]
  };
  void currency;
}

function GoalCard({ status, today, onClick }: { status: NonNullable<ReturnType<typeof useLedgerView>["view"]>["goals"][number]; today: string; onClick: () => void }) {
  const { goal } = status;
  const onTrack = status.progress >= 1 || status.onTrack === true;
  return (
    <Card interactive onClick={onClick}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-fg">{goal.name}</p>
          <p className="mt-0.5 truncate text-xs text-fg-3">
            {kindLabel(goal.kind)} · {status.contributionCount} {status.contributionCount === 1 ? "contribution" : "contributions"}
          </p>
        </div>
        {status.progress >= 1 ? (
          <Pill tone="lime">Funded</Pill>
        ) : status.isOverdue ? (
          <Pill tone="negative">Overdue</Pill>
        ) : status.onTrack === false ? (
          <Pill tone="warning">Behind pace</Pill>
        ) : (
          <Pill tone={onTrack ? "neutral" : "neutral"}>{Math.round(status.progress * 100)}%</Pill>
        )}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 text-sm">
        <span className="tnum text-fg">
          <span className="font-semibold">{formatCompact(status.savedMinor, goal.currency)}</span> <span className="text-fg-3">of {formatCompact(goal.targetMinor, goal.currency)}</span>
        </span>
        <span className="tnum text-xs text-fg-3">{Math.round(status.progress * 100)}%</span>
      </div>
      <Meter value={status.progress} className="mt-2" />
      <p className="mt-2 text-xs text-fg-3">{goalNote(status, today)}</p>
    </Card>
  );
}

function GoalFormSheet({
  open,
  goal,
  accounts,
  onClose,
  onSaved
}: {
  open: boolean;
  goal: Goal | null;
  accounts: { id: string; name: string }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(goal?.name ?? "");
  const [kind, setKind] = useState<GoalKind>(goal?.kind ?? "custom");
  const [target, setTarget] = useState<number | null>(goal?.targetMinor ?? null);
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? "");
  const [accountId, setAccountId] = useState(goal?.accountId ?? "");
  const [note, setNote] = useState(goal?.note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!name.trim() || target === null || target <= 0) {
      setError("Give the goal a name and a target amount.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await saveGoal({
        id: goal?.id,
        name: name.trim(),
        kind,
        targetMinor: target,
        currency: goal?.currency ?? "INR",
        targetDate: targetDate || null,
        accountId: accountId || null,
        note: note.trim() || null,
        archived: goal?.archived ?? false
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
      title={goal ? "Edit goal" : "Create a goal"}
      description="Money can be reserved inside any account you choose, or tracked on its own."
      footer={
        <div className="flex gap-2">
          <Button onClick={onClose} className="flex-1">Cancel</Button>
          <Button variant="primary" className="flex-1" loading={busy} onClick={() => void save()}>
            {goal ? "Save changes" : "Create goal"}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="Name" htmlFor="goal-name">
          <TextInput id="goal-name" value={name} maxLength={80} placeholder="Japan in spring" onChange={(event) => setName(event.target.value)} autoComplete="off" />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Kind" htmlFor="goal-kind">
            <Select id="goal-kind" value={kind} onChange={(event) => setKind(event.target.value as GoalKind)}>
              {GOAL_KINDS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Target amount" htmlFor="goal-target">
            <AmountInput id="goal-target" symbol="₹" value={target} onChange={setTarget} />
          </Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Target date (optional)" htmlFor="goal-date" hint="ARTHA works out the monthly amount needed.">
            <TextInput id="goal-date" type="date" value={targetDate} onChange={(event) => setTargetDate(event.target.value)} />
          </Field>
          <Field label="Reserve inside (optional)" htmlFor="goal-account" hint="Contributions are transferred to this account.">
            <Select id="goal-account" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
              <option value="">Tracked on its own</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Note (optional)" htmlFor="goal-note">
          <TextInput id="goal-note" value={note} maxLength={300} placeholder="Two weeks in April" onChange={(event) => setNote(event.target.value)} autoComplete="off" />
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

function MovementSheet({
  title,
  goal,
  accounts,
  onClose,
  submit
}: {
  title: string;
  goal: Goal;
  accounts: { id: string; name: string }[];
  onClose: () => void;
  submit: (input: { amountMinor: number; date: string; accountId: string }) => Promise<string | null>;
}) {
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(todayKey());
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    if (amount === null || amount <= 0 || !accountId) {
      setError("Enter an amount and pick an account.");
      return;
    }
    setBusy(true);
    setError(null);
    const message = await submit({ amountMinor: amount, date, accountId });
    if (message) setError(message);
    else onClose();
    setBusy(false);
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      description={`“${goal.name}” · ${formatMoney(goal.targetMinor, goal.currency, { hideDecimals: true })} target`}
      footer={
        <div className="flex gap-2">
          <Button onClick={onClose} className="flex-1">Cancel</Button>
          <Button variant="primary" className="flex-1" loading={busy} onClick={() => void run()}>
            Save
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <Field label="Amount" htmlFor="move-amount">
          <AmountInput id="move-amount" symbol="₹" size="lg" value={amount} onChange={setAmount} />
        </Field>
        <Field label="Date" htmlFor="move-date">
          <TextInput id="move-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        </Field>
        <Field label="Account" htmlFor="move-account" hint="The money leaves this account, or returns to it on a withdrawal.">
          <Select id="move-account" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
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

function GoalsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-9 w-40" />
      <Skeleton className="h-32 rounded-2xl" />
      <Skeleton className="h-32 rounded-2xl" />
    </div>
  );
}
