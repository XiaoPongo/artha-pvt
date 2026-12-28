"use client";

import { SiteHeader, SiteFooter } from "@/components/marketing/site-chrome";
import { HardDrive, Lock, ShieldCheck, Trash2, WifiOff } from "lucide-react";

const FACTS = [
  {
    icon: <ShieldCheck className="h-5 w-5" aria-hidden />,
    title: "Your ledger never leaves the device",
    body: "Accounts, entries, budgets, goals and conversations are stored in your browser's own database on your device. There is no ARTHA server holding a copy, and nothing is sent to one."
  },
  {
    icon: <Lock className="h-5 w-5" aria-hidden />,
    title: "No account, no tracking",
    body: "No sign-up, no email address, no analytics, no advertising, no third-party scripts. The app cannot profile you, because it holds nothing that identifies you."
  },
  {
    icon: <WifiOff className="h-5 w-5" aria-hidden />,
    title: "The engine works offline",
    body: "Every calculation — balances, budgets, reports, answers — runs on your device. Turn the network off and everything financial keeps working."
  },
  {
    icon: <HardDrive className="h-5 w-5" aria-hidden />,
    title: "The model is optional and local",
    body: "If you download a language model, it runs inside the app on your device. Your typed text is not uploaded. No cloud inference is used anywhere, ever."
  },
  {
    icon: <Lock className="h-5 w-5" aria-hidden />,
    title: "An app lock, stated honestly",
    body: "The optional PIN and biometric lock gates who opens ARTHA on this device. It is not encryption at rest: your ledger lives in the browser's own storage space, and anything with access to the browser profile can read it. For data at rest, use your device's disk encryption."
  },
  {
    icon: <Trash2 className="h-5 w-5" aria-hidden />,
    title: "Take it or leave it, in one tap",
    body: "Export a complete backup as a single file. Restore it anywhere. Delete everything, permanently, from Settings at any time."
  }
];

export default function PrivacyPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <SiteHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-3xl px-5 pt-16 pb-8 sm:pt-24">
          <p className="mono-label text-lime">Privacy</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight text-fg sm:text-5xl">Privacy is the architecture, not a policy.</h1>
          <p className="mt-4 text-base leading-relaxed text-fg-2">
            Most apps promise to be careful with your data. ARTHA is built so there is nothing to be careful with: the data stays where it was created.
          </p>
        </section>
        <section className="mx-auto max-w-3xl px-5 pb-16">
          <ul className="flex flex-col gap-3">
            {FACTS.map((fact) => (
              <li key={fact.title} className="flex gap-4 rounded-2xl border border-line bg-surface p-5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-lime-line bg-lime/10 text-lime">{fact.icon}</span>
                <div>
                  <p className="text-sm font-semibold text-fg">{fact.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-fg-3">{fact.body}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-6 text-xs leading-relaxed text-fg-3">
            One honest limit: browser storage belongs to the browser. ARTHA asks for persistent storage and reminds you to keep backups, because a browser that clears its data clears ARTHA with it. The backup button is one tap away in Settings.
          </p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
