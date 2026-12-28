"use client";

import { useMemo } from "react";
import { Download, FileJson, FileSpreadsheet, HardDriveDownload } from "lucide-react";
import { useLedger, useSettingsValue } from "@/lib/db/queries";
import { useLedgerView } from "@/lib/app/selectors";
import { buildBackup, downloadJson, downloadText, tableToCsv, transactionsToCsv, transactionsToJson } from "@/lib/import-export/backup";
import { formatMoney, formatPercent } from "@/lib/finance/money";
import { todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton, toast } from "@/components/ui/feedback";
import { PeriodPicker } from "@/components/app/period-picker";

export default function ReportsPage() {
  const { ready, view } = useLedgerView();
  const { data } = useLedger();
  const { settings } = useSettingsValue();
  const currency = settings?.baseCurrency ?? "INR";
  const today = todayKey();

  const monthRows = useMemo(() => (view ? view.monthly.slice(-12) : []), [view]);

  if (!ready || !view) return <ReportsSkeleton />;

  const { totals, previousTotals, categories, merchants } = view.report;
  const visible = data.transactions.filter((tx) => !tx.parentId && tx.date >= view.period.start && tx.date <= view.period.end);

  function exportCategories() {
    const csv = tableToCsv(
      ["Category", "Subcategory", "Spent", "Share %"],
      categories.map((bucket) => [bucket.label, "", (bucket.amountMinor / 100).toFixed(2), Math.round(bucket.share * 100)])
    );
    downloadText(`artha-categories-${today}.csv`, csv, "text/csv");
    toast("Category report saved", { body: `${categories.length} categories in a CSV file on this device.`, tone: "info" });
  }

  function exportMonths() {
    const csv = tableToCsv(
      ["Month", "Received", "Spent", "Saved", "Savings rate %"],
      monthRows.map((month) => [month.label, (month.incomeMinor / 100).toFixed(2), (month.expenseMinor / 100).toFixed(2), (month.savingsMinor / 100).toFixed(2), month.savingsRate !== null ? Math.round(month.savingsRate * 100) : ""])
    );
    downloadText(`artha-monthly-${today}.csv`, csv, "text/csv");
    toast("Monthly report saved", { body: "The last twelve months in a CSV file.", tone: "info" });
  }

  async function exportBackup() {
    const backup = await buildBackup();
    downloadJson(`artha-backup-${today}.json`, backup);
    toast("Backup saved", { body: "Every account, entry, budget, goal and bill, in one file on this device.", tone: "info" });
  }

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Reports</h1>
      <div>
        <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">Reports</h2>
        <p className="mt-1 text-sm text-fg-3">Summaries of any period, and exports that stay on this device.</p>
      </div>
      <PeriodPicker />

      <Card>
        <CardHeader title={view.period.label} hint={`Compared with ${view.period.previous.label.toLowerCase()}`} />
        <dl className="flex flex-col divide-y divide-line overflow-hidden rounded-2xl border border-line text-sm">
          {[
            ["Received", totals.incomeMinor, previousTotals.incomeMinor, false],
            ["Spent", totals.expenseMinor, previousTotals.expenseMinor, true],
            ["Refunds and money paid back", totals.refundsMinor, previousTotals.refundsMinor, false]
          ].map(([label, current, previous, invert]) => {
            const currentMinor = current as number;
            const previousMinor = previous as number;
            const change = previousMinor > 0 ? (currentMinor - previousMinor) / previousMinor : null;
            return (
              <div key={label as string} className="flex items-center justify-between gap-4 px-4 py-3">
                <dt className="text-fg-3">{label as string}</dt>
                <dd className="flex items-baseline gap-3">
                  <span className="tnum font-medium text-fg">{formatMoney(currentMinor, currency, { hideDecimals: true })}</span>
                  {change !== null ? (
                    <span className={cn("tnum text-xs", (change > 0) === invert ? "text-negative" : "text-positive")}>
                      {change > 0 ? "▲" : "▼"} {formatPercent(Math.abs(change), true)}
                    </span>
                  ) : (
                    <span className="text-xs text-fg-3">—</span>
                  )}
                </dd>
              </div>
            );
          })}
          <div className="flex items-center justify-between gap-4 bg-surface-2 px-4 py-3">
            <dt className="text-fg">Saved{totals.savingsRate !== null ? ` · ${formatPercent(totals.savingsRate, true)}` : ""}</dt>
            <dd className={cn("tnum display-figure text-lg", totals.savingsMinor >= 0 ? "text-lime" : "text-negative")}>{formatMoney(totals.savingsMinor, currency, { hideDecimals: true })}</dd>
          </div>
        </dl>
      </Card>

      <div className="flex flex-wrap gap-2">
        <Button icon={<FileSpreadsheet className="h-4 w-4" aria-hidden />} onClick={exportCategories}>
          Categories CSV
        </Button>
        <Button icon={<FileSpreadsheet className="h-4 w-4" aria-hidden />} onClick={exportMonths}>
          Monthly CSV
        </Button>
        <Button
          icon={<Download className="h-4 w-4" aria-hidden />}
          onClick={() => {
            downloadText(`artha-transactions-${today}.csv`, transactionsToCsv(visible, data.accounts), "text/csv");
            toast("Entries saved", { body: `${visible.length} entries from ${view.period.label}.`, tone: "info" });
          }}
        >
          Entries CSV
        </Button>
        <Button
          icon={<FileJson className="h-4 w-4" aria-hidden />}
          onClick={() => {
            downloadJson(`artha-transactions-${today}.json`, transactionsToJson(visible, data.accounts));
            toast("Entries saved as JSON", { tone: "info" });
          }}
        >
          Entries JSON
        </Button>
        <Button variant="primary" icon={<HardDriveDownload className="h-4 w-4" aria-hidden />} onClick={() => void exportBackup()}>
          Full backup
        </Button>
      </div>

      <Card>
        <CardHeader title="Spending by category" hint={view.period.label} />
        {categories.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-fg-3">
                  <th className="py-2 pr-4 font-medium">Category</th>
                  <th className="py-2 pr-4 font-medium">Entries</th>
                  <th className="py-2 pr-4 text-right font-medium">Spent</th>
                  <th className="py-2 text-right font-medium">Share</th>
                </tr>
              </thead>
              <tbody>
                {categories.map((bucket) => (
                  <tr key={bucket.categoryId} className="border-b border-line last:border-b-0">
                    <td className="py-2.5 pr-4 text-fg">{bucket.label}</td>
                    <td className="tnum py-2.5 pr-4 text-fg-3">{bucket.count}</td>
                    <td className="tnum py-2.5 pr-4 text-right font-medium text-fg">{formatMoney(bucket.amountMinor, currency, { hideDecimals: true })}</td>
                    <td className="tnum py-2.5 text-right text-fg-3">{Math.round(bucket.share * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-fg-3">Nothing recorded in this period.</p>
        )}
      </Card>

      <Card>
        <CardHeader title="Month by month" hint="Income, spending and what you kept" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs text-fg-3">
                <th className="py-2 pr-4 font-medium">Month</th>
                <th className="py-2 pr-4 text-right font-medium">Received</th>
                <th className="py-2 pr-4 text-right font-medium">Spent</th>
                <th className="py-2 pr-4 text-right font-medium">Saved</th>
                <th className="py-2 text-right font-medium">Rate</th>
              </tr>
            </thead>
            <tbody>
              {monthRows.map((month) => (
                <tr key={month.monthKey} className={cn("border-b border-line last:border-b-0", month.monthKey === today.slice(0, 7) && "bg-surface-2")}>
                  <td className="py-2.5 pr-4 text-fg">{month.label}</td>
                  <td className="tnum py-2.5 pr-4 text-right text-fg">{formatMoney(month.incomeMinor, currency, { hideDecimals: true })}</td>
                  <td className="tnum py-2.5 pr-4 text-right text-fg">{formatMoney(month.expenseMinor, currency, { hideDecimals: true })}</td>
                  <td className={cn("tnum py-2.5 pr-4 text-right font-medium", month.savingsMinor >= 0 ? "text-fg" : "text-negative")}>{formatMoney(month.savingsMinor, currency, { hideDecimals: true })}</td>
                  <td className="tnum py-2.5 text-right text-fg-3">{month.savingsRate !== null ? `${Math.round(month.savingsRate * 100)}%` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <CardHeader title="Top merchants" hint={view.period.label} />
        {merchants.length ? (
          <ul className="overflow-hidden rounded-2xl border border-line">
            {merchants.map((bucket) => (
              <li key={bucket.merchant} className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 last:border-b-0 text-sm">
                <span className="min-w-0">
                  <span className="block truncate text-fg">{bucket.merchant}</span>
                  <span className="block text-xs text-fg-3">{bucket.categoryLabel ?? "Uncategorised"} · {bucket.count}</span>
                </span>
                <span className="tnum shrink-0 font-medium text-fg">{formatMoney(bucket.amountMinor, currency, { hideDecimals: true })}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-8 text-center text-sm text-fg-3">No merchants recorded in this period.</p>
        )}
      </Card>
    </div>
  );
}

function ReportsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy="true">
      <Skeleton className="h-9 w-32" />
      <Skeleton className="h-9 w-full max-w-xl" />
      <Skeleton className="h-56 rounded-2xl" />
      <Skeleton className="h-64 rounded-2xl" />
      <Skeleton className="h-72 rounded-2xl" />
    </div>
  );
}
