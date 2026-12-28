"use client";

import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils/misc";
import { formatCompact, formatMoney } from "@/lib/finance/money";
import type { CurrencyCode } from "@/types/finance";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Adds hover affordance for cards that open something. */
  interactive?: boolean;
  tone?: "default" | "lime" | "raised";
}

/** The rounded financial card every module is built from. */
export function Card({ interactive = false, tone = "default", className, children, ...rest }: CardProps) {
  return (
    <div
      className={cn(
        "relative rounded-2xl border border-line bg-surface p-4",
        tone === "raised" && "bg-surface-2",
        tone === "lime" && "border-lime-line bg-[linear-gradient(180deg,rgb(192_255_53/0.10),rgb(192_255_53/0.03))]",
        interactive && "cursor-pointer transition-colors duration-150 hover:border-line-strong hover:bg-surface-2",
        className
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

/** Small uppercase label used above figures and section titles. */
export function Label({ className, children, tone = "muted" }: { className?: string; children: ReactNode; tone?: "muted" | "lime" }) {
  return <p className={cn("mono-label", tone === "lime" && "text-lime", className)}>{children}</p>;
}

interface CardHeaderProps {
  title: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function CardHeader({ title, hint, action, className }: CardHeaderProps) {
  return (
    <div className={cn("mb-3 flex items-start justify-between gap-3", className)}>
      <div className="min-w-0">
        <h2 className="text-sm font-medium text-fg">{title}</h2>
        {hint ? <p className="mt-0.5 text-xs text-fg-3">{hint}</p> : null}
      </div>
      {action}
    </div>
  );
}

type MetricTone = "default" | "positive" | "negative" | "warning" | "lime";

interface MetricProps {
  label: ReactNode;
  /** Minor units, or a preformatted string. */
  value: ReactNode;
  currency?: CurrencyCode;
  compact?: boolean;
  sub?: ReactNode;
  tone?: MetricTone;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const TONES: Record<MetricTone, string> = {
  default: "text-fg",
  positive: "text-positive",
  negative: "text-negative",
  warning: "text-warning",
  lime: "text-lime"
};

/** A labelled figure with optional context underneath. Numbers use tabular figures. */
export function Metric({ label, value, sub, tone = "default", size = "md", className }: MetricProps) {
  return (
    <div className={cn("min-w-0", className)}>
      <Label className="mb-1 truncate">{label}</Label>
      <div className={cn("display-figure", size === "lg" ? "text-4xl sm:text-5xl" : size === "sm" ? "text-lg" : "text-2xl", TONES[tone])}>{value}</div>
      {sub ? <div className="mt-1 text-xs text-fg-3">{sub}</div> : null}
    </div>
  );
}

/** Large figure with lakhs and crores spelled out compactly underneath. */
export function Figure({ minor, currency = "INR", tone, size, className, sign }: { minor: number; currency?: CurrencyCode; tone?: MetricTone; size?: MetricProps["size"]; className?: string; sign?: boolean }) {
  const full = formatMoney(minor, currency, { hideDecimals: true, sign });
  const compact = formatCompact(minor, currency, { sign });
  const isCompact = Math.abs(minor) >= 10000000;
  return (
    <div className={cn("min-w-0", className)} title={full}>
      <div className={cn("display-figure", size === "lg" ? "text-4xl" : size === "sm" ? "text-lg" : "text-2xl", tone && TONES[tone])}>{isCompact ? compact : full}</div>
    </div>
  );
}

/** Inline money text for lists and tables. */
export function Money({ minor, currency = "INR", className, sign, tone }: { minor: number; currency?: CurrencyCode; className?: string; sign?: boolean; tone?: MetricTone }) {
  return <span className={cn("tnum font-medium", tone && TONES[tone], className)}>{formatMoney(minor, currency, { sign })}</span>;
}

/** Row layout shared by lists of transactions, bills and accounts. `pressed` marks the chosen row. */
export function Row({ leading, title, sub, trailing, onClick, className, interactive, pressed }: { leading?: ReactNode; title: ReactNode; sub?: ReactNode; trailing?: ReactNode; onClick?: () => void; className?: string; interactive?: boolean; pressed?: boolean }) {
  const body = (
    <>
      {leading ? <div className="shrink-0">{leading}</div> : null}
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-fg">{title}</div>
        {sub ? <div className="truncate text-xs text-fg-3">{sub}</div> : null}
      </div>
      {trailing ? <div className="shrink-0 text-right">{trailing}</div> : null}
    </>
  );
  const classes = cn("flex w-full items-center gap-3 px-4 py-3 text-left", (onClick || interactive) && "cursor-pointer transition-colors hover:bg-surface-2", className);
  return onClick ? (
    <button type="button" aria-pressed={pressed} className={classes} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={classes}>{body}</div>
  );
}

/** Circular icon tile shown at the start of a row. */
export function IconTile({ children, className, tone = "default" }: { children: ReactNode; className?: string; tone?: "default" | "lime" }) {
  return (
    <div
      className={cn(
        "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
        tone === "lime" ? "border-lime-line bg-lime/10 text-lime" : "border-line bg-surface-2 text-fg-2",
        className
      )}
    >
      {children}
    </div>
  );
}
