"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BrandMark } from "@/components/brand";
import { LockScreen } from "@/components/app/lock-screen";
import { useAppStore } from "@/lib/app/store";
import { useSettingsValue } from "@/lib/db/queries";

/** Shown until settings have been read from IndexedDB: a mark, not a fake progress bar. */
function BootSplash() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg">
      <span className="animate-pulse-soft text-lime">
        <BrandMark className="h-12 w-12" />
      </span>
    </div>
  );
}

/**
 * Decides what the installed app shows: the onboarding until it is finished,
 * the lock screen while the app is locked, and otherwise the requested screen.
 */
export function AppGate({ children }: { children: ReactNode }) {
  const { settings } = useSettingsValue();
  const locked = useAppStore((state) => state.locked);
  const pathname = usePathname();
  const router = useRouter();
  const complete = settings?.onboardingComplete ?? null;
  const lockEnabled = settings?.lockEnabled ?? null;

  useEffect(() => {
    if (complete === null) return;
    const onboarding = pathname === "/app/onboarding";
    if (!complete && !onboarding) router.replace("/app/onboarding");
    else if (complete && onboarding) router.replace("/app/home");
  }, [complete, pathname, router]);

  // The lock engages whenever the app is opened with a PIN set.
  useEffect(() => {
    if (lockEnabled) useAppStore.getState().setLocked(true);
  }, [lockEnabled]);

  if (complete === null) return <BootSplash />;
  if (!complete) return pathname === "/app/onboarding" ? children : <BootSplash />;
  if (locked) return <LockScreen />;
  return children;
}
