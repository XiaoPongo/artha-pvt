import type { ReactNode } from "react";
import { AppGate } from "@/components/app/app-gate";

/** Decides what the installed app shows: onboarding, the lock screen, or a screen of the app. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppGate>{children}</AppGate>;
}
