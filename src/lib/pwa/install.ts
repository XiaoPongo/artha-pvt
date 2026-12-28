"use client";

/**
 * Installation state. The browser fires `beforeinstallprompt` once it thinks
 * the app is installable; we hold the event so any button can offer the
 * install, and expose whether ARTHA is already running standalone.
 */

import { create } from "zustand";

/** Minimal shape of the browser's deferred install prompt. */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface InstallState {
  /** The deferred prompt, present while the app can be installed from here. */
  prompt: BeforeInstallPromptEvent | null;
  setPrompt: (prompt: BeforeInstallPromptEvent | null) => void;
}

export const useInstallStore = create<InstallState>((set) => ({
  prompt: null,
  setPrompt: (prompt) => set({ prompt })
}));

export interface InstallOutcome {
  accepted: boolean;
  platform?: string;
}

/** Shows the browser install prompt when one is available. */
export async function promptInstall(): Promise<InstallOutcome> {
  const { prompt } = useInstallStore.getState();
  if (!prompt) return { accepted: false };
  await prompt.prompt();
  const choice = await prompt.userChoice;
  useInstallStore.getState().setPrompt(null);
  return { accepted: choice.outcome === "accepted", platform: choice.platform };
}

/** True while the page is running as an installed app. */
export function isInstalled(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

export function supportsInstall(): boolean {
  return typeof window !== "undefined" && "BeforeInstallPromptEvent" in window;
}
