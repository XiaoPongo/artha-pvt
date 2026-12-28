"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils/misc";

type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger";
type Size = "sm" | "md" | "lg" | "icon";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Shows a spinner and blocks interaction. */
  loading?: boolean;
  icon?: ReactNode;
}

const VARIANTS: Record<Variant, string> = {
  primary: "bg-lime text-ink font-semibold hover:bg-lime-2 shadow-[0_10px_30px_-14px_rgb(192_255_53/0.7)]",
  secondary: "bg-surface-2 text-fg border border-line hover:bg-surface-3",
  outline: "border border-line-strong text-fg hover:border-lime-line hover:text-lime",
  ghost: "text-fg-2 hover:text-fg hover:bg-surface-2",
  danger: "bg-negative/12 text-negative border border-negative/30 hover:bg-negative/20"
};

const SIZES: Record<Size, string> = {
  sm: "h-9 px-3.5 text-sm gap-1.5",
  md: "h-11 px-5 text-sm gap-2",
  lg: "h-13 px-6 text-base gap-2.5",
  icon: "h-10 w-10"
};

export function Button({ variant = "secondary", size = "md", loading = false, icon, className, children, disabled, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full whitespace-nowrap select-none transition-[background-color,border-color,color,transform,opacity] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50",
        VARIANTS[variant],
        SIZES[size],
        className
      )}
      {...rest}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  variant?: "ghost" | "outline" | "secondary";
  size?: "sm" | "md";
}

export function IconButton({ label, variant = "ghost", size = "md", className, children, type = "button", ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex cursor-pointer items-center justify-center rounded-full transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-40",
        variant === "ghost" && "text-fg-2 hover:bg-surface-2 hover:text-fg",
        variant === "outline" && "border border-line-strong text-fg-2 hover:border-lime-line hover:text-lime",
        variant === "secondary" && "bg-surface-2 text-fg-2 border border-line hover:text-fg",
        size === "sm" ? "h-8 w-8" : "h-10 w-10",
        className
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
