import { cn } from "@/lib/utils/misc";

/**
 * The ARTHA mark: a geometric reading of the Devanagari letter "अ" (the first
 * sound of "artha") — headline, stem and loop — drawn with a few strokes so it
 * stays crisp from a favicon to a splash screen.
 */
export function BrandMark({ className, tone = "lime" }: { className?: string; tone?: "lime" | "ink" }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={cn("h-8 w-8", className)} role="img" aria-label="ARTHA">
      <g stroke={tone === "lime" ? "currentColor" : "#0B0E0A"} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 8.4h18" />
        <path d="M21 8.4v15.4" />
        <circle cx="13.2" cy="14.6" r="4.9" />
        <path d="M21 23.8c-3 0-5.2-1.6-5.2-4.2" />
      </g>
    </svg>
  );
}

export function BrandLockup({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <span className="text-lime">
        <BrandMark className="h-7 w-7" />
      </span>
      {compact ? null : (
        <span className="flex flex-col leading-none">
          <span className="text-base font-semibold tracking-[0.22em] text-fg">ARTHA</span>
          <span className="mt-1 text-[10px] font-medium tracking-wide text-fg-3">Your money. Your purpose.</span>
        </span>
      )}
    </span>
  );
}
