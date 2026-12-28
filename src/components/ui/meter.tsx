"use client";

import { cn } from "@/lib/utils/misc";

/** Thin progress bar used for budgets and goals. Tone "auto" turns as the value rises. */
export function Meter({ value, tone = "auto", className }: { value: number; tone?: "auto" | "lime" | "warning" | "negative"; className?: string }) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const auto = tone === "auto" ? (value > 1 ? "bg-negative" : value > 0.85 ? "bg-warning" : "bg-lime") : `bg-${tone}`;
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-surface-3", className)} role="progressbar" aria-valuenow={Math.round(clamped * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn("h-full rounded-full transition-[width] duration-500 ease-out", auto)} style={{ width: `${clamped * 100}%` }} />
    </div>
  );
}
