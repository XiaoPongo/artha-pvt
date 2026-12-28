"use client";

import { SiteHeader, SiteFooter, CtaRow } from "@/components/marketing/site-chrome";
import { ArrowRight, Check } from "lucide-react";
import Link from "next/link";

const GROUPS = [
  {
    title: "The ledger",
    items: [
      ["Every kind of entry", "Income, expenses, transfers between your own accounts, refunds, reimbursements, loan disbursements and repayments."],
      ["Transfers stay transfers", "Money moved between your accounts never counts as income or spending."],
      ["Splits that always add up", "One supermarket bill split across groceries, household and gifts, with the parts always summing to the whole."],
      ["Repeating entries", "Rent and salaries appear on their day, once, without you re-typing them."],
      ["Duplicate protection", "Entering the same thing twice is caught; you decide whether to keep it anyway."]
    ]
  },
  {
    title: "The plan",
    items: [
      ["Budgets", "Simple limits, zero-based shares or savings-first, each with pace, days left and an end-of-month projection."],
      ["Goals", "Contributions, the monthly amount needed to hit the date, and the finish line at your current pace."],
      ["Bills and calendar", "Due dates, overdue warnings, payment history and monthly averages, all on one calendar."],
      ["Net worth", "Assets and liabilities month by month, with manual valuations for property and deposits."]
    ]
  },
  {
    title: "The understanding",
    items: [
      ["Insights", "Where the money went, what grew, what repeats, and observations written by fixed rules — not guesses."],
      ["Reports and exports", "Any period to CSV or JSON, with a full backup you can restore on any device."],
      ["Companion questions", "Ask in plain language; every answer is computed from your ledger."],
      ["Model Lab", "Download the optional on-device model once, compare candidates, remove it whenever."]
    ]
  }
];

export default function FeaturesPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <SiteHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-5 pt-16 pb-8 sm:pt-24">
          <p className="mono-label text-lime">Features</p>
          <h1 className="mt-3 max-w-2xl text-4xl font-semibold tracking-tight text-fg sm:text-5xl">A financial operating system, built like an instrument.</h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-fg-2">
            Everything below is in the build. Where something is still coming, the application says so honestly in its own screens.
          </p>
        </section>
        {GROUPS.map((group) => (
          <section key={group.title} className="mx-auto max-w-6xl px-5 py-8 sm:py-12">
            <h2 className="text-xl font-semibold text-fg">{group.title}</h2>
            <ul className="mt-5 grid gap-3 sm:grid-cols-2">
              {group.items.map(([title, detail]) => (
                <li key={title} className="rounded-2xl border border-line bg-surface p-5">
                  <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                    <Check className="h-4 w-4 shrink-0 text-lime" aria-hidden />
                    {title}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-fg-3">{detail}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <section className="mx-auto max-w-6xl px-5 py-12">
          <div className="flex flex-col items-center gap-4 rounded-3xl border border-line bg-surface px-6 py-12 text-center">
            <h2 className="text-2xl font-semibold text-fg">See it yourself</h2>
            <CtaRow />
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
