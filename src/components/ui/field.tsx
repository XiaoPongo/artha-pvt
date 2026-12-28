"use client";

import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { cn } from "@/lib/utils/misc";
import { formatAmountInput, formatAmountTyping, parseAmountInput } from "@/lib/finance/amount-input";

interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  htmlFor?: string;
  className?: string;
  children: ReactNode;
}

/** Label, control and message grouped for accessible forms. */
export function Field({ label, hint, error, htmlFor, className, children }: FieldProps) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-xs font-medium text-fg-2">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-xs text-negative" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-fg-3">{hint}</p>
      ) : null}
    </div>
  );
}

const CONTROL =
  "h-11 w-full rounded-xl border border-line bg-bg-2 px-3.5 text-sm text-fg placeholder:text-fg-3 transition-colors duration-150 focus:border-lime-line focus:outline-none focus:ring-2 focus:ring-lime/15 disabled:opacity-60 aria-[invalid=true]:border-negative/60";

export function TextInput({ className, invalid, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input className={cn(CONTROL, className)} aria-invalid={invalid || undefined} {...rest} />;
}

export function TextArea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(CONTROL, "h-auto min-h-24 resize-y py-2.5", className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select className={cn(CONTROL, "appearance-none pr-9", className)} {...rest}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-3" aria-hidden />
    </div>
  );
}

interface AmountInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "size"> {
  /** Minor units, or null while the field is empty or invalid. */
  value: number | null;
  onChange: (minor: number | null) => void;
  symbol?: string;
  size?: "md" | "lg";
  invalid?: boolean;
}

/**
 * Money input that groups digits the Indian way while typing and understands
 * shorthand such as "12k", "1.5 lakh" and "2 crore".
 */
export function AmountInput({ value, onChange, symbol = "₹", size = "md", className, invalid, ...rest }: AmountInputProps) {
  const [text, setText] = useState(value === null ? "" : formatAmountInput(value));
  // The last value this field reported; only outside changes reset the text.
  const emitted = useRef<number | null>(value);

  useEffect(() => {
    if (value !== emitted.current) {
      emitted.current = value;
      setText(value === null ? "" : formatAmountInput(value));
    }
  }, [value]);

  return (
    <div className="relative">
      <span className={cn("pointer-events-none absolute left-3.5 -translate-y-1/2 text-fg-3", size === "lg" ? "top-1/2 text-xl" : "top-1/2")} aria-hidden>
        {symbol}
      </span>
      <input
        inputMode="decimal"
        autoComplete="off"
        enterKeyHint="done"
        placeholder="0"
        aria-invalid={invalid || undefined}
        className={cn(CONTROL, "tnum pl-8", size === "lg" && "h-14 text-2xl font-medium", className)}
        value={text}
        onChange={(event) => {
          const raw = event.target.value;
          const parsed = parseAmountInput(raw);
          emitted.current = parsed;
          setText(parsed === null ? raw : formatAmountTyping(raw));
          onChange(parsed);
        }}
        {...rest}
      />
    </div>
  );
}

export function SearchInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-3" aria-hidden />
      <input type="search" className={cn(CONTROL, "pl-10 [&::-webkit-search-cancel-button]:hidden")} {...rest} />
    </div>
  );
}

interface SegmentedProps<T extends string> {
  options: Array<{ value: T; label: ReactNode }>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
  size?: "sm" | "md";
  ariaLabel?: string;
}

/** Inline choice between a few options. */
export function Segmented<T extends string>({ options, value, onChange, className, size = "md", ariaLabel }: SegmentedProps<T>) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cn("inline-flex max-w-full overflow-x-auto rounded-full border border-line bg-bg-2 p-1", className)}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "cursor-pointer whitespace-nowrap rounded-full font-medium transition-colors duration-150",
              size === "sm" ? "px-3 py-1 text-xs" : "px-3.5 py-1.5 text-sm",
              active ? "bg-surface-3 text-fg" : "text-fg-3 hover:text-fg-2"
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  className?: string;
}

/** Switch used for settings. */
export function Toggle({ checked, onChange, label, description, disabled, className }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label === "" ? "Enabled" : undefined}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn("flex w-full cursor-pointer items-center justify-between gap-4 py-3 text-left disabled:cursor-not-allowed disabled:opacity-50", className)}
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium text-fg">{label}</span>
        {description ? <span className="mt-0.5 block text-xs text-fg-3">{description}</span> : null}
      </span>
      <span className={cn("relative h-7 w-12 shrink-0 rounded-full border transition-colors duration-200", checked ? "border-lime bg-lime" : "border-line-strong bg-surface-3")}>
        <span
          className={cn("absolute top-[2px] h-[22px] w-[22px] rounded-full shadow transition-[left,background-color] duration-200", checked ? "left-[22px] bg-ink" : "left-[2px] bg-fg")}
        />
      </span>
    </button>
  );
}
