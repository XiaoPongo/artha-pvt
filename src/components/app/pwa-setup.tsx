"use client";

import { useEffect } from "react";
import { promptInstall, useInstallStore, type BeforeInstallPromptEvent } from "@/lib/pwa/install";
import { toast } from "@/components/ui/feedback";

/**
 * Registers the service worker and listens for the install prompt. Mounted once
 * from the app shell; no visible output of its own.
 */
export function PwaSetup() {
  const setPrompt = useInstallStore((state) => state.setPrompt);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", () => setPrompt(null));

    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .then((registration) => {
          registration.addEventListener("updatefound", () => {
            const worker = registration.installing;
            worker?.addEventListener("statechange", () => {
              if (worker.state === "installed" && navigator.serviceWorker.controller) {
                toast("A new version of ARTHA is ready", {
                  body: "Reload to pick it up.",
                  tone: "info"
                });
                worker.postMessage("SKIP_WAITING");
              }
            });
          });
        })
        .catch(() => undefined);
    }

    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, [setPrompt]);

  return null;
}

/** Button that offers installation when the browser allows it. */
export function InstallButton({ label = "Install the app" }: { label?: string }) {
  const prompt = useInstallStore((state) => state.prompt);
  if (!prompt) return null;
  return (
    <button
      type="button"
      onClick={() => void promptInstall()}
      className="cursor-pointer rounded-full bg-lime px-5 py-3 text-sm font-semibold text-ink transition-transform active:scale-[0.97]"
    >
      {label}
    </button>
  );
}
