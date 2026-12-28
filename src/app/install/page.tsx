"use client";

import { useState, useEffect } from "react";

import { Apple, Globe, Monitor, Smartphone } from "lucide-react";
import { SiteHeader, SiteFooter, CtaRow } from "@/components/marketing/site-chrome";
import { useInstallStore, supportsInstall, isInstalled } from "@/lib/pwa/install";
import { installMethod, isIos } from "@/lib/pwa/standalone";

export default function InstallPage() {
  // Browser capabilities differ between the prerendered page and the live
  // browser, so they are read after mounting; the static HTML stays neutral.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const method = mounted ? installMethod() : "chrome";
  const canInstall = mounted ? supportsInstall() : false;

  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <SiteHeader />
      <main className="flex-1">
        <section className="mx-auto max-w-3xl px-5 pt-16 pb-8 sm:pt-24">
          <p className="mono-label text-lime">Install</p>
          <h1 className="mt-3 text-4xl font-semibold tracking-tight text-fg sm:text-5xl">Put ARTHA where your money lives.</h1>
          <p className="mt-4 text-base leading-relaxed text-fg-2">
            ARTHA is a progressive web app: install it from the browser and it opens in its own window, works offline, and keeps your data on the device.
          </p>
          {isInstalled() ? (
            <p className="mt-4 rounded-2xl border border-lime-line bg-lime/5 px-4 py-3 text-sm text-fg-2">
              You are already running ARTHA as an installed app — there is nothing more to do.
            </p>
          ) : (
            <div className="mt-6">
              <CtaRow primary="Install ARTHA now" />
            </div>
          )}
        </section>

        <section className="mx-auto max-w-3xl px-5 pb-16">
          <ol className="flex flex-col gap-3">
            <li className="rounded-2xl border border-line bg-surface p-5">
              <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                <Smartphone className="h-4 w-4 text-lime" aria-hidden /> Android — Chrome, Edge, Brave
              </p>
              <p className="mt-2 text-sm leading-relaxed text-fg-3">
                Tap the install button above, or open the browser menu and choose “Install app”. ARTHA appears in your app drawer with its own icon.
              </p>
            </li>
            <li className="rounded-2xl border border-line bg-surface p-5">
              <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                <Apple className="h-4 w-4 text-lime" aria-hidden /> iPhone and iPad — Safari
              </p>
              <ol className="mt-2 flex flex-col gap-1 text-sm leading-relaxed text-fg-3">
                <li>1. Open this website in Safari.</li>
                <li>2. Tap the Share button in the toolbar.</li>
                <li>3. Scroll down and tap “Add to Home Screen”.</li>
                <li>4. Tap Add, then open ARTHA from your home screen.</li>
              </ol>
            </li>
            <li className="rounded-2xl border border-line bg-surface p-5">
              <p className="flex items-center gap-2 text-sm font-semibold text-fg">
                <Monitor className="h-4 w-4 text-lime" aria-hidden /> Desktop — Chrome and Edge
              </p>
              <p className="mt-2 text-sm leading-relaxed text-fg-3">
                Look for the install icon in the address bar, or use the install button above. ARTHA opens in its own window without browser controls.
              </p>
            </li>
          </ol>
          {!canInstall && !isIos() ? (
            <p className="mt-4 text-xs text-fg-3">Your browser has not offered an install prompt yet. A few browsers need a second visit, or the option lives in the browser menu under “Install app”.</p>
          ) : null}
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
