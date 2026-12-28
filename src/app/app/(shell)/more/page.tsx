"use client";

import Link from "next/link";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { NAV_ITEMS, type NavItem } from "@/lib/app/nav";
import { useAppStore } from "@/lib/app/store";
import { useAiStore } from "@/lib/ai/runtime/store";
import { Card, IconTile } from "@/components/ui/card";

const GROUP_TITLES: Record<string, string> = { library: "Your money", tools: "Tools" };

export default function MorePage() {
  const openEntry = useAppStore((state) => state.openEntry);
  const aiReady = useAiStore((state) => state.status === "ready");
  const groups = ["library", "tools"] as const;

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">More</h1>
      <div>
        <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">More</h2>
        <p className="mt-1 text-sm text-fg-3">The rest of your financial operating system.</p>
      </div>

      <Link href="/app/companion" className="group block rounded-3xl border border-lime-line bg-[linear-gradient(160deg,rgb(192_255_53/0.14),rgb(192_255_53/0.02)_55%)] p-5 transition-colors hover:border-lime/60">
        <div className="flex items-center gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-lime-line bg-lime/10 text-lime">
            <Sparkles className="h-6 w-6" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold text-fg">Companion</p>
            <p className="mt-0.5 text-sm text-fg-2">Type money the way you speak. Ask what you earned, spent or saved — answered from your ledger.</p>
          </div>
          <ArrowUpRight className="h-5 w-5 shrink-0 text-fg-3 transition-colors group-hover:text-lime" aria-hidden />
        </div>
        <p className="mt-3 text-xs text-fg-3">{aiReady ? "On-device model loaded · nothing you type leaves this device" : "Works without a model, straight from your entries"}</p>
      </Link>

      {groups.map((group) => {
        const items = NAV_ITEMS.filter((item) => item.group === group);
        if (!items.length) return null;
        return (
          <section key={group}>
            <h2 className="mb-2 text-sm font-medium text-fg-3">{GROUP_TITLES[group] ?? "More"}</h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {items.map((item) => (
                <li key={item.href}>
                  <MoreRow item={item} />
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <button
        type="button"
        onClick={() => openEntry()}
        className="cursor-pointer rounded-2xl border border-dashed border-line-strong px-4 py-5 text-center text-sm font-medium text-fg-2 transition-colors hover:border-lime-line hover:text-lime"
      >
        New entry
      </button>
    </div>
  );
}

function MoreRow({ item }: { item: NavItem }) {
  const Icon = item.icon;
  return (
    <Link href={item.href} className="group flex h-full items-center gap-3 rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-line-strong hover:bg-surface-2">
      <IconTile>
        <Icon className="h-5 w-5" aria-hidden />
      </IconTile>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-fg">{item.label}</p>
        <p className="mt-0.5 truncate text-xs text-fg-3">{item.hint}</p>
      </div>
      <ArrowUpRight className="h-4 w-4 shrink-0 text-fg-3 transition-colors group-hover:text-lime" aria-hidden />
    </Link>
  );
}
