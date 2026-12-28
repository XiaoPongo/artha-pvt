import type { LucideIcon } from "lucide-react";
import {
  BarChart3,
  CalendarClock,
  CalendarDays,
  ChartPie,
  ChartColumn,
  Cpu,
  FlaskConical,
  Home,
  Landmark,
  LayoutGrid,
  ReceiptText,
  Settings,
  Sparkles,
  Target,
  TrendingUp
} from "lucide-react";

export type NavGroup = "primary" | "library" | "tools";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  group: NavGroup;
  /** Short description shown under the label on the More screen and in subtitles. */
  hint: string;
}

/** Every screen of the installed app. The marketing site lives outside `/app`. */
export const NAV_ITEMS: NavItem[] = [
  { href: "/app/home", label: "Home", icon: Home, group: "primary", hint: "Your money at a glance" },
  { href: "/app/transactions", label: "Transactions", icon: ReceiptText, group: "primary", hint: "Everything you earned, spent and moved" },
  { href: "/app/budgets", label: "Budgets", icon: ChartColumn, group: "primary", hint: "Limits that keep spending on purpose" },
  { href: "/app/insights", label: "Insights", icon: ChartPie, group: "primary", hint: "Where the money really goes" },
  { href: "/app/companion", label: "Companion", icon: Sparkles, group: "primary", hint: "Ask about your money in plain words" },
  { href: "/app/more", label: "More", icon: LayoutGrid, group: "primary", hint: "Accounts, goals, bills and settings" },
  { href: "/app/accounts", label: "Accounts", icon: Landmark, group: "library", hint: "Balances, transfers and reconciliation" },
  { href: "/app/goals", label: "Goals", icon: Target, group: "library", hint: "Save towards what matters" },
  { href: "/app/bills", label: "Bills", icon: CalendarClock, group: "library", hint: "What is due and what was paid" },
  { href: "/app/net-worth", label: "Net worth", icon: TrendingUp, group: "library", hint: "Assets minus liabilities over time" },
  { href: "/app/reports", label: "Reports", icon: BarChart3, group: "library", hint: "Monthly, yearly and financial-year summaries" },
  { href: "/app/bills/calendar", label: "Financial calendar", icon: CalendarDays, group: "tools", hint: "Bills, EMIs and paydays on one calendar" },
  { href: "/app/simulator", label: "Simulator", icon: FlaskConical, group: "tools", hint: "Try what-ifs on hypothetical numbers" },
  { href: "/app/model-lab", label: "Model Lab", icon: Cpu, group: "tools", hint: "Download and measure the on-device model" },
  { href: "/app/settings", label: "Settings", icon: Settings, group: "tools", hint: "Preferences, privacy and data" }
];

/** Tabs in the bottom bar of the installed app. */
export const TAB_ITEMS = NAV_ITEMS.filter((item) => ["home", "transactions", "insights", "more"].some((path) => item.href === `/app/${path}`));

export function navItemFor(pathname: string): NavItem | undefined {
  return NAV_ITEMS.find((item) => item.href === pathname);
}

export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
