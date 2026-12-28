"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { CheckSquare, Download, FileJson, Plus, ReceiptText, Repeat2, Tags, Trash2, Upload, X } from "lucide-react";
import type { Account, Goal, RecurringSeries, Transaction } from "@/types/finance";
import { CATEGORIES, categoryById } from "@/config/categories";
import { useLedger } from "@/lib/db/queries";
import { useLedgerView } from "@/lib/app/selectors";
import { filterTransactions, flowTotals, groupByDay, isFiltered, merchantOptions, NO_FILTERS, type DayGroup, type TransactionFilters } from "@/lib/app/transaction-filters";
import { CATEGORISED_TYPES } from "@/lib/app/entry";
import { useAppStore } from "@/lib/app/store";
import { bulkDeleteTransactions, updateTransaction } from "@/lib/transactions/service";
import { downloadJson, downloadText, transactionsToCsv, transactionsToJson } from "@/lib/import-export/backup";
import { formatMoney } from "@/lib/finance/money";
import { relativeDateLabel, todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button, IconButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SearchInput } from "@/components/ui/field";
import { EmptyState, Pill, Skeleton, toast } from "@/components/ui/feedback";
import { ACCOUNT_TYPE_META, accountTypeLabel, amountText, CategoryPicker, categoryIconFor, categoryText, TYPE_META } from "@/components/ui/finance";
import { Menu } from "@/components/ui/menu";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { PeriodPicker } from "@/components/app/period-picker";
import { ChoiceSheet, TypeSheet, type Choice } from "@/components/transactions/filter-sheets";
import { ImportSheet } from "@/components/transactions/import-sheet";
import { RecurringSheet } from "@/components/transactions/recurring-sheet";
import { TransactionDetail } from "@/components/transactions/transaction-detail";
import { TransactionForm } from "@/components/transactions/transaction-form";

type FilterKind = "type" | "account" | "category" | "merchant";
type ListItem = { kind: "day"; day: DayGroup } | { kind: "tx"; tx: Transaction; splitParts: number };

export default function TransactionsPage() {
  const { ready, view } = useLedgerView();
  const { data } = useLedger();
  if (!ready || !view) return <ListSkeleton />;
  return <TransactionsScreen transactions={data.transactions} accounts={data.accounts} recurring={data.recurring} goals={data.goals} shares={[...new Set(data.budgets.filter((budget) => budget.active).flatMap((budget) => budget.allocations.map((share) => share.name)))]} periodLabel={view.period.label} start={view.period.start} end={view.period.end} />;
}

interface ScreenProps {
  transactions: Transaction[];
  accounts: Account[];
  recurring: RecurringSeries[];
  goals: Goal[];
  shares: string[];
  periodLabel: string;
  start: string;
  end: string;
}

function TransactionsScreen({ transactions, accounts, recurring, goals, shares, periodLabel, start, end }: ScreenProps) {
  const [filters, setFilters] = useState<TransactionFilters>(NO_FILTERS);
  const [sheet, setSheet] = useState<FilterKind | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [recurringOpen, setRecurringOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [categoriseOpen, setCategoriseOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const today = todayKey();
  const filteredNow = isFiltered(filters);

  const activeAccounts = accounts.filter((account) => !account.archived);
  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));

  const inPeriod = useMemo(() => transactions.filter((tx) => tx.date >= start && tx.date <= end), [transactions, start, end]);
  const filtered = useMemo(() => filterTransactions(inPeriod, filters, accounts), [inPeriod, filters, accounts]);
  const days = useMemo(() => groupByDay(filtered), [filtered]);
  const totals = useMemo(() => flowTotals(filtered), [filtered]);
  const items = useMemo<ListItem[]>(() => {
    const parts = new Map<string, number>();
    for (const tx of inPeriod) if (tx.parentId) parts.set(tx.parentId, (parts.get(tx.parentId) ?? 0) + 1);
    return days.flatMap((day) => [{ kind: "day", day } as ListItem, ...day.items.map((tx) => ({ kind: "tx", tx, splitParts: parts.get(tx.id) ?? 0 }) as ListItem)]);
  }, [days, inPeriod]);

  const merchants = useMemo(() => merchantOptions(inPeriod), [inPeriod]);

  /* The list is virtualised against the window scroll, so long ledgers stay smooth. */
  const listRef = useRef<HTMLDivElement>(null);
  const [scrollMargin, setScrollMargin] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const element = listRef.current;
      if (element) setScrollMargin(element.getBoundingClientRect().top + window.scrollY);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [items.length > 0]);
  const virtualizer = useWindowVirtualizer({ count: items.length, estimateSize: (index) => (items[index]?.kind === "day" ? 40 : 70), overscan: 8, scrollMargin });

  const set = (patch: Partial<TransactionFilters>) => setFilters((current) => ({ ...current, ...patch }));
  const clearFilters = () => setFilters(NO_FILTERS);

  const chip = "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-sm whitespace-nowrap transition-colors";
  const chipIdle = "border-line bg-surface text-fg-2 hover:border-line-strong hover:text-fg";
  const chipActive = "border-lime-line bg-lime/10 text-lime";

  function toggleSelect(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function exitSelect() {
    setSelectMode(false);
    setSelected(new Set());
  }

  function exportRows(rows: Transaction[], suffix: string) {
    downloadText(`artha-transactions-${suffix}-${today}.csv`, transactionsToCsv(rows, accounts), "text/csv");
    toast(`Exported ${rows.length} ${rows.length === 1 ? "entry" : "entries"}`, { body: "Saved as a CSV file on this device.", tone: "info" });
  }

  async function categorise(categoryId: string, subcategoryId: string | null) {
    const ids = [...selected].filter((id) => {
      const tx = transactions.find((item) => item.id === id);
      return tx && CATEGORISED_TYPES.has(tx.type);
    });
    setBusy(true);
    try {
      let changed = 0;
      for (const id of ids) {
        const result = await updateTransaction(id, { categoryId, subcategoryId });
        if (result.ok) changed += 1;
      }
      toast(`${changed} ${changed === 1 ? "entry" : "entries"} categorised`, { tone: "info" });
      exitSelect();
    } catch {
      toast("The entries could not be updated", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function removeSelected() {
    setBusy(true);
    try {
      const count = await bulkDeleteTransactions([...selected]);
      toast(`${count} ${count === 1 ? "entry" : "entries"} deleted`, { body: "Your account balances are recalculated.", tone: "info" });
      setConfirmDelete(false);
      exitSelect();
    } catch {
      toast("The entries could not be deleted", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  const accountChoices: Choice[] = activeAccounts.map((account) => ({
    value: account.id,
    label: account.name,
    sub: accountTypeLabel(account.type),
    icon: (
      <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface-2 text-fg-2">{(() => {
        const Icon = ACCOUNT_TYPE_META[account.type].icon;
        return <Icon className="h-4 w-4" aria-hidden />;
      })()}</span>
    )
  }));
  const categoryChoices: Choice[] = CATEGORIES.map((category) => ({ value: category.id, label: category.label, sub: category.kind === "expense" ? "Expense" : "Income", icon: <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface-2 text-fg-2">{categoryIconFor(category.id)}</span> }));
  const merchantChoices: Choice[] = merchants.map((item) => ({ value: item.merchant.toLowerCase(), label: item.merchant, sub: `${item.count} ${item.count === 1 ? "entry" : "entries"}` }));
  const merchantLabel = filters.merchant ? (merchants.find((item) => item.merchant.toLowerCase() === filters.merchant)?.merchant ?? filters.merchant) : "";

  const selectedRows = transactions.filter((tx) => selected.has(tx.id));
  const virtualRows = virtualizer.getVirtualItems();

  return (
    <div className="flex flex-col gap-4">
      <h1 className="sr-only">Transactions</h1>
      <PeriodPicker />

      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <SearchInput aria-label="Search entries" placeholder="Search entries, merchants, amounts" value={filters.query} onChange={(event) => set({ query: event.target.value })} className="flex-1" />
          <Menu
            label="More actions"
            items={[
              { label: "Import a statement", icon: <Upload className="h-4 w-4" aria-hidden />, onSelect: () => setImportOpen(true) },
              { label: "Export as CSV", icon: <Download className="h-4 w-4" aria-hidden />, onSelect: () => exportRows(filtered.filter((tx) => !tx.parentId), "list") },
              { label: "Export as JSON", icon: <FileJson className="h-4 w-4" aria-hidden />, onSelect: () => downloadJson(`artha-transactions-${today}.json`, transactionsToJson(filtered.filter((tx) => !tx.parentId), accounts)) },
              { label: "Repeating entries", icon: <Repeat2 className="h-4 w-4" aria-hidden />, onSelect: () => setRecurringOpen(true) },
              { label: selectMode ? "Finish selecting" : "Select entries", icon: <CheckSquare className="h-4 w-4" aria-hidden />, onSelect: () => (selectMode ? exitSelect() : setSelectMode(true)) }
            ]}
          />
        </div>

        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:px-0" role="group" aria-label="Filters">
          <button type="button" className={cn(chip, filters.types.length ? chipActive : chipIdle)} onClick={() => setSheet("type")}>
            {filters.types.length ? `${TYPE_META[filters.types[0] ?? "expense"].label}${filters.types.length > 1 ? ` +${filters.types.length - 1}` : ""}` : "All types"}
          </button>
          <button type="button" className={cn(chip, filters.accountId ? chipActive : chipIdle)} onClick={() => setSheet("account")}>
            {filters.accountId ? (accountNames.get(filters.accountId) ?? "Account") : "All accounts"}
          </button>
          <button type="button" className={cn(chip, filters.categoryId ? chipActive : chipIdle)} onClick={() => setSheet("category")}>
            {filters.categoryId ? (categoryById(filters.categoryId)?.label ?? "Category") : "All categories"}
          </button>
          <button type="button" className={cn(chip, filters.merchant ? chipActive : chipIdle)} onClick={() => setSheet("merchant")}>
            {filters.merchant ? merchantLabel : "All merchants"}
          </button>
          {filteredNow ? (
            <button type="button" className={cn(chip, "border-transparent text-fg-3 hover:text-fg")} onClick={clearFilters}>
              <X className="h-3.5 w-3.5" aria-hidden /> Clear
            </button>
          ) : null}
        </div>
      </div>

      {selectMode ? (
        <div className="sticky top-14 z-20 -mx-4 flex items-center gap-1 border-y border-line bg-bg px-4 py-2 lg:top-0 lg:mx-0 lg:rounded-2xl lg:border lg:px-3" role="toolbar" aria-label="Selected entries">
          <span className="mr-auto px-1 text-sm font-medium text-fg">{selected.size} selected</span>
          <IconButton label="Categorise" disabled={selected.size === 0} onClick={() => setCategoriseOpen(true)}>
            <Tags className="h-[18px] w-[18px]" aria-hidden />
          </IconButton>
          <IconButton label="Export selected" disabled={selected.size === 0} onClick={() => exportRows(selectedRows.filter((tx) => !tx.parentId), "selected")}>
            <Download className="h-[18px] w-[18px]" aria-hidden />
          </IconButton>
          <IconButton label="Delete selected" disabled={selected.size === 0} className="text-negative hover:bg-negative/10" onClick={() => setConfirmDelete(true)}>
            <Trash2 className="h-[18px] w-[18px]" aria-hidden />
          </IconButton>
          <IconButton label="Cancel selection" onClick={exitSelect}>
            <X className="h-[18px] w-[18px]" aria-hidden />
          </IconButton>
        </div>
      ) : null}

      {items.length > 0 ? (
        <>
          <p className="text-xs text-fg-3" aria-live="polite">
            {periodLabel} · {totals.count} {totals.count === 1 ? "entry" : "entries"}
            {totals.inMinor ? ` · ${formatMoney(totals.inMinor, "INR", { hideDecimals: true })} in` : ""}
            {totals.outMinor ? ` · ${formatMoney(totals.outMinor, "INR", { hideDecimals: true })} out` : ""}
          </p>
          <div className="overflow-hidden rounded-2xl border border-line bg-surface">
            <div ref={listRef} className="relative" style={{ height: virtualizer.getTotalSize() }}>
              {virtualRows.map((virtualRow) => {
                const item = items[virtualRow.index];
                if (!item) return null;
                return (
                  <div
                    key={virtualRow.index}
                    data-index={virtualRow.index}
                    ref={virtualizer.measureElement}
                    className="absolute left-0 top-0 w-full"
                    style={{ transform: `translateY(${virtualRow.start - virtualizer.options.scrollMargin}px)` }}
                  >
                    {item.kind === "day" ? (
                      <div className="flex h-10 items-center justify-between gap-3 border-b border-line bg-surface-2/60 px-4 text-xs">
                        <span className="font-medium text-fg-2">{relativeDateLabel(item.day.date, today)}</span>
                        <span className="tnum text-fg-3">
                          {item.day.inMinor ? <span className="text-positive">+{formatMoney(item.day.inMinor, "INR", { hideDecimals: true })}</span> : null}
                          {item.day.inMinor && item.day.outMinor ? " · " : ""}
                          {item.day.outMinor ? <span>−{formatMoney(item.day.outMinor, "INR", { hideDecimals: true })}</span> : null}
                        </span>
                      </div>
                    ) : (
                      <EntryRow tx={item.tx} splitParts={item.splitParts} accountName={accountNames.get(item.tx.accountId) ?? "Account"} selectMode={selectMode} selected={selected.has(item.tx.id)} onOpen={() => setDetailId(item.tx.id)} onToggle={() => toggleSelect(item.tx.id)} />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      ) : activeAccounts.length === 0 ? (
        <EmptyState
          icon={<ReceiptText className="h-6 w-6" aria-hidden />}
          title="Add an account to start your ledger"
          body="Entries belong to an account: a bank account, a card, cash or a wallet."
          action={
            <Link href="/app/accounts">
              <Button variant="primary">Add an account</Button>
            </Link>
          }
        />
      ) : filteredNow ? (
        <EmptyState
          icon={<ReceiptText className="h-6 w-6" aria-hidden />}
          title="No entries match"
          body={`Nothing in ${periodLabel} matches these filters.`}
          action={
            <Button onClick={clearFilters} icon={<X className="h-4 w-4" aria-hidden />}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <EmptyState
          icon={<ReceiptText className="h-6 w-6" aria-hidden />}
          title={`No entries in ${periodLabel}`}
          body="Add one by hand, or import a statement from your bank."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => useAppStore.getState().openEntry()}>
                Add an entry
              </Button>
              <Button icon={<Upload className="h-4 w-4" aria-hidden />} onClick={() => setImportOpen(true)}>
                Import
              </Button>
            </div>
          }
        />
      )}

      <TransactionDetail txId={detailId} onClose={() => setDetailId(null)} onEdit={(tx) => { setDetailId(null); setEditing(tx); }} />

      <Sheet open={editing !== null} onClose={() => setEditing(null)} title="Edit entry" size="lg">
        {editing ? (
          <TransactionForm
            accounts={accounts}
            goals={goals}
            shares={shares}
            initial={editing}
            submitLabel="Save changes"
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              toast("Entry updated", { body: "Your balances and reports now use the new details.", tone: "info" });
            }}
          />
        ) : null}
      </Sheet>

      <ImportSheet open={importOpen} onClose={() => setImportOpen(false)} accounts={accounts} />
      <RecurringSheet open={recurringOpen} onClose={() => setRecurringOpen(false)} series={recurring} onAdd={() => { setRecurringOpen(false); useAppStore.getState().openEntry(); }} />

      <TypeSheet open={sheet === "type"} onClose={() => setSheet(null)} value={filters.types} onChange={(types) => set({ types })} />
      <ChoiceSheet open={sheet === "account"} onClose={() => setSheet(null)} title="Account" allLabel="All accounts" options={accountChoices} value={filters.accountId} onPick={(value) => set({ accountId: value })} />
      <ChoiceSheet open={sheet === "category"} onClose={() => setSheet(null)} title="Category" allLabel="All categories" options={categoryChoices} value={filters.categoryId} onPick={(value) => set({ categoryId: value })} />
      <ChoiceSheet open={sheet === "merchant"} onClose={() => setSheet(null)} title="Merchant" allLabel="All merchants" options={merchantChoices} value={filters.merchant} onPick={(value) => set({ merchant: value })} />

      <CategoryPicker open={categoriseOpen} onClose={() => setCategoriseOpen(false)} kind="expense" categoryId={null} subcategoryId={null} onPick={(categoryId, subcategoryId) => void categorise(categoryId, subcategoryId)} />

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${selected.size} ${selected.size === 1 ? "entry" : "entries"}?`}
        message="They are removed from your ledger and your account balances are recalculated. This cannot be undone."
        confirmLabel="Delete"
        tone="danger"
        loading={busy}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => void removeSelected()}
      />
    </div>
  );
}

interface EntryRowProps {
  tx: Transaction;
  splitParts: number;
  accountName: string;
  selectMode: boolean;
  selected: boolean;
  onOpen: () => void;
  onToggle: () => void;
}

function EntryRow({ tx, splitParts, accountName, selectMode, selected, onOpen, onToggle }: EntryRowProps) {
  const Icon = TYPE_META[tx.type].icon;
  const way = tx.type === "adjustment" ? (tx.direction ?? "neutral") : TYPE_META[tx.type].direction;
  const summary = CATEGORISED_TYPES.has(tx.type) ? categoryText(tx.categoryId, tx.subcategoryId) : TYPE_META[tx.type].label;
  const title = tx.description || tx.merchant || summary;

  return (
    <button
      type="button"
      onClick={selectMode ? onToggle : onOpen}
      aria-pressed={selectMode ? selected : undefined}
      className={cn("flex w-full cursor-pointer items-center gap-3 border-b border-line px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-surface-2", selected && "bg-lime/5")}
    >
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border", selected ? "border-lime bg-lime text-ink" : "border-line bg-surface-2 text-fg-2")}>
        {selectMode && selected ? <CheckSquare className="h-4 w-4" aria-hidden /> : tx.categoryId ? categoryIconFor(tx.categoryId) : <Icon className="h-4 w-4" aria-hidden />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-medium text-fg">{title}</span>
          {tx.source === "demo" ? <Pill className="shrink-0">Sample</Pill> : null}
        </span>
        <span className="block truncate text-xs text-fg-3">
          {summary} · {accountName}
          {splitParts ? ` · Split into ${splitParts}` : ""}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className={cn("tnum block text-sm font-semibold", way === "in" ? "text-positive" : way === "out" ? "text-fg" : "text-fg-2")}>{amountText(tx.amountMinor, tx.currency, tx.type, tx.direction)}</span>
        {way === "neutral" ? <span className="block text-xs text-fg-3">{TYPE_META[tx.type].short}</span> : null}
      </span>
    </button>
  );
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-9 w-full max-w-xl" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-8 w-full" />
      <Card className="flex flex-col gap-5">
        {Array.from({ length: 7 }, (_, index) => (
          <div key={index} className="flex items-center gap-3">
            <Skeleton className="h-10 w-10 rounded-xl" />
            <div className="flex-1">
              <Skeleton className="h-3.5 w-1/2" />
              <Skeleton className="mt-2 h-3 w-1/3" />
            </div>
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </Card>
    </div>
  );
}
