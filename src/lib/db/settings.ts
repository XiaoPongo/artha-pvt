/** Application settings stored in IndexedDB (never in localStorage). */
import type { AppSettings } from "@/types/finance";
import { COUNTRIES, DEFAULT_CURRENCY } from "@/config/currencies";
import { getDb } from "./schema";
import { settingsPatchSchema, type SettingsPatch } from "@/lib/validation/schemas";
import { now } from "@/lib/utils/misc";

export const ONBOARDING_STEPS = 10;

export function defaultSettings(): AppSettings {
  const country = COUNTRIES[0]!;
  const stamp = now();
  return {
    id: "app",
    country: country.code,
    baseCurrency: DEFAULT_CURRENCY,
    locale: country.locale,
    fyStartMonth: country.fyStartMonth,
    paydayDay: 1,
    monthlyIncomeMinor: null,
    onboardingComplete: false,
    onboardingStep: 0,
    demoData: false,
    lockEnabled: false,
    pinHash: null,
    pinSalt: null,
    biometricEnabled: false,
    memoryEnabled: true,
    selectedModelId: null,
    companionIntroSeen: false,
    createdAt: stamp,
    updatedAt: stamp
  };
}

/**
 * Reads the settings row. Returns the defaults without writing when the row is
 * missing: this runs inside Dexie live queries, which are read-only. The row
 * is created by the first `updateSettings` call (onboarding or any change).
 */
export async function getSettings(): Promise<AppSettings> {
  const db = getDb();
  const existing = await db.settings.get("app");
  return existing ?? defaultSettings();
}

export async function updateSettings(patch: SettingsPatch): Promise<AppSettings> {
  const parsed = settingsPatchSchema.parse(patch);
  const db = getDb();
  const current = await getSettings();
  const next: AppSettings = { ...current, ...parsed, id: "app", updatedAt: now() };
  await db.settings.put(next);
  return next;
}

export async function applyCountryProfile(code: string): Promise<AppSettings | null> {
  const profile = COUNTRIES.find((c) => c.code === code);
  if (!profile) return null;
  return updateSettings({ country: profile.code, baseCurrency: profile.currency, locale: profile.locale, fyStartMonth: profile.fyStartMonth });
}
