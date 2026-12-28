"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Check, ChevronRight, ShieldCheck, Sparkles, WifiOff } from "lucide-react";
import { parseWithRules } from "@/lib/transactions/interpreter/rules";
import { resolveDateExpr } from "@/lib/transactions/interpreter/resolve";
import { categoryText } from "@/components/ui/finance";
import { TYPE_META } from "@/components/ui/finance";
import { SiteHeader, SiteFooter, CtaRow, Section } from "@/components/marketing/site-chrome";
import { formatMoney } from "@/lib/finance/money";
import { todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";

const DEMO_EXAMPLES = [
  "Spent 450 on dinner with friends.",
  "Kal 450 ka petrol liya using HDFC.",
  "Bought groceries for 2.5k.",
  "Got 500 back from my friend.",
  "1.5 lakh annual bonus received"
];

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <SiteHeader />
      <main className="flex-1">
        <Hero />
        <EntryDemo />
        <OsShowcase />
        <CompanionShowcase />
        <PrivacySection />
        <InstallSection />
        <Faq />
      </main>
      <SiteFooter />
    </div>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden">
      <div className="grain absolute inset-0" aria-hidden />
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-[560px] animate-glow"
        aria-hidden
        style={{ background: "radial-gradient(60% 45% at 50% 0%, rgb(192 255 53 / 0.13) 0%, rgb(192 255 53 / 0) 70%)" }}
      />
      <div className="relative mx-auto flex max-w-6xl flex-col items-center px-5 pt-20 pb-16 text-center sm:pt-28 sm:pb-24">
        <p className="mono-label animate-fade-up">Personal finance, on your device</p>
        <h1 className="mt-5 max-w-3xl text-5xl font-semibold tracking-tight text-fg sm:text-7xl">
          Your money.
          <br />
          <span className="text-lime">Your purpose.</span>
        </h1>
        <p className="mt-6 max-w-xl animate-fade-up text-base leading-relaxed text-fg-2 sm:text-lg">
          An entirely new way to understand, manage and experience your finances. A complete financial operating system that runs on your device, and a companion that understands everyday language.
        </p>
        <div className="mt-8">
          <CtaRow />
        </div>
        <p className="mt-5 flex items-center gap-2 text-xs text-fg-3">
          <ShieldCheck className="h-4 w-4 text-lime" aria-hidden /> Offline-first. No account. No cloud copy of your ledger.
        </p>
      </div>
    </section>
  );
}

function EntryDemo() {
  const [text, setText] = useState(DEMO_EXAMPLES[0]!);
  const today = todayKey();
  const result = text.trim() ? parseWithRules(text, { today, accounts: [{ name: "HDFC", type: "savings" }, { name: "Cash", type: "cash" }] }) : null;
  const chips = result
    ? [
        { label: "Type", value: TYPE_META[result.type === "unclear" ? "expense" : result.type].label },
        { label: "Amount", value: result.amountMinor !== null ? formatMoney(result.amountMinor, "INR") : "—" },
        { label: "Category", value: categoryText(result.categoryId, result.subcategoryId) },
        { label: "Date", value: resolveDateExpr(result.dateExpr, today) },
        result.paymentHint ? { label: "Paid from", value: result.paymentHint } : null
      ].filter(Boolean)
    : [];

  return (
    <Section
      eyebrow="Natural-language entry"
      title="Type it the way you say it."
      body="Hinglish, Indian numerals, lakhs and crores — the parser is built for how India talks about money. Every reading is shown for you to confirm before anything is written. This demonstration runs the actual parser shipped inside ARTHA, right in this page."
    >
      <div className="rounded-3xl border border-line bg-surface p-5 sm:p-6">
        <label htmlFor="demo-input" className="mono-label">
          Try a phrase
        </label>
        <input
          id="demo-input"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="e.g. Spent 450 on dinner"
          className="mt-2 w-full rounded-2xl border border-line bg-bg-2 px-4 py-3.5 text-lg text-fg placeholder:text-fg-3 focus:border-lime-line focus:outline-none"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          {DEMO_EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => setText(example)}
              className={cn(
                "cursor-pointer rounded-full border px-3 py-1.5 text-xs transition-colors",
                text === example ? "border-lime-line bg-lime/10 text-lime" : "border-line bg-bg-2 text-fg-2 hover:border-line-strong hover:text-fg"
              )}
            >
              {example}
            </button>
          ))}
        </div>
        <div className="mt-4 rounded-2xl border border-lime-line bg-[linear-gradient(180deg,rgb(192_255_53/0.08),rgb(192_255_53/0.02))] p-4">
          <p className="mono-label text-lime">Understood</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {chips.length ? (
              chips.map((chip) => (
                <span key={(chip as { label: string }).label} className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-bg-2 px-3 py-1.5 text-xs font-medium text-fg">
                  <span className="text-fg-3">{(chip as { label: string }).label}</span>
                  {(chip as { value: string }).value}
                </span>
              ))
            ) : (
              <span className="text-xs text-fg-3">Start typing to see the reading.</span>
            )}
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-xs text-fg-3">
            <Check className="h-3.5 w-3.5 text-lime" aria-hidden /> Nothing is saved. In the app, you confirm before it reaches the ledger.
          </p>
        </div>
      </div>
    </Section>
  );
}

function OsShowcase() {
  const rows = [
    { name: "Accounts & balances", detail: "Banks, cards, wallets, loans and fixed deposits, reconciled by hand." },
    { name: "Budgets", detail: "Simple limits, zero-based shares, savings-first, with pace and projection." },
    { name: "Bills & calendar", detail: "Rent, EMIs and subscriptions with their due dates on one calendar." },
    { name: "Goals", detail: "Contributions, the monthly amount needed and the finish line." },
    { name: "Reports", detail: "Any period, any category, exported as CSV or JSON." },
    { name: "Net worth", detail: "Month-by-month, from valuations and entries you control." }
  ];
  return (
    <Section
      eyebrow="A financial operating system"
      title="Everything that touches your money, in one calm place."
      body="Not a feed of charts and nudges. A ledger that balances, budgets that hold you to a plan, and reports that answer questions with deterministic math."
      reverse
    >
      <div className="overflow-hidden rounded-3xl border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <p className="mono-label">Net worth</p>
            <p className="display-figure mt-1 text-2xl text-fg">₹4,35,746</p>
          </div>
          <span className="rounded-full border border-positive/25 bg-positive/10 px-2 py-0.5 text-xs font-medium text-positive">+2.9% this month</span>
        </div>
        <div className="grid grid-cols-2 gap-px bg-line/60 sm:grid-cols-4">
          {[
            ["Free to spend", "₹95,106"],
            ["Bills due", "₹18,640"],
            ["Saved", "₹66,454"],
            ["Budget used", "78%"]
          ].map(([label, value]) => (
            <div key={label} className="bg-surface px-4 py-4">
              <p className="text-[11px] tracking-wide text-fg-3 uppercase">{label}</p>
              <p className="tnum mt-1 text-sm font-semibold text-fg">{value}</p>
            </div>
          ))}
        </div>
        <div className="flex h-28 items-end gap-1.5 px-5 pt-4 sm:h-32">
          {[30, 45, 38, 62, 48, 75, 58, 82, 64, 90, 71, 96].map((height, index) => (
            <div key={index} className="flex-1 rounded-t-sm bg-gradient-to-t from-lime/25 to-lime" style={{ height: `${height}%` }} aria-hidden />
          ))}
        </div>
        <p className="px-5 pb-4 text-xs text-fg-3">Spending, twelve months</p>
      </div>
      <ul className="mt-6 grid gap-2 sm:grid-cols-2">
        {rows.map((row) => (
          <li key={row.name} className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-sm font-medium text-fg">{row.name}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-3">{row.detail}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function CompanionShowcase() {
  return (
    <Section
      eyebrow="The companion"
      title="Ask your money anything. It answers from the ledger."
      body="“How much did I spend on food?” “Can I afford ₹15,000?” “What bills are due soon?” The companion answers from your real entries with deterministic math, and an optional on-device model refines what it hears — never the numbers."
    >
      <div className="flex flex-col gap-3 rounded-3xl border border-line bg-surface p-5 sm:p-6">
        <p className="ml-auto max-w-[85%] rounded-2xl bg-lime px-4 py-3 text-sm text-ink">How much did I spend on food?</p>
        <div className="max-w-[92%] rounded-2xl border border-line bg-bg-2 px-4 py-3">
          <p className="text-sm leading-relaxed text-fg">You spent ₹9,251 on Food this month — 34% of your spending, up ₹1,200 from last month.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {["Food: ₹9,251", "Month before: ₹8,051", "Share: 34%"].map((fact) => (
              <span key={fact} className="rounded-full border border-line bg-surface px-2.5 py-1 text-xs text-fg-2">
                {fact}
              </span>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-fg-3">Category spending, this month</p>
        </div>
        <p className="ml-auto max-w-[85%] rounded-2xl bg-lime px-4 py-3 text-sm text-ink">Kal 3 hazaar ka kirana liya</p>
        <div className="max-w-[92%] rounded-2xl border border-lime-line bg-[linear-gradient(180deg,rgb(192_255_53/0.08),rgb(192_255_53/0.02)] bg-surface px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="tnum text-lg font-semibold text-fg">₹3,000</span>
            <span className="text-xs text-fg-3">Groceries · yesterday · HDFC</span>
          </div>
          <div className="mt-3 flex gap-2">
            <span className="cursor-pointer rounded-full bg-lime px-4 py-1.5 text-xs font-semibold text-ink">Add this</span>
            <span className="cursor-pointer rounded-full border border-line-strong px-4 py-1.5 text-xs text-fg-2">Edit</span>
          </div>
        </div>
        <p className="mt-1 flex items-center gap-1.5 text-[11px] text-fg-3">
          <Sparkles className="h-3.5 w-3.5 text-lime" aria-hidden /> Optional on-device model. Answers come from your ledger either way.
        </p>
      </div>
    </Section>
  );
}

function PrivacySection() {
  return (
    <Section
      eyebrow="Privacy by architecture"
      title="There is no cloud to trust, because there is no cloud."
      body="Your ledger lives in your browser's storage on your device. No account, no sync, no analytics, no advertising. The only network traffic is the app itself, and the model weights if you choose to download them."
    >
      <ul className="flex flex-col gap-3">
        {[
          { icon: <ShieldCheck className="h-5 w-5" aria-hidden />, title: "Local by design", detail: "Every calculation runs on the device. The financial engine works offline, completely." },
          { icon: <WifiOff className="h-5 w-5" aria-hidden />, title: "Works without a model", detail: "The parser is deterministic. AI refines; it is never required." },
          { icon: <Check className="h-5 w-5" aria-hidden />, title: "You hold the data", detail: "Export a full backup whenever you like. Delete everything in one tap." }
        ].map((item) => (
          <li key={item.title} className="flex gap-4 rounded-2xl border border-line bg-surface p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-lime-line bg-lime/10 text-lime">{item.icon}</span>
            <div>
              <p className="text-sm font-medium text-fg">{item.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-fg-3">{item.detail}</p>
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function InstallSection() {
  return (
    <section className="relative overflow-hidden border-t border-line">
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-64"
        aria-hidden
        style={{ background: "radial-gradient(50% 60% at 50% 100%, rgb(192 255 53 / 0.10) 0%, rgb(192 255 53 / 0) 70%)" }}
      />
      <div className="relative mx-auto flex max-w-3xl flex-col items-center px-5 py-16 text-center sm:py-24">
        <p className="mono-label text-lime">Install ARTHA</p>
        <h2 className="mt-3 max-w-xl text-3xl font-semibold tracking-tight text-fg sm:text-4xl">
          Install once. Open it like any app, online or offline.
        </h2>
        <p className="mt-4 max-w-lg text-base leading-relaxed text-fg-2">
          On your phone or desktop, ARTHA installs as an app with its own window and your data stays on the device.
        </p>
        <div className="mt-8">
          <CtaRow />
        </div>
        <Link href="/install" className="mt-4 inline-flex items-center gap-1 text-sm text-fg-3 transition-colors hover:text-lime">
          Step-by-step help <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
    </section>
  );
}

function Faq() {
  const items = [
    {
      q: "Where is my data kept?",
      a: "In your browser's local storage on your device. There is no server holding a copy. Export a backup file whenever you want, and restore it on any device."
    },
    {
      q: "Does it work offline?",
      a: "Yes. After the first load, the app shell is cached. Recording entries, budgets, reports — everything financial works with no connection at all."
    },
    {
      q: "Do I need the AI model?",
      a: "No. The companion answers questions with deterministic calculations, and entries are understood by a rule-based parser built for Indian English and Hinglish. The optional model only refines readings, and it is downloaded only if you ask."
    },
    {
      q: "Can it connect to my bank?",
      a: "Deliberately not. Balances and statements are entered by you or imported from CSV exports, so nothing ever points at your accounts."
    },
    {
      q: "What does ARTHA cost?",
      a: "This build is a working product preview — there is nothing to pay and nothing to sign up for."
    }
  ];
  return (
    <section className="mx-auto max-w-3xl px-5 py-16 sm:py-24">
      <p className="mono-label text-lime">Questions</p>
      <h2 className="mt-3 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">Fair questions</h2>
      <div className="mt-6 divide-y divide-line overflow-hidden rounded-3xl border border-line bg-surface">
        {items.map((item) => (
          <details key={item.q} className="group px-5 py-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium text-fg">
              {item.q}
              <ChevronRight className="h-4 w-4 shrink-0 text-fg-3 transition-transform group-open:rotate-90" aria-hidden />
            </summary>
            <p className="mt-3 text-sm leading-relaxed text-fg-2">{item.a}</p>
          </details>
        ))}
      </div>
      <Link href="/features" className="mt-6 inline-flex items-center gap-1 text-sm text-lime hover:underline">
        See everything ARTHA does <ArrowUpRight className="h-4 w-4" aria-hidden />
      </Link>
    </section>
  );
}
