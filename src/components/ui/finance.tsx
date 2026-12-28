"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  Briefcase,
  Car,
  CircleDashed,
  Clapperboard,
  CreditCard,
  Gem,
  GraduationCap,
  HandCoins,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  Lock,
  type LucideIcon,
  PawPrint,
  Plane,
  Receipt,
  RotateCcw,
  Scale,
  Scissors,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Target,
  TrendingUp,
  Users,
  Utensils,
  Wallet,
  Zap
} from "lucide-react";
import { CATEGORIES, categoryById, categoryLabels, subcategoryById } from "@/config/categories";
import { CATEGORISED_TYPES, TWO_ACCOUNT_TYPES } from "@/lib/app/entry";
import type { Account, AccountType, CurrencyCode, TxType } from "@/types/finance";
import { formatMoney } from "@/lib/finance/money";
import { cn } from "@/lib/utils/misc";
import { IconTile, Row } from "./card";
import { Sheet } from "./sheet";

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Briefcase,
  Car,
  Clapperboard,
  GraduationCap,
  HandCoins,
  HeartPulse,
  Home,
  Laptop,
  PawPrint,
  Plane,
  Receipt,
  Scissors,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Users,
  Utensils,
  Zap
};

export function CategoryIcon({ icon, className }: { icon: string; className?: string }) {
  const Icon = CATEGORY_ICONS[icon] ?? CircleDashed;
  return <Icon className={className} aria-hidden />;
}

export type MoneyDirection = "in" | "out" | "neutral";

export const TYPE_META: Record<TxType, { label: string; short: string; icon: LucideIcon; direction: MoneyDirection }> = {
  expense: { label: "Expense", short: "Spent", icon: ArrowUpRight, direction: "out" },
  income: { label: "Income", short: "Received", icon: ArrowDownLeft, direction: "in" },
  transfer: { label: "Transfer", short: "Moved", icon: ArrowLeftRight, direction: "neutral" },
  refund: { label: "Refund", short: "Refund", icon: RotateCcw, direction: "in" },
  reimbursement: { label: "Reimbursement", short: "Paid back", icon: HandCoins, direction: "in" },
  loan_disbursement: { label: "Loan received", short: "Loan received", icon: Banknote, direction: "in" },
  loan_repayment: { label: "Loan repayment", short: "Repaid", icon: Landmark, direction: "out" },
  goal_contribution: { label: "Goal contribution", short: "Saved", icon: Target, direction: "out" },
  goal_withdrawal: { label: "Goal withdrawal", short: "Withdrew", icon: Target, direction: "in" },
  adjustment: { label: "Adjustment", short: "Adjusted", icon: SlidersHorizontal, direction: "neutral" }
};

export { CATEGORISED_TYPES, TWO_ACCOUNT_TYPES };

export const ACCOUNT_TYPE_META: Record<AccountType, { label: string; icon: LucideIcon }> = {
  cash: { label: "Cash", icon: Wallet },
  savings: { label: "Savings account", icon: Landmark },
  current: { label: "Current account", icon: Landmark },
  credit_card: { label: "Credit card", icon: CreditCard },
  wallet: { label: "Wallet", icon: Smartphone },
  investment: { label: "Investment", icon: TrendingUp },
  fixed_deposit: { label: "Fixed deposit", icon: Lock },
  loan: { label: "Loan", icon: HandCoins },
  other_asset: { label: "Other asset", icon: Gem },
  liability: { label: "Other liability", icon: Scale }
};

export function accountTypeLabel(type: AccountType): string {
  return ACCOUNT_TYPE_META[type].label;
}

/** "Food › Eating out", or "Uncategorised". */
export function categoryText(categoryId: string | null | undefined, subcategoryId: string | null | undefined): string {
  if (!categoryId) return "Uncategorised";
  const labels = categoryLabels(categoryId ?? null, subcategoryId ?? null);
  return labels.subcategory ? `${labels.category} › ${labels.subcategory}` : labels.category;
}

export function categoryIconFor(categoryId: string | null | undefined): ReactNode {
  return <CategoryIcon icon={categoryById(categoryId)?.icon ?? "CircleDashed"} className="h-5 w-5" />;
}

/** Signed amount as seen from the transaction's main account. */
export function signedMinor(amountMinor: number, type: TxType, direction: "in" | "out" | null): number {
  const sign = type === "adjustment" ? (direction === "in" ? 1 : -1) : TYPE_META[type].direction === "in" ? 1 : TYPE_META[type].direction === "out" ? -1 : 1;
  return sign * amountMinor;
}

/** Amount text with the sign that matches how the money moved. */
export function amountText(amountMinor: number, currency: CurrencyCode, type: TxType, direction: "in" | "out" | null, opts: { sign?: boolean; hideDecimals?: boolean } = {}): string {
  const way = type === "adjustment" ? (direction === "in" ? "in" : "out") : TYPE_META[type].direction;
  if (way === "neutral") return formatMoney(amountMinor, currency, { hideDecimals: opts.hideDecimals });
  if (way === "out") return `−${formatMoney(amountMinor, currency, { hideDecimals: opts.hideDecimals })}`;
  return `+${formatMoney(amountMinor, currency, { hideDecimals: opts.hideDecimals })}`;
}

/* ------------------------------------------------------------------ */
/* Pickers                                                             */
/* ------------------------------------------------------------------ */

interface CategoryPickerProps {
  open: boolean;
  onClose: () => void;
  /** Restrict to one kind of category; `undefined` shows both. */
  kind?: "expense" | "income";
  categoryId: string | null;
  subcategoryId: string | null;
  onPick: (categoryId: string, subcategoryId: string | null) => void;
}

/** Two-step chooser: a category, then one of its subcategories (or the whole category). */
export function CategoryPicker({ open, onClose, kind, categoryId, subcategoryId, onPick }: CategoryPickerProps) {
  const [parent, setParent] = useState<string | null>(null);
  useEffect(() => {
    if (open) setParent(categoryId);
  }, [open, categoryId]);

  const parents = CATEGORIES.filter((category) => !kind || category.kind === kind);
  const current = categoryById(parent);

  return (
    <Sheet open={open} onClose={onClose} title={current ? current.label : "Category"} description={current ? "Pick a subcategory, or use the whole category." : "Where did this go?"}>
      {current ? (
        <div className="flex flex-col">
          <button
            type="button"
            onClick={() => {
              onPick(current.id, null);
              onClose();
            }}
            className={cn(
              "flex w-full cursor-pointer items-center gap-3 rounded-xl border px-3 py-3 text-left text-sm font-medium transition-colors",
              categoryId === current.id && !subcategoryId ? "border-lime-line bg-lime/10 text-fg" : "border-line bg-bg-2 text-fg-2 hover:border-line-strong"
            )}
          >
            <IconTile className="h-8 w-8 rounded-lg" tone="lime">
              <CategoryIcon icon={current.icon} className="h-4 w-4" />
            </IconTile>
            All of {current.label}
          </button>
          <div className="mt-3 overflow-hidden rounded-2xl border border-line">
            {current.subcategories.map((sub) => {
              const active = categoryId === current.id && subcategoryId === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => {
                    onPick(current.id, sub.id);
                    onClose();
                  }}
                  aria-pressed={active}
                  className={cn(
                    "flex w-full cursor-pointer items-center justify-between border-b border-line px-4 py-3 text-left text-sm transition-colors last:border-b-0",
                    active ? "bg-surface-2 text-lime" : "text-fg hover:bg-surface-2"
                  )}
                >
                  {sub.label}
                  {active ? <span className="text-xs font-medium">Selected</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2" role="listbox" aria-label="Categories">
          {parents.map((category) => {
            const active = category.id === categoryId;
            const Icon = CATEGORY_ICONS[category.icon] ?? CircleDashed;
            return (
              <button
                key={category.id}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => setParent(category.id)}
                className={cn(
                  "flex cursor-pointer flex-col items-center gap-2 rounded-2xl border px-2 py-4 text-center transition-colors",
                  active ? "border-lime-line bg-lime/10" : "border-line bg-bg-2 hover:border-line-strong"
                )}
              >
                <span className={cn("flex h-10 w-10 items-center justify-center rounded-xl border", active ? "border-lime-line text-lime" : "border-line text-fg-2")}>
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="text-xs leading-tight font-medium text-fg">{category.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </Sheet>
  );
}

interface AccountPickerProps {
  open: boolean;
  onClose: () => void;
  accounts: Account[];
  value: string | null;
  onPick: (accountId: string) => void;
  title?: string;
  /** Live balances per account id, shown when supplied. */
  balances?: Map<string, number>;
  /** Only offer these account types. */
  types?: AccountType[];
}

export function AccountPicker({ open, onClose, accounts, value, onPick, title = "Account", balances, types }: AccountPickerProps) {
  const usable = accounts.filter((account) => !account.archived && (!types || types.includes(account.type)));
  const assets = usable.filter((account) => account.type !== "credit_card" && account.type !== "loan" && account.type !== "liability");
  const liabilities = usable.filter((account) => !assets.includes(account));

  const group = (label: string, list: Account[]) =>
    list.length ? (
      <div className="mb-3">
        <p className="mono-label mb-1.5 px-1">{label}</p>
        <div className="overflow-hidden rounded-2xl border border-line">
          {list.map((account) => {
            const Icon = ACCOUNT_TYPE_META[account.type].icon;
            const balance = balances?.get(account.id);
            return (
              <Row
                key={account.id}
                interactive
                pressed={account.id === value}
                onClick={() => {
                  onPick(account.id);
                  onClose();
                }}
                className="border-b border-line last:border-b-0 aria-[pressed=true]:bg-lime/10"
                leading={
                  <IconTile className="h-9 w-9 rounded-xl">
                    <Icon className="h-4.5 w-4.5" aria-hidden />
                  </IconTile>
                }
                title={account.name}
                sub={accountTypeLabel(account.type)}
                trailing={balance !== undefined ? <span className="tnum text-sm font-medium text-fg-2">{formatMoney(balance, account.currency)}</span> : account.id === value ? <span className="text-xs font-medium text-lime">Selected</span> : null}
              />
            );
          })}
        </div>
      </div>
    ) : null;

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      {assets.length || liabilities.length ? (
        <>
          {group("Assets", assets)}
          {group("Money you owe", liabilities)}
        </>
      ) : (
        <p className="text-sm text-fg-3">No account of this kind exists yet.</p>
      )}
    </Sheet>
  );
}

export function subcategoryName(subcategoryId: string | null | undefined): string | null {
  return subcategoryId ? (subcategoryById(subcategoryId)?.sub.label ?? null) : null;
}
