/**
 * Companion queries: plain-language questions answered from the ledger.
 *
 * Every answer is computed with the same engines the dashboards use, so the
 * companion cannot invent balances or transactions. If a question does not
 * match, the interpreter returns null and the companion says so instead of
 * guessing. The optional on-device model only rephrases what these functions
 * already computed.
 */
import { CATEGORIES } from "@/config/categories";
import { affordOneTime } from "@/lib/finance/simulator";
import { formatMoney, formatPercent } from "@/lib/finance/money";
import { monthLabel, monthKeyOf, addMonths } from "@/lib/utils/date";
import { availableToSpend, type LedgerView } from "@/lib/app/selectors";
import type { CurrencyCode } from "@/types/finance";

export interface CompanionFact {
  label: string;
  value: string;
}

export interface CompanionAnswer {
  /** Short spoken answer, safe to read aloud. */
  text: string;
  /** Supporting figures shown as chips under the answer. */
  facts: CompanionFact[];
  /** Where the numbers came from. */
  source: string;
}

/** Finds a category or subcategory mentioned in the question. */
function findCategory(text: string): { categoryId: string; subcategoryId: string | null; label: string } | null {
  const lower = ` ${text.toLowerCase()} `;
  for (const category of CATEGORIES) {
    for (const sub of category.subcategories) {
      if (lower.includes(` ${sub.label.toLowerCase()}`) || lower.includes(` ${sub.id.replace(/_/g, " ")} `)) {
        return { categoryId: category.id, subcategoryId: sub.id, label: `${category.label} › ${sub.label}` };
      }
    }
  }
  for (const category of CATEGORIES) {
    if (lower.includes(` ${category.label.toLowerCase()}`) || lower.includes(` ${category.id.replace(/_/g, " ")} `)) {
      return { categoryId: category.id, subcategoryId: null, label: category.label };
    }
  }
  return null;
}

function firstAmount(text: string): number | null {
  const match = /(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|lakh|lakhs|crore|cr)?/i.exec(text);
  if (!match) return null;
  const base = Number(match[1]!.replace(/,/g, ""));
  const mult = ({ k: 1e3, lakh: 1e5, lakhs: 1e5, crore: 1e7, cr: 1e7 } as Record<string, number>)[match[2]?.toLowerCase() ?? ""] ?? 1;
  return Math.round(base * mult * 100);
}

const pct = (value: number | null): string => (value === null ? "—" : formatPercent(value, true));

export function interpretQuery(text: string, view: LedgerView, today: string): CompanionAnswer | null {
  const lower = text.toLowerCase().trim();
  const currency: CurrencyCode = "INR";
  const money = (minor: number) => formatMoney(minor, currency, { hideDecimals: true });

  // Net worth
  if (/(net ?worth|what am i worth|total wealth)/.test(lower)) {
    return {
      text: `Your net worth is ${money(view.netWorth.netWorthMinor)} — ${money(view.netWorth.assetsMinor)} owned and ${money(view.netWorth.liabilitiesMinor)} owed.`,
      facts: [
        { label: "Assets", value: money(view.netWorth.assetsMinor) },
        { label: "Liabilities", value: money(view.netWorth.liabilitiesMinor) },
        { label: "Liquid", value: money(view.netWorth.liquidMinor) }
      ],
      source: "Net worth, from every account and valuation"
    };
  }

  // How much do I have / available
  if (/(how much (money )?do i have|available|what.s in my accounts?|money do i have left|until payday)/.test(lower)) {
    const spendable = availableToSpend(view);
    return {
      text: `You have ${money(view.netWorth.liquidMinor)} across your accounts. After ${money(spendable.reserved)} for bills due in the next 30 days, ${money(spendable.minor)} is free to spend.`,
      facts: [
        { label: "Liquid", value: money(view.netWorth.liquidMinor) },
        { label: "Bills, next 30 days", value: money(spendable.reserved) },
        { label: "Free to spend", value: money(spendable.minor) }
      ],
      source: "Account balances minus upcoming bills"
    };
  }

  // Can I afford X
  if (/(can i afford|should i buy|afford to buy)/.test(lower)) {
    const price = firstAmount(text);
    if (price === null) {
      return { text: "How much is it? Tell me the price and I will check what you have.", facts: [], source: "Waiting for the price" };
    }
    const liquid = view.netWorth.liquidMinor;
    const result = affordOneTime(price, liquid, 0, 0);
    return {
      text: result.affordableNow
        ? `Yes — ${money(price)} leaves you with ${money(result.leftAfterMinor)} across your accounts. Bills due soon are not taken out of that, so keep a buffer.`
        : `Not from your balance alone: ${money(price)} against ${money(liquid)} available would leave ${money(result.leftAfterMinor)}. Upcoming bills are shown beside this, not subtracted from it.`,
      facts: [
        { label: "Price", value: money(price) },
        { label: "Available", value: money(liquid) },
        { label: "Bills, next 30 days", value: money(view.bills.nextPaymentsMinor) }
      ],
      source: "Your liquid balance; upcoming bills shown beside it"
    };
  }

  // Savings
  if (/(how much did i save|my savings|savings rate|did i save)/.test(lower)) {
    if (/last month/.test(lower)) {
      const previous = view.report.previousTotals;
      return {
        text: `Last month you kept ${money(previous.savingsMinor)} of what came in${previous.savingsRate !== null ? ` — a savings rate of ${pct(previous.savingsRate)}` : ""}.`,
        facts: [
          { label: "Received", value: money(previous.incomeMinor) },
          { label: "Spent", value: money(previous.expenseMinor) },
          { label: "Saved", value: money(previous.savingsMinor) }
        ],
        source: `${monthLabel(addMonths(monthKeyOf(today), -1))}, from your entries`
      };
    }
    const totals = view.report.totals;
    return {
      text: `This month you have kept ${money(totals.savingsMinor)} of what came in${totals.savingsRate !== null ? ` — a savings rate of ${pct(totals.savingsRate)}` : ""}.`,
      facts: [
        { label: "Received", value: money(totals.incomeMinor) },
        { label: "Spent", value: money(totals.expenseMinor) },
        { label: "Saved", value: money(totals.savingsMinor) }
      ],
      source: "This month, from your entries"
    };
  }

  // Which category increased the most
  if (/(which category|what.*(increased|grew|went up)|biggest increase)/.test(lower)) {
    const grown = [...view.report.categories].sort((a, b) => (b.change ?? -1) - (a.change ?? -1))[0];
    if (!grown || grown.change === null || grown.change <= 0) {
      return { text: "Nothing grew compared with the month before — spending is flat or lower everywhere.", facts: [], source: "This month against last month" };
    }
    return {
      text: `${grown.label} is up the most: ${money(grown.amountMinor)} against ${money(grown.previousMinor)} the month before, a rise of ${pct(grown.change)}.`,
      facts: [
        { label: grown.label, value: money(grown.amountMinor) },
        { label: "Month before", value: money(grown.previousMinor) },
        { label: "Change", value: `+${pct(grown.change)}` }
      ],
      source: "Category spending, this month against last"
    };
  }

  // Compare this month with X
  if (/compare/.test(lower)) {
    const totals = view.report.totals;
    const previous = view.report.previousTotals;
    const delta = previous.expenseMinor > 0 ? (totals.expenseMinor - previous.expenseMinor) / previous.expenseMinor : null;
    return {
      text: `This month you spent ${money(totals.expenseMinor)} against ${money(previous.expenseMinor)} the month before${delta !== null ? ` — ${delta > 0 ? "more" : "less"}, by ${pct(Math.abs(delta))}` : ""}.`,
      facts: [
        { label: "Spent now", value: money(totals.expenseMinor) },
        { label: "Spent before", value: money(previous.expenseMinor) },
        { label: "Received before", value: money(previous.incomeMinor) }
      ],
      source: "Month against the month before it"
    };
  }

  // Biggest expense
  if (/(biggest|largest).*(expense|spend|purchase|thing)/.test(lower)) {
    const largest = view.report.totals.largestExpense;
    if (!largest) return { text: "No expenses recorded in this period yet.", facts: [], source: "This month" };
    return {
      text: `Your biggest expense this month is ${money(largest.amountMinor)} — ${largest.tx.description || "an entry"} on ${largest.tx.date}.`,
      facts: [
        { label: "Amount", value: money(largest.amountMinor) },
        { label: "Date", value: largest.tx.date },
        { label: "Category", value: largest.categoryId ?? "Uncategorised" }
      ],
      source: "Your largest single entry this month"
    };
  }

  // Income
  if (/(how much did i (earn|receive|make)|my income|did i earn)/.test(lower)) {
    const previous = /last month/.test(lower);
    const totals = previous ? view.report.previousTotals : view.report.totals;
    return {
      text: `You received ${money(totals.incomeMinor)} ${previous ? "last month" : "this month"}.`,
      facts: [
        { label: "Received", value: money(totals.incomeMinor) },
        { label: "Spent", value: money(totals.expenseMinor) },
        { label: "Refunds", value: money(totals.refundsMinor) }
      ],
      source: previous ? "Last month" : "This month, from your entries"
    };
  }

  // Owe
  if (/(how much do i owe|my debts?|liabilit)/.test(lower)) {
    return {
      text: `You owe ${money(view.netWorth.liabilitiesMinor)} in total.`,
      facts: [
        { label: "Owed", value: money(view.netWorth.liabilitiesMinor) },
        { label: "Owned", value: money(view.netWorth.assetsMinor) }
      ],
      source: "Every liability account"
    };
  }

  // Bills
  if (/(bills?|due|due soon|upcoming)/.test(lower)) {
    const upcoming = view.bills.upcoming.slice(0, 3).map((entry) => entry.bill.name);
    return {
      text: view.bills.upcoming.length
        ? `${view.bills.upcoming.length} bills fall due in the next 30 days, ${money(view.bills.nextPaymentsMinor)} in all${upcoming.length ? `: ${upcoming.join(", ")}` : ""}.`
        : "Nothing is due in the next 30 days.",
      facts: [
        { label: "Due in 30 days", value: money(view.bills.nextPaymentsMinor) },
        { label: "Per month on average", value: money(view.bills.monthlyCommitmentsMinor) },
        { label: "Overdue", value: String(view.bills.overdue.length) }
      ],
      source: "Your bills and their due dates"
    };
  }

  // Spending, total or by category
  if (/(spend|spent|spending|cost|paid for)/.test(lower)) {
    const category = findCategory(text);
    const previous = /last month/.test(lower);
    const totals = previous ? view.report.previousTotals : view.report.totals;
    if (category) {
      const bucket = view.report.categories.find((entry) => entry.categoryId === category.categoryId);
      const amount = bucket ? bucket.amountMinor : 0;
      return {
        text: `You spent ${money(amount)} on ${category.label} this month.`,
        facts: [
          { label: category.label, value: money(amount) },
          { label: "Month before", value: money(bucket?.previousMinor ?? 0) },
          { label: "Share of spending", value: bucket ? `${Math.round(bucket.share * 100)}%` : "—" }
        ],
        source: "Category spending, this month"
      };
    }
    return {
      text: `You spent ${money(totals.expenseMinor)} ${previous ? "last month" : "this month"}, before ${money(totals.refundsMinor)} came back.`,
      facts: [
        { label: "Spent", value: money(totals.expenseMinor) },
        { label: "Received", value: money(totals.incomeMinor) },
        { label: "Entries", value: String(totals.expenseCount) }
      ],
      source: previous ? "Last month, from your entries" : "This month, from your entries"
    };
  }

  // Budgets
  if (/(budget|over budget|under budget|left to spend)/.test(lower)) {
    const summary = view.budgetSummary;
    if (summary.source === "none") {
      return { text: "You have no budget for this month yet. Set one from Budgets and I can track it for you.", facts: [], source: "No budget set" };
    }
    return {
      text: summary.remainingMinor >= 0 ? `You have ${money(summary.remainingMinor)} left of ${money(summary.limitMinor)} budgeted this month.` : `You are ${money(-summary.remainingMinor)} over your ${money(summary.limitMinor)} budget.`,
      facts: [
        { label: "Spent", value: money(summary.spentMinor) },
        { label: "Limit", value: money(summary.limitMinor) },
        { label: "Used", value: `${Math.round(summary.usedFraction * 100)}%` }
      ],
      source: summary.source === "overall" ? "Your total budget" : "Your category budgets added together"
    };
  }

  // Goals
  if (/(goal|saving for|emergency fund|target)/.test(lower)) {
    if (!view.goals.length) return { text: "You have no goals yet. Create one from Goals and I will track the pace.", facts: [], source: "No goals set" };
    const first = view.goals[0]!;
    return {
      text: `${view.goals.length === 1 ? "Your goal" : `You have ${view.goals.length} goals. The first`}, “${first.goal.name}”, is at ${Math.round(first.progress * 100)}% — ${money(first.savedMinor)} of ${money(first.goal.targetMinor)}.`,
      facts: view.goals.slice(0, 3).map((status) => ({ label: status.goal.name, value: `${Math.round(status.progress * 100)}%` })),
      source: "Your goals and contributions"
    };
  }

  return null;
}

export const SUGGESTED_QUESTIONS = [
  "How much did I spend this month?",
  "How much did I spend on food?",
  "How much did I save last month?",
  "Can I afford ₹15,000?",
  "How much money do I have?",
  "Which category increased the most?",
  "What is my net worth?",
  "What bills are due soon?"
];
