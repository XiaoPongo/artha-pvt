"use client";

import Link from "next/link";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { InstallButton } from "@/components/app/pwa-setup";
import { isStandalone } from "@/lib/pwa/standalone";
import { cn } from "@/lib/utils/misc";

const LINKS = [
  { href: "/features", label: "Features" },
  { href: "/how-it-works", label: "How it works" },
  { href: "/privacy", label: "Privacy" }
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-40 border-b border-line/60 bg-bg/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
        <Link href="/" aria-label="ARTHA home" className="flex items-center gap-2.5">
          <span className="text-lime">
            <BrandMark className="h-7 w-7" />
          </span>
          <span className="text-base font-semibold tracking-[0.22em] text-fg">ARTHA</span>
        </Link>
        <nav className="hidden items-center gap-8 md:flex" aria-label="Site">
          {LINKS.map((link) => (
            <Link key={link.href} href={link.href} className="text-sm text-fg-2 transition-colors hover:text-fg">
              {link.label}
            </Link>
          ))}
          <Link href="/install" className="text-sm font-medium text-lime transition-colors hover:text-lime-2">
            Install
          </Link>
          <InstallButton label="Install app" />
        </nav>
        <button type="button" className="cursor-pointer text-fg-2 md:hidden" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <X className="h-6 w-6" aria-hidden /> : <Menu className="h-6 w-6" aria-hidden />}
        </button>
      </div>
      {open ? (
        <nav className="border-t border-line bg-bg px-5 py-4 md:hidden" aria-label="Site, small screens">
          <div className="flex flex-col gap-4">
            {LINKS.map((link) => (
              <Link key={link.href} href={link.href} className="text-sm text-fg-2" onClick={() => setOpen(false)}>
                {link.label}
              </Link>
            ))}
            <Link href="/install" className="text-sm font-medium text-lime" onClick={() => setOpen(false)}>
              Install
            </Link>
          </div>
        </nav>
      ) : null}
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-bg-2">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-12 sm:flex-row sm:justify-between">
        <div className="max-w-sm">
          <div className="flex items-center gap-2.5">
            <span className="text-lime">
              <BrandMark className="h-6 w-6" />
            </span>
            <span className="text-sm font-semibold tracking-[0.22em] text-fg">ARTHA</span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-fg-3">A personal finance operating system that runs on your device. Your ledger never leaves it.</p>
        </div>
        <nav className="grid grid-cols-2 gap-8 sm:gap-16" aria-label="Footer">
          <div className="flex flex-col gap-2.5">
            <p className="mono-label">Explore</p>
            <Link href="/features" className="text-sm text-fg-2 hover:text-fg">Features</Link>
            <Link href="/how-it-works" className="text-sm text-fg-2 hover:text-fg">How it works</Link>
            <Link href="/install" className="text-sm text-fg-2 hover:text-fg">Install</Link>
          </div>
          <div className="flex flex-col gap-2.5">
            <p className="mono-label">About</p>
            <Link href="/privacy" className="text-sm text-fg-2 hover:text-fg">Privacy</Link>
            <span className="text-sm text-fg-3">Made in India</span>
            <span className="text-sm text-fg-3">© 2026 ARTHA</span>
          </div>
        </nav>
      </div>
      <p className="pb-6 text-center text-xs text-fg-3">Your money. Your purpose.</p>
    </footer>
  );
}

export function CtaRow({ primary = "Install the app" }: { primary?: string }) {
  if (isStandalone()) {
    return (
      <Link
        href="/app/home"
        className="inline-flex items-center gap-2 rounded-full bg-lime px-6 py-3 text-sm font-semibold text-ink transition-transform active:scale-[0.97]"
      >
        Open ARTHA
      </Link>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <InstallButton label={primary} />
      <Link
        href="/install"
        className="inline-flex items-center gap-2 rounded-full border border-line-strong px-6 py-3 text-sm font-medium text-fg transition-colors hover:border-lime-line hover:text-lime"
      >
        Other ways to install
      </Link>
    </div>
  );
}

export function Section({
  eyebrow,
  title,
  body,
  children,
  className,
  reverse
}: {
  eyebrow: string;
  title: string;
  body: string;
  children?: React.ReactNode;
  className?: string;
  reverse?: boolean;
}) {
  return (
    <section className={cn("mx-auto flex max-w-6xl flex-col gap-8 px-5 py-16 sm:py-24 lg:flex-row lg:items-center lg:gap-16", className)}>
      <div className={cn("min-w-0 flex-1", reverse && "lg:order-2")}>
        <p className="mono-label text-lime">{eyebrow}</p>
        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">{title}</h2>
        <p className="mt-4 max-w-lg text-base leading-relaxed text-fg-2">{body}</p>
      </div>
      <div className={cn("min-w-0 flex-1", reverse && "lg:order-1")}>{children}</div>
    </section>
  );
}
