"use client";

import type { ReactNode } from "react";
import { create } from "zustand";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils/misc";
import { IconButton } from "./button";

/* ------------------------------------------------------------------ */
/* Loading and empty states                                            */
/* ------------------------------------------------------------------ */

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse-soft rounded-lg bg-surface-2", className)} />;
}

/** Placeholder that mirrors a card while data loads. */
export function CardSkeleton({ lines = 2 }: { lines?: number }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <Skeleton className="h-3 w-24" />
      <Skeleton className="mt-3 h-7 w-40" />
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} className="mt-3 h-3 w-full" />
      ))}
    </div>
  );
}

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  body?: ReactNode;
  action?: ReactNode;
  className?: string;
}

/** Explains what a screen will show once there is something to show. */
export function EmptyState({ icon, title, body, action, className }: EmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center rounded-2xl border border-dashed border-line-strong px-6 py-10 text-center", className)}>
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-surface-2 text-fg-2">{icon}</div>
      <h3 className="text-sm font-semibold text-fg">{title}</h3>
      {body ? <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-fg-3">{body}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Pills and progress                                                  */
/* ------------------------------------------------------------------ */

type PillTone = "neutral" | "lime" | "positive" | "negative" | "warning";

const PILL: Record<PillTone, string> = {
  neutral: "border-line bg-surface-2 text-fg-2",
  lime: "border-lime-line bg-lime/10 text-lime",
  positive: "border-positive/25 bg-positive/10 text-positive",
  negative: "border-negative/25 bg-negative/10 text-negative",
  warning: "border-warning/25 bg-warning/10 text-warning"
};

export function Pill({ children, tone = "neutral", className }: { children: ReactNode; tone?: PillTone; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", PILL[tone], className)}>{children}</span>;
}

export function ProgressBar({ value, tone = "lime", className, trackClassName }: { value: number; tone?: "lime" | "positive" | "warning" | "negative"; className?: string; trackClassName?: string }) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-surface-3", trackClassName)} role="progressbar" aria-valuenow={Math.round(clamped * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div
        className={cn("h-full rounded-full transition-[width] duration-500 ease-out", tone === "lime" && "bg-lime", tone === "positive" && "bg-positive", tone === "warning" && "bg-warning", tone === "negative" && "bg-negative", className)}
        style={{ width: `${clamped * 100}%` }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */

interface ToastItem {
  id: number;
  tone: "success" | "error" | "info";
  title: string;
  body?: string;
}

interface ToastStore {
  items: ToastItem[];
  push: (toast: Omit<ToastItem, "id">) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;

export const useToastStore = create<ToastStore>((set) => ({
  items: [],
  push: (toast) => {
    const id = nextId++;
    set((state) => ({ items: [...state.items.slice(-2), { ...toast, id }] }));
    window.setTimeout(() => set((state) => ({ items: state.items.filter((item) => item.id !== id) })), 4200);
  },
  dismiss: (id) => set((state) => ({ items: state.items.filter((item) => item.id !== id) }))
}));

export function toast(title: string, options: { body?: string; tone?: ToastItem["tone"] } = {}) {
  useToastStore.getState().push({ tone: options.tone ?? "success", title, body: options.body });
}

const TOAST_ICON = {
  success: <CheckCircle2 className="h-5 w-5 shrink-0 text-positive" />,
  error: <AlertTriangle className="h-5 w-5 shrink-0 text-negative" />,
  info: <Info className="h-5 w-5 shrink-0 text-lime" />
};

export function Toaster() {
  const items = useToastStore((state) => state.items);
  const dismiss = useToastStore((state) => state.dismiss);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-4 sm:top-auto sm:bottom-24 sm:right-6 sm:left-auto sm:items-end" aria-live="polite">
      {items.map((item) => (
        <div key={item.id} role="status" className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border border-line-strong bg-surface-2 px-4 py-3 text-fg shadow-xl">
          {TOAST_ICON[item.tone]}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{item.title}</p>
            {item.body ? <p className="mt-0.5 text-xs text-fg-3">{item.body}</p> : null}
          </div>
          <IconButton label="Dismiss" size="sm" className="-mr-2 -mt-1" onClick={() => dismiss(item.id)}>
            <X className="h-3.5 w-3.5" />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
