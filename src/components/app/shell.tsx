"use client";

import { useEffect, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, Plus, Sparkles } from "lucide-react";
import { BrandLockup, BrandMark } from "@/components/brand";
import { EntrySheet } from "@/components/app/entry-sheet";
import { Toaster, toast } from "@/components/ui/feedback";
import { PwaSetup } from "@/components/app/pwa-setup";
import { generateRecurringInstances } from "@/lib/finance/workflows";
import { todayKey } from "@/lib/utils/date";
import { NAV_ITEMS, TAB_ITEMS, isActive, navItemFor, type NavItem } from "@/lib/app/nav";
import { useAppStore } from "@/lib/app/store";
import { useAiStore } from "@/lib/ai/runtime/store";
import { cn } from "@/lib/utils/misc";

function RailItem({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      title={item.hint}
      className={cn(
        "flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors",
        active ? "bg-surface-3 text-fg" : "text-fg-2 hover:bg-surface-2 hover:text-fg"
      )}
    >
      <Icon className={cn("h-[18px] w-[18px]", active && "text-lime")} aria-hidden />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

function DesktopRail() {
  const pathname = usePathname();
  const openEntry = useAppStore((state) => state.openEntry);
  const groups: Array<{ title: string; items: NavItem[] }> = [
    { title: "", items: NAV_ITEMS.filter((item) => item.group === "primary" && item.href !== "/app/more") },
    { title: "Money", items: NAV_ITEMS.filter((item) => item.group === "library") },
    { title: "Tools", items: NAV_ITEMS.filter((item) => item.group === "tools") }
  ];
  return (
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col overflow-y-auto border-r border-line bg-bg-2 px-3 py-5 lg:flex">
      <Link href="/app/home" className="mb-6 px-3" aria-label="ARTHA home">
        <BrandLockup />
      </Link>
      <button
        type="button"
        onClick={() => openEntry()}
        className="mb-5 flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full bg-lime text-sm font-semibold text-ink shadow-[0_10px_30px_-14px_rgb(192_255_53/0.7)] transition-transform active:scale-[0.97]"
      >
        <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden />
        New entry
      </button>
      <nav aria-label="App" className="flex flex-col gap-5">
        {groups.map((group) => (
          <div key={group.title}>
            {group.title ? <p className="mono-label mb-1.5 px-3">{group.title}</p> : null}
            <div className="flex flex-col gap-0.5">
              {group.items.map((item) => (
                <RailItem key={item.href} item={item} active={isActive(pathname, item.href)} />
              ))}
            </div>
          </div>
        ))}
      </nav>
      <p className="mt-auto px-3 pt-6 text-xs leading-relaxed text-fg-3">Your ledger lives on this device. Nothing is sent to a server.</p>
    </aside>
  );
}

function TabLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn("flex h-16 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium transition-colors", active ? "text-lime" : "text-fg-3 hover:text-fg-2")}
    >
      <Icon className="h-5 w-5" aria-hidden />
      {item.label}
    </Link>
  );
}

/**
 * Frame around every screen of the installed app: a slim top bar and a bottom
 * tab bar with the entry button in the middle on phones, a left rail on wider
 * screens. The marketing site is never shown here.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const openEntry = useAppStore((state) => state.openEntry);
  const aiReady = useAiStore((state) => state.status === "ready");

  useEffect(() => {
    void useAiStore.getState().init();
    // Entries due from recurring series are created once per session, never twice for the same date.
    void generateRecurringInstances(todayKey())
      .then((result) => {
        if (result.created > 0) toast("Recurring entries added", { body: `${result.created} ${result.created === 1 ? "entry was" : "entries were"} due and added to your ledger.`, tone: "info" });
      })
      .catch(() => undefined);
  }, []);

  const current = navItemFor(pathname);
  const isHome = pathname === "/app/home";
  const isTab = TAB_ITEMS.some((item) => isActive(pathname, item.href));
  const title = current?.label ?? "ARTHA";

  return (
    <div className="min-h-dvh bg-bg text-fg">
      <DesktopRail />

      <div className="lg:pl-64">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-bg px-4 lg:hidden">
          {isHome ? (
            <Link href="/app/home" aria-label="ARTHA home" className="text-lime">
              <BrandMark className="h-7 w-7" />
            </Link>
          ) : isTab ? (
            <span className="text-base font-semibold">{title}</span>
          ) : (
            <>
              <Link href="/app/more" aria-label="Back to More" className="-ml-2 flex h-10 w-10 items-center justify-center rounded-full text-fg-2 hover:bg-surface-2 hover:text-fg">
                <ArrowLeft className="h-5 w-5" aria-hidden />
              </Link>
              <span className="truncate text-base font-semibold">{title}</span>
            </>
          )}
          <div className="ml-auto flex items-center gap-1">
            <Link
              href="/app/companion"
              aria-label="Companion"
              className={cn("relative flex h-10 items-center gap-2 rounded-full px-3 text-sm font-medium transition-colors", pathname === "/app/companion" ? "bg-surface-3 text-fg" : "text-fg-2 hover:bg-surface-2 hover:text-fg")}
            >
              <Sparkles className="h-[18px] w-[18px] text-lime" aria-hidden />
              {aiReady ? <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-lime" aria-hidden /> : null}
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-5xl px-4 pb-28 pt-4 lg:px-10 lg:pb-16 lg:pt-8">{children}</main>
      </div>

      <nav aria-label="Primary" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] lg:hidden">
        <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center px-2">
          <TabLink item={TAB_ITEMS[0]!} active={isActive(pathname, TAB_ITEMS[0]!.href)} />
          <TabLink item={TAB_ITEMS[1]!} active={isActive(pathname, TAB_ITEMS[1]!.href)} />
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => openEntry()}
              aria-label="New entry"
              className="-mt-6 flex h-14 w-14 cursor-pointer items-center justify-center rounded-full bg-lime text-ink shadow-[0_12px_32px_-8px_rgb(192_255_53/0.55)] transition-transform active:scale-95"
            >
              <Plus className="h-6 w-6" strokeWidth={2.5} aria-hidden />
            </button>
          </div>
          <TabLink item={TAB_ITEMS[2]!} active={isActive(pathname, TAB_ITEMS[2]!.href)} />
          <TabLink item={TAB_ITEMS[3]!} active={isActive(pathname, TAB_ITEMS[3]!.href)} />
        </div>
      </nav>

      <EntrySheet />
      <PwaSetup />
      <Toaster />
    </div>
  );
}
