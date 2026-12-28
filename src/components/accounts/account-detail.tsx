"use client";

import { useMemo, useState } from "react";
import { ArrowLeftRight, Pencil, Scale, SlidersHorizontal, TrendingUp, Warehouse } from "lucide-react";
import type { Account, Transaction } from "@/types/finance";
import { accountKind, balanceSeries, postingsFor } from "@/lib/finance/ledger";
import { removeAccount, saveAccount } from "@/lib/finance/repos";
import { formatMoney } from "@/lib/finance/money";
import { formatDate, relativeDateLabel, todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { Card, IconTile, Label } from "@/components/ui/card";
import { ProgressBar, toast } from "@/components/ui/feedback";
import { ACCOUNT_TYPE_META, accountTypeLabel, categoryText, TYPE_META } from "@/components/ui/finance";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { Chart } from "@/components/charts/chart";
import type { ChartData } from "@/lib/app/selectors";

interface AccountDetailProps {
  account: Account | null;
  accounts: Account[];
  transactions: Transaction[];
  /** Balance in minor units today; null until the ledger has loaded. */
  balanceMinor: number | null;
  period: { start: string; end: string; label: string };
  onEdit: (account: Account) => void;
  onTransfer: (accountId: string) => void;
  onReconcile: (account: Account) => void;
  onValuation: (account: Account) => void;
  onClose: () => void;
}

/** One account: its balance, how it moved, and the actions that change it. */
export function AccountDetail({ account, accounts, transactions, balanceMinor, period, onEdit, onTransfer, onReconcile, onValuation, onClose }: AccountDetailProps) {
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = todayKey();

  const accountMap = useMemo(() => new Map(accounts.map((item) => [item.id, item])), [accounts]);
  const splitParts = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    for (const tx of transactions) {
      if (!tx.parentId) continue;
      const list = map.get(tx.parentId);
      if (list) list.push(tx);
      else map.set(tx.parentId, [tx]);
    }
    return map;
  }, [transactions]);

  const history = useMemo(() => {
    if (!account || balanceMinor === null) return null;
    const series = balanceSeries(account, transactions, period.start, period.end);
    const step = Math.max(1, Math.ceil(series.length / 48));
    const points = series.filter((_, index) => index % step === 0 || index === series.length - 1);
    const chart: ChartData = {
      labels: points.map((point) => formatDate(point.date, { day: "numeric", month: "short" })),
      series: [{ key: "balance", label: "Balance", colour: "#C0FF35", values: points.map((point) => point.balanceMinor) }]
    };
    return { chart, first: points[0]?.balanceMinor ?? null, last: balanceMinor };
  }, [account, transactions, period.start, period.end, balanceMinor]);

  const entries = useMemo(() => {
    if (!account) return [];
    const id = account.id;
    return transactions
      .filter((tx) => tx.accountId === id || tx.counterAccountId === id)
      .sort((a, b) => (a.date === b.date ? b.createdAt - a.createdAt : a.date < b.date ? 1 : -1))
      .slice(0, 12)
      .map((tx) => ({ tx, delta: postingsFor(tx, accountMap, splitParts.get(tx.id) ?? []).find((posting) => posting.accountId === id)?.deltaMinor ?? 0 }));
  }, [account, transactions, accountMap, splitParts]);

  if (!account) return null;
  const kind = accountKind(account.type);
  const isCard = account.type === "credit_card";
  const manual = account.valuationMode === "manual";
  const Icon = ACCOUNT_TYPE_META[account.type].icon;
  const change = history && history.first !== null ? history.last - history.first : null;
  const usage = isCard && account.creditLimitMinor ? Math.min(1, Math.max(0, (balanceMinor ?? 0) / account.creditLimitMinor)) : null;

  async function archive() {
    setBusy(true);
    try {
      const result = await removeAccount(account!.id);
      toast(result.archived ? `${account!.name} archived` : `${account!.name} deleted`, { body: result.archived ? "Its entries stay in your ledger. You can restore the account any time." : undefined, tone: "info" });
      setConfirmArchive(false);
      onClose();
    } catch {
      toast("The account could not be archived", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    const result = await saveAccount({ ...account!, archived: false });
    if (result.ok) {
      toast(`${account!.name} restored`, { tone: "info" });
      onClose();
    } else toast("The account could not be restored", { tone: "error" });
  }

  const facts: Array<[string, string]> = [
    ["Type", accountTypeLabel(account.type)],
    ["Opening balance", formatMoney(account.openingMinor, account.currency)],
    ["Currency", account.currency]
  ];
  if (account.institution) facts.push(["Bank or provider", account.institution]);
  if (isCard && account.billingDay) facts.push(["Billing day", `${account.billingDay}${account.billingDay === 1 ? "st" : account.billingDay === 2 ? "nd" : account.billingDay === 3 ? "rd" : "th"} of each month`]);
  if (["investment", "fixed_deposit", "other_asset"].includes(account.type)) facts.push(["Balance comes from", manual ? "Manual valuations" : "Entries"]);
  facts.push(["Counts in net worth", account.includeInNetWorth ? "Yes" : "No"]);
  if (account.note) facts.push(["Note", account.note]);

  return (
    <>
      <Sheet open onClose={onClose} title={account!.name} description={[accountTypeLabel(account.type), account.institution].filter(Boolean).join(" · ")} size="md">
        <div className="flex flex-col gap-5">
          <div className="flex items-center gap-4">
            <IconTile className="h-12 w-12 rounded-2xl" tone="lime">
              <Icon className="h-5 w-5" aria-hidden />
            </IconTile>
            <div className="min-w-0">
              <Label>{kind === "liability" ? "You owe" : "Balance"} today</Label>
              <p className="display-figure text-3xl text-fg">{balanceMinor === null ? "—" : formatMoney(balanceMinor, account.currency)}</p>
            </div>
          </div>

          {isCard && account.creditLimitMinor ? (
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs text-fg-3">
                <span>
                  {balanceMinor === null ? "—" : formatMoney(balanceMinor, account.currency, { hideDecimals: true })} of {formatMoney(account.creditLimitMinor, account.currency, { hideDecimals: true })} used
                </span>
                <span>{balanceMinor === null ? "" : formatMoney(Math.max(0, account.creditLimitMinor - balanceMinor), account.currency, { hideDecimals: true })} free</span>
              </div>
              <ProgressBar value={usage ?? 0} tone={usage !== null && usage >= 0.9 ? "warning" : "lime"} />
            </div>
          ) : null}

          {account.archived ? (
            <p className="rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">This account is archived. It is left out of net worth until you restore it.</p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon={<ArrowLeftRight className="h-4 w-4" aria-hidden />} disabled={account.archived} onClick={() => onTransfer(account.id)}>
              Transfer
            </Button>
            {manual ? (
              <Button icon={<TrendingUp className="h-4 w-4" aria-hidden />} onClick={() => onValuation(account)}>
                Record valuation
              </Button>
            ) : (
              <Button icon={<Scale className="h-4 w-4" aria-hidden />} disabled={account.archived} onClick={() => onReconcile(account)}>
                Check balance
              </Button>
            )}
          </div>

          {history && history.chart.labels.length > 1 ? (
            <Card className="p-0 pb-3">
              <div className="flex items-start justify-between gap-3 px-4 pt-4">
                <div>
                  <h3 className="text-sm font-medium text-fg">Balance through {period.label.toLowerCase()}</h3>
                  <p className="mt-0.5 text-xs text-fg-3">
                    {change === null ? "" : change === 0 ? "Unchanged" : `${change > 0 ? "+" : "−"}${formatMoney(Math.abs(change), account.currency)} since ${formatDate(period.start)}`}
                  </p>
                </div>
              </div>
              <Chart data={history.chart} kind="area" minimal height={120} currency={account.currency} />
            </Card>
          ) : null}

          {!manual || entries.length ? (
            <div>
              <h3 className="mb-2 text-sm font-medium text-fg">Recent entries</h3>
              {entries.length ? (
                <ul className="overflow-hidden rounded-2xl border border-line">
                  {entries.map(({ tx, delta }) => (
                    <li key={tx.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-fg">{tx.description || categoryText(tx.categoryId, tx.subcategoryId) || TYPE_META[tx.type].label}</p>
                        <p className="truncate text-xs text-fg-3">
                          {relativeDateLabel(tx.date, today)} · {tx.type === "transfer" ? (tx.accountId === account.id ? `to ${accountMap.get(tx.counterAccountId ?? "")?.name ?? "another account"}` : `from ${accountMap.get(tx.accountId)?.name ?? "another account"}`) : categoryText(tx.categoryId, tx.subcategoryId)}
                        </p>
                      </div>
                      <span className={cn("tnum text-sm font-semibold", delta > 0 ? "text-positive" : "text-fg")}>
                        {delta > 0 ? "+" : "−"}
                        {formatMoney(Math.abs(delta), tx.currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-2xl border border-dashed border-line-strong px-4 py-6 text-center text-sm text-fg-3">No entries in this period yet.</p>
              )}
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

          <div className="flex flex-wrap items-center gap-2">
            <Button icon={<Pencil className="h-4 w-4" aria-hidden />} onClick={() => onEdit(account)}>
              Edit
            </Button>
            {account.archived ? (
              <Button icon={<Warehouse className="h-4 w-4" aria-hidden />} onClick={() => void restore()}>
                Restore
              </Button>
            ) : (
              <Button variant="ghost" className="ml-auto text-fg-3 hover:text-negative" icon={<SlidersHorizontal className="h-4 w-4" aria-hidden />} onClick={() => setConfirmArchive(true)}>
                Archive
              </Button>
            )}
          </div>
        </div>
      </Sheet>
      <ConfirmDialog
        open={confirmArchive}
        title={`Archive ${account!.name}?`}
        message="The account is hidden from Home and left out of net worth. Its entries stay in your ledger, and you can restore it any time. If it has no entries yet, it is deleted instead."
        confirmLabel="Archive"
        tone="danger"
        loading={busy}
        onClose={() => setConfirmArchive(false)}
        onConfirm={() => void archive()}
      />
    </>
  );
}
