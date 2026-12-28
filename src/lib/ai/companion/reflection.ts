/**
 * End-of-day reflection. Built from today's real entries with fixed rules, in
 * a tone that informs rather than judges.
 */
import { observations, availableToSpend, type LedgerView } from "@/lib/app/selectors";
import { formatMoney } from "@/lib/finance/money";
import type { CurrencyCode } from "@/types/finance";

export interface ReflectionEntry {
  description: string;
  amountMinor: number;
  categoryId: string | null;
  merchant: string | null;
}

export interface Reflection {
  greeting: string;
  /** One or two sentences describing the day, never a verdict. */
  text: string;
  spentMinor: number;
  entries: ReflectionEntry[];
  note: string | null;
}

export function buildReflection(view: LedgerView, today: string, hour: number): Reflection {
  const currency: CurrencyCode = "INR";
  const rows = view.rows.filter((row) => row.tx.date === today);
  const spent = rows.filter((row) => row.flow === "expense").reduce((sum, row) => sum + row.amountMinor, 0);
  const entries: ReflectionEntry[] = rows
    .filter((row) => row.flow === "expense" || row.flow === "income")
    .slice(0, 5)
    .map((row) => ({ description: row.tx.description, amountMinor: row.amountMinor, categoryId: row.categoryId, merchant: row.tx.merchant }));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const spendable = availableToSpend(view);
  const note = observations(view, today)[0]?.title ?? null;

  const text = entries.length
    ? spent > 0
      ? `Today shows ${entries.length} ${entries.length === 1 ? "entry" : "entries"} and ${formatMoney(spent, currency, { hideDecimals: true })} spent. ${spendable.minor > 0 ? `${formatMoney(spendable.minor, currency, { hideDecimals: true })} remains free to spend.` : ""}`
      : `Nothing left your accounts today. ${spendable.minor > 0 ? `${formatMoney(spendable.minor, currency, { hideDecimals: true })} remains free to spend.` : ""}`
    : `Nothing was recorded today. If you spent anything, tell me in plain words — “chai 40” is enough — and I will file it.`;

  return { greeting, text, spentMinor: spent, entries, note };
}
