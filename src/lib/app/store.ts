/**
 * Ephemeral interface state. Nothing here is financial data: the ledger lives
 * in IndexedDB and preferences in the settings table. This store only holds
 * what is on screen right now.
 */
import { create } from "zustand";
import type { PeriodKind } from "@/lib/reporting/engine";

export interface PeriodSelection {
  kind: PeriodKind;
  from: string;
  to: string;
}

export const DEFAULT_PERIOD: PeriodSelection = { kind: "month", from: "", to: "" };

interface AppStore {
  entryOpen: boolean;
  entryPrefill: string | null;
  openEntry: (prefill?: string) => void;
  closeEntry: () => void;
  /** True while the app lock screen is shown. */
  locked: boolean;
  setLocked: (locked: boolean) => void;
  period: PeriodSelection;
  setPeriod: (period: PeriodSelection) => void;
}

export const useAppStore = create<AppStore>((set) => ({
  entryOpen: false,
  entryPrefill: null,
  openEntry: (prefill) => set({ entryOpen: true, entryPrefill: prefill ?? null }),
  closeEntry: () => set({ entryOpen: false, entryPrefill: null }),
  locked: false,
  setLocked: (locked) => set({ locked }),
  period: DEFAULT_PERIOD,
  setPeriod: (period) => set({ period })
}));
