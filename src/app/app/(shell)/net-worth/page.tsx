"use client";

import { useMemo } from "react";
import Link from "next/link";
import { ArrowUpRight, Landmark, PiggyBank, TrendingDown, TrendingUp } from "lucide-react";
import { useLedger, useSettingsValue } from "@/lib/db/queries";
import { netWorthChange, netWorthChart, useLedgerView } from "@/lib/app/selectors";
import { accountKind } from "@/lib/finance/ledger";
import { formatCompact, formatMoney, formatPercent } from "@/lib/finance/money";
import { cn } from "@/lib/utils/misc";
import { Card, IconTile } from "@/components/ui/card";
import { Meter } from "@/components/ui/meter";
import { Skeleton } from "@/components/ui/feedback";
import { Chart } from "@/components/charts/chart";
import { ACCOUNT_TYPE_META, accountTypeLabel } from "@/components/ui/finance";

const ASSET_ORDER = ["savings", "current", "cash", "wallet", "fixed_deposit", "investment", "other_asset"];
const OWED_ORDER = ["credit_card", "loan", "liability"];

export default function NetWorthPage() {
  const { ready, view } = useLedgerView();
  const { data } = useLedger();
  const { settings } = useSettingsValue();
  const currency = settings?.baseCurrency ?? "INR";

  const assets = useMemo(() => (view ? data.accounts.filter((account) => !account.archived && account.includeInNetWorth && accountKind(account.type) === "asset").sort((a, b) => ASSET_ORDER.indexOf(a.type) - ASSET_ORDER.indexOf(b.type)) : []), [view, data.accounts]);
  const owed = useMemo(() => (view ? data.accounts.filter((account) => !account.archived && account.includeInNetWorth && accountKind(account.type) === "liability").sort((a, b) => OWED_ORDER.indexOf(a.type) - OWED_ORDER.indexOf(b.type)) : []), [view, data.accounts]);

  if (!ready || !view) return <NetWorthSkeleton />;

  const net = view.netWorth;
  const change = netWorthChange(view);
  const chart = netWorthChart(view);

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Net worth</h1>
      <div>
        <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">Net worth</h2>
        <p className="mt-1 text-sm text-fg-3">What you own, minus what you owe — tracked month by month from your entries and valuations.</p>
      </div>

      <Card tone="lime" className="p-5 sm:p-6">
        <p className="mono-label text-lime">Net worth today</p>
        <p className="display-figure mt-2 text-5xl text-fg">{formatMoney(net.netWorthMinor, currency, { hideDecimals: true })}</p>
        <p className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm text-fg-2">
          <span className="inline-flex items-center gap-1.5">
            <TrendingUp className="h-4 w-4 text-positive" aria-hidden /> {formatCompact(net.assetsMinor, currency)} owned
          </span>
          <span className="inline-flex items-center gap-1.5">
            <TrendingDown className="h-4 w-4 text-negative" aria-hidden /> {formatCompact(net.liabilitiesMinor, currency)} owed
          </span>
          {change ? (
            <span className={cn("tnum font-medium", change.minor >= 0 ? "text-positive" : "text-negative")}>
              {change.minor >= 0 ? "+" : "−"}
              {formatMoney(Math.abs(change.minor), currency, { hideDecimals: true })} {change.fraction !== null ? formatPercent(change.fraction, true) : ""} since last month
            </span>
          ) : null}
        </p>
      </Card>

      {chart.labels.length > 1 ? (
        <Card>
          <p className="mono-label mb-3">Twelve months</p>
          <Chart data={chart} kind="area" height={220} currency={currency} />
        </Card>
      ) : (
        <Card>
          <p className="text-sm text-fg-3">A month of history will appear here as your ledger grows.</p>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section>
          <h2 className="mb-2 text-sm font-medium text-fg-3">Assets · {formatCompact(net.assetsMinor, currency)}</h2>
          <ul className="overflow-hidden rounded-2xl border border-line bg-surface">
            {assets.length ? (
              assets.map((account) => {
                const balance = view.balances.get(account.id) ?? 0;
                const Icon = ACCOUNT_TYPE_META[account.type].icon;
                return (
                  <li key={account.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-b-0">
                    <IconTile className="h-9 w-9 rounded-xl">
                      <Icon className="h-4 w-4" aria-hidden />
                    </IconTile>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-fg">{account.name}</p>
                      <p className="truncate text-xs text-fg-3">
                        {accountTypeLabel(account.type)}
                        {account.valuationMode === "manual" ? " · valued by hand" : ""}
                      </p>
                    </div>
                    <span className={cn("tnum shrink-0 text-sm font-semibold", balance < 0 ? "text-negative" : "text-fg")}>{formatMoney(balance, account.currency, { hideDecimals: true })}</span>
                  </li>
                );
              })
            ) : (
              <li className="px-4 py-8 text-center text-sm text-fg-3">No assets yet. Add an account to start.</li>
            )}
          </ul>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-medium text-fg-3">Money you owe · {formatCompact(net.liabilitiesMinor, currency)}</h2>
          <ul className="overflow-hidden rounded-2xl border border-line bg-surface">
            {owed.length ? (
              owed.map((account) => {
                const balance = view.balances.get(account.id) ?? 0;
                const Icon = ACCOUNT_TYPE_META[account.type].icon;
                const usage = account.type === "credit_card" && account.creditLimitMinor ? Math.min(1, Math.max(0, balance / account.creditLimitMinor)) : null;
                return (
                  <li key={account.id} className="border-b border-line px-4 py-3 last:border-b-0">
                    <div className="flex items-center gap-3">
                      <IconTile className="h-9 w-9 rounded-xl">
                        <Icon className="h-4 w-4" aria-hidden />
                      </IconTile>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-fg">{account.name}</p>
                        <p className="truncate text-xs text-fg-3">{accountTypeLabel(account.type)}</p>
                      </div>
                      <span className="tnum shrink-0 text-sm font-semibold text-fg">{formatMoney(balance, account.currency, { hideDecimals: true })}</span>
                    </div>
                    {usage !== null ? <Meter value={usage} className="mt-2" /> : null}
                  </li>
                );
              })
            ) : (
              <li className="px-4 py-8 text-center text-sm text-fg-3">Nothing owed. Keep it that way.</li>
            )}
          </ul>
        </section>
      </div>

      {net.goalVaultMinor > 0 ? (
        <Card>
          <div className="flex items-center gap-3">
            <IconTile tone="lime">
              <PiggyBank className="h-5 w-5" aria-hidden />
            </IconTile>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-fg">{formatMoney(net.goalVaultMinor, currency)} reserved inside your accounts</p>
              <p className="mt-0.5 text-xs text-fg-3">Money set aside for goals. It is still yours, just not free to spend.</p>
            </div>
          </div>
        </Card>
      ) : null}

      <p className="text-center text-xs text-fg-3">
        Update a fixed deposit or property value from{" "}
        <Link href="/app/accounts" className="text-lime hover:underline">
          Accounts
        </Link>
        .
      </p>
    </div>
  );
}

function NetWorthSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-9 w-36" />
      <Skeleton className="h-48 rounded-3xl" />
      <Skeleton className="h-56 rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-48 rounded-2xl" />
        <Skeleton className="h-48 rounded-2xl" />
      </div>
    </div>
  );
}
