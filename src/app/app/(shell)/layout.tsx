import type { ReactNode } from "react";
import { AppShell } from "@/components/app/shell";

/** Screens inside the app's frame (top bar, tab bar, desktop rail). Onboarding sits outside it. */
export default function ShellLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
