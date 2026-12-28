"use client";

import { useState } from "react";
import { ArrowLeftRight, Landmark, Plus, Scale, SlidersHorizontal, TrendingUp, Warehouse } from "lucide-react";
import type { Account } from "@/types/finance";
import { useLedger, useSettingsValue } from "@/lib/db/queries";
import { useLedgerView } from "@/lib/app/selectors";
import { accountKind } from "@/lib/finance/ledger";
import { removeAccount, saveAccount } from "@/lib/finance/repos";
import { formatMoney } from "@/lib/finance/money";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { Card, IconTile, Label, Row } from "@/components/ui/card";
import { EmptyState, Skeleton, toast } from "@/components/ui/feedback";
import { ACCOUNT_TYPE_META, accountTypeLabel } from "@/components/ui/finance";
import { Menu, type MenuItem } from "@/components/ui/menu";
import { ConfirmDialog, Sheet } from "@/components/ui/sheet";
import { AccountDetail } from "@/components/accounts/account-detail";
import { AccountForm } from "@/components/accounts/account-form";
import { ReconcileSheet, TransferSheet, ValuationSheet } from "@/components/accounts/account-sheets";

const ASSET_ORDER = ["savings", "current", "cash", "wallet", "fixed_deposit", "investment", "other_asset"];
const OWED_ORDER = ["credit_card", "loan", "liability"];

export default function AccountsPage() {
  const { ready, view } = useLedgerView();
  const { data } = useLedger();
  const { settings } = useSettingsValue();
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<Account | null>(null);
  const [creating, setCreating] = useState(false);
  const [transferFrom, setTransferFrom] = useState<string | null>(null);
  const [reconcile, setReconcile] = useState<Account | null>(null);
  const [valuation, setValuation] = useState<Account | null>(null);
  const [archiving, setArchiving] = useState<Account | null>(null);

  async function restore(account: Account) {
    const result = await saveAccount({ ...account, archived: false });
    if (result.ok) toast(`${account.name} restored`, { body: "It counts in net worth again.", tone: "info" });
    else toast("The account could not be restored", { tone: "error" });
  }

  async function archive(account: Account) {
    const result = await removeAccount(account.id);
    toast(result.archived ? `${account.name} archived` : `${account.name} deleted`, { body: result.archived ? "Its entries stay in your ledger. Restore it any time." : "It had no entries.", tone: "info" });
    setArchiving(null);
  }

  if (!ready || !view) return <AccountsSkeleton />;
  const { accounts, transactions } = data;
  const open = accounts.find((account) => account.id === openId) ?? null;
  const net = view.netWorth;
  const base = settings?.baseCurrency ?? "INR";
  const live = accounts.filter((account) => !account.archived);
  const archived = accounts.filter((account) => account.archived);
  const assets = live.filter((account) => accountKind(account.type) === "asset").sort((a, b) => ASSET_ORDER.indexOf(a.type) - ASSET_ORDER.indexOf(b.type));
  const owed = live.filter((account) => accountKind(account.type) === "liability").sort((a, b) => OWED_ORDER.indexOf(a.type) - OWED_ORDER.indexOf(b.type));

  const menuFor = (account: Account): MenuItem[] => {
    const items: MenuItem[] = [{ label: "Edit", onSelect: () => setEditing(account) }];
    if (!account.archived && accountKind(account.type) === "asset") items.push({ label: "Transfer", icon: <ArrowLeftRight className="h-4 w-4" aria-hidden />, onSelect: () => setTransferFrom(account.id) });
    if (!account.archived) items.push(account.valuationMode === "manual" ? { label: "Record valuation", icon: <TrendingUp className="h-4 w-4" aria-hidden />, onSelect: () => setValuation(account) } : { label: "Check balance", icon: <Scale className="h-4 w-4" aria-hidden />, onSelect: () => setReconcile(account) });
    if (account.archived) items.push({ label: "Restore", icon: <Warehouse className="h-4 w-4" aria-hidden />, onSelect: () => void restore(account) });
    else items.push({ label: "Archive", icon: <SlidersHorizontal className="h-4 w-4" aria-hidden />, danger: true, onSelect: () => setArchiving(account) });
    return items;
  };

  const group = (title: string, list: Account[], hint: string) =>
    list.length ? (
      <section>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-medium text-fg">{title}</h2>
          <span className="text-xs text-fg-3">{hint}</span>
        </div>
        <ul className="overflow-hidden rounded-2xl border border-line bg-surface">
          {list.map((account) => {
            const Icon = ACCOUNT_TYPE_META[account.type].icon;
            const balance = view.balances.get(account.id);
            const isCard = account.type === "credit_card";
            return (
              <li key={account.id} className="flex items-center border-b border-line last:border-b-0">
                <Row
                  className="min-w-0 flex-1"
                  interactive
                  onClick={() => setOpenId(account.id)}
                  leading={
                    <IconTile className="h-11 w-11 rounded-xl">
                      <Icon className="h-5 w-5" aria-hidden />
                    </IconTile>
                  }
                  title={account.name}
                  sub={[accountTypeLabel(account.type), account.institution].filter(Boolean).join(" · ") + (isCard && account.creditLimitMinor ? ` · limit ${formatMoney(account.creditLimitMinor, account.currency, { hideDecimals: true })}` : "")}
                  trailing={
                    balance === undefined ? (
                      <Skeleton className="ml-4 h-4 w-20" />
                    ) : (
                      <div className="ml-4">
                        <div className={cn("tnum text-sm font-semibold", balance < 0 && accountKind(account.type) === "asset" ? "text-negative" : "text-fg")}>{formatMoney(balance, account.currency, { hideDecimals: true })}</div>
                        {account.valuationMode === "manual" ? <div className="text-xs text-fg-3">Latest valuation</div> : null}
                      </div>
                    )
                  }
                />
                <Menu items={menuFor(account)} label={`Actions for ${account.name}`} className="mr-1" />
              </li>
            );
          })}
        </ul>
      </section>
    ) : null;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="sr-only">Accounts</h1>

      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">Accounts</h2>
          <p className="mt-1 text-sm text-fg-3">Balances come from your entries. Nothing is fetched from a bank.</p>
        </div>
        <Button variant="primary" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>
          Add
        </Button>
      </div>

      {accounts.length ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Summary label="Assets" value={formatMoney(net.assetsMinor, base, { hideDecimals: true })} />
          <Summary label="Money you owe" value={formatMoney(net.liabilitiesMinor, base, { hideDecimals: true })} />
          <Summary label="Net worth" value={formatMoney(net.netWorthMinor, base, { hideDecimals: true })} tone="lime" />
        </div>
      ) : null}

      {accounts.length === 0 ? (
        <EmptyState
          icon={<Landmark className="h-6 w-6" aria-hidden />}
          title="Add the account you spend from most"
          body="A salary account, a credit card or the cash in your wallet. You can add more any time."
          action={
            <Button variant="primary" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setCreating(true)}>
              Add an account
            </Button>
          }
        />
      ) : (
        <>
          {group("Your money", assets, "What you own")}
          {group("Money you owe", owed, "A positive balance is the amount owed")}
          {archived.length ? (
            <section>
              <h2 className="mb-2 text-sm font-medium text-fg-3">Archived</h2>
              <ul className="overflow-hidden rounded-2xl border border-line bg-surface">
                {archived.map((account) => {
                  const Icon = ACCOUNT_TYPE_META[account.type].icon;
                  return (
                    <li key={account.id} className="flex items-center border-b border-line last:border-b-0">
                      <Row className="min-w-0 flex-1" interactive onClick={() => setOpenId(account.id)} leading={<IconTile className="h-11 w-11 rounded-xl opacity-60">{<Icon className="h-5 w-5" aria-hidden />}</IconTile>} title={account.name} sub={`${accountTypeLabel(account.type)} · left out of net worth`} />
                      <Menu items={menuFor(account)} label={`Actions for ${account.name}`} className="mr-1" />
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </>
      )}

      <AccountDetail
        account={open}
        accounts={accounts}
        transactions={transactions}
        balanceMinor={open ? (view.balances.get(open.id) ?? null) : null}
        period={{ start: view.period.start, end: view.period.end, label: view.period.label }}
        onClose={() => setOpenId(null)}
        onEdit={(account) => {
          setOpenId(null);
          setEditing(account);
        }}
        onTransfer={(accountId) => {
          setOpenId(null);
          setTransferFrom(accountId);
        }}
        onReconcile={(account) => {
          setOpenId(null);
          setReconcile(account);
        }}
        onValuation={(account) => {
          setOpenId(null);
          setValuation(account);
        }}
      />

      <Sheet open={editing !== null || creating} onClose={() => { setEditing(null); setCreating(false); }} title={editing ? "Edit account" : "Add an account"} size="lg">
        <AccountForm
          key={editing?.id ?? "new"}
          initial={editing}
          onCancel={() => { setEditing(null); setCreating(false); }}
          onSaved={() => { setEditing(null); setCreating(false); }}
        />
      </Sheet>

      <TransferSheet key={`transfer-${transferFrom ?? "none"}`} open={transferFrom !== null} onClose={() => setTransferFrom(null)} accounts={accounts} fromId={transferFrom} />
      <ReconcileSheet key={`reconcile-${reconcile?.id ?? "none"}`} open={reconcile !== null} onClose={() => setReconcile(null)} account={reconcile} ledgerMinor={reconcile ? (view.balances.get(reconcile.id) ?? null) : null} />
      <ValuationSheet open={valuation !== null} onClose={() => setValuation(null)} account={valuation} valuations={valuation ? data.valuations.filter((entry) => entry.accountId === valuation.id) : []} />

      <ConfirmDialog
        open={archiving !== null}
        title={`Archive ${archiving?.name ?? ""}?`}
        message="The account is hidden from Home and left out of net worth. Its entries stay in your ledger, and you can restore it any time. An account with no entries is deleted."
        confirmLabel="Archive"
        tone="danger"
        onClose={() => setArchiving(null)}
        onConfirm={() => archiving && void archive(archiving)}
      />
    </div>
  );
}

function Summary({ label, value, tone }: { label: string; value: string; tone?: "lime" }) {
  return (
    <Card className={cn("p-4", tone === "lime" && "border-lime-line")}>
      <Label className={cn("mb-1", tone === "lime" && "text-lime")}>{label}</Label>
      <p className={cn("display-figure text-2xl", tone === "lime" ? "text-lime" : "text-fg")}>{value}</p>
    </Card>
  );
}

function AccountsSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-9 w-48" />
      <div className="grid gap-3 sm:grid-cols-3">
        <Skeleton className="h-20" />
        <Skeleton className="h-20" />
        <Skeleton className="h-20" />
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}
