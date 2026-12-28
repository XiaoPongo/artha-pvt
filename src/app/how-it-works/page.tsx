"use client";

import { SiteHeader, SiteFooter, CtaRow } from "@/components/marketing/site-chrome";

const STEPS = [
  {
    title: "Install the app",
    body: "From this website, once. It opens like a native app with its own window, straight into the home screen."
  },
  {
    title: "Set up your world",
    body: "Pick India for rupees and the April financial year — or another country if that is where you are. Add the accounts you actually use, with their opening balances."
  },
  {
    title: "Enter money as it happens",
    body: "Type it as you would say it: “Spent 450 on dinner”, “Kal 450 ka petrol liya”. Check the reading, confirm, done. Statements import from CSV if you would rather start with history."
  },
  {
    title: "Give the money jobs",
    body: "Set a budget or two, add the bills that repeat, and a goal that matters. The dashboard tells you what is free to spend, not just what is spent."
  },
  {
    title: "Ask questions",
    body: "How much did I save last month? Can I afford ₹15,000? Every answer is computed from your ledger, on your device, in plain words."
  },
  {
    title: "Add the model if you want it",
    body: "The optional language model — a few hundred megabytes — refines how the companion hears you. It is downloaded only when you choose to, from the Model Lab, and removed as easily."
  }
];

export default function HowItWorksPage() {
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <SiteHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-5 pt-16 pb-8 sm:pt-24">
          <p className="mono-label text-lime">How it works</p>
          <h1 className="mt-3 max-w-2xl text-4xl font-semibold tracking-tight text-fg sm:text-5xl">From first install to full picture in an evening.</h1>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-fg-2">
            You can skip every optional step and still have a working ledger in five minutes.
          </p>
        </section>
        <section className="mx-auto max-w-3xl px-5 pb-16">
          <ol className="relative flex flex-col gap-4 border-l border-line pl-6 sm:pl-8">
            {STEPS.map((step, index) => (
              <li key={step.title} className="relative rounded-2xl border border-line bg-surface p-5">
                <span className="absolute -left-[calc(1.5rem+5px)] top-6 h-3 w-3 rounded-full border-2 border-lime bg-bg sm:-left-[calc(2rem+5px)]" aria-hidden />
                <p className="mono-label text-lime">Step {index + 1}</p>
                <p className="mt-1 text-base font-semibold text-fg">{step.title}</p>
                <p className="mt-1 text-sm leading-relaxed text-fg-3">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>
        <section className="mx-auto max-w-6xl px-5 pb-16">
          <div className="flex flex-col items-center gap-4 rounded-3xl border border-line bg-surface px-6 py-12 text-center">
            <h2 className="text-2xl font-semibold text-fg">Start with the demo ledger if you like</h2>
            <p className="max-w-md text-sm text-fg-2">Six months of clearly-labelled sample entries, removable in one tap, if you want to look around before adding anything real.</p>
            <CtaRow />
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
