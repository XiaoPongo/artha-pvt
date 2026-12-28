/**
 * App lock secrets. The PIN is stretched with PBKDF2 and only its hash and a
 * random salt are stored, in IndexedDB. Neither is ever included in backups.
 * Failed attempts slow down progressively and that state survives a reload.
 */
import { getMeta, setMeta } from "@/lib/db/schema";
import { getSettings, updateSettings } from "@/lib/db/settings";
import { removeBiometric } from "@/lib/security/biometric";

const ITERATIONS = 150_000;
const FAILURES_KEY = "lock.failures";
const LOCKOUT_KEY = "lock.lockedUntil";

export const PIN_LENGTH = 4;
/** Delay after each failed attempt, in seconds; the last value repeats. */
const DELAYS = [0, 1, 2, 4, 8, 15, 30, 60];

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array {
  return new Uint8Array(hex.match(/.{2}/g)?.map((pair) => parseInt(pair, 16)) ?? []);
}

export function randomSalt(): string {
  return toHex(crypto.getRandomValues(new Uint8Array(16)));
}

export async function hashPin(pin: string, saltHex: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(`artha-pin:${pin}`), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromHex(saltHex) as BufferSource, iterations: ITERATIONS, hash: "SHA-256" }, key, 256);
  return toHex(new Uint8Array(bits));
}

/** Sets (or replaces) the PIN and turns the lock on. Only four digits, never
 * anything else: the length is what the lock screen assumes. */
export async function setPin(pin: string): Promise<void> {
  if (!/\d{4}/.test(pin) || pin.length !== PIN_LENGTH) throw new Error("The PIN must be exactly four digits");
  const salt = randomSalt();
  const pinHash = await hashPin(pin, salt);
  await updateSettings({ pinHash, pinSalt: salt, lockEnabled: true });
  await setMeta(FAILURES_KEY, 0);
  await setMeta(LOCKOUT_KEY, 0);
}

/** Replaces the PIN after proving knowledge of the current one. */
export async function changePin(currentPin: string, nextPin: string): Promise<{ ok: boolean; error?: string }> {
  if (!/\d{4}/.test(nextPin) || nextPin.length !== PIN_LENGTH) return { ok: false, error: "The new PIN must be exactly four digits" };
  const settings = await getSettings();
  if (!settings.pinHash || !settings.pinSalt) return { ok: false, error: "No PIN is set yet" };
  if (!(await verifyPin(currentPin)).ok) return { ok: false, error: "That is not the current PIN" };
  await setPin(nextPin);
  return { ok: true };
}

export async function clearPin(): Promise<void> {
  await updateSettings({ pinHash: null, pinSalt: null, lockEnabled: false, biometricEnabled: false });
  await setMeta(FAILURES_KEY, 0);
  await setMeta(LOCKOUT_KEY, 0);
  await removeBiometric();
}

/** True while a previous failed attempt still blocks the next try. */
export async function lockoutRemainingMs(): Promise<number> {
  const until = await getMeta<number>(LOCKOUT_KEY, 0);
  return Math.max(0, until - Date.now());
}

/** Compares in time independent of where the hashes differ. */
function sameHash(a: string, b: string): boolean {
  let difference = 0;
  for (let index = 0; index < Math.max(a.length, b.length); index++) difference |= (a.charCodeAt(index) ?? 0) ^ (b.charCodeAt(index) ?? 0);
  return difference === 0;
}

export async function verifyPin(pin: string): Promise<{ ok: boolean; retryAfterMs: number }> {
  const settings = await getSettings();
  if (!settings.pinHash || !settings.pinSalt) return { ok: true, retryAfterMs: 0 };
  const remaining = await lockoutRemainingMs();
  if (remaining > 0) return { ok: false, retryAfterMs: remaining };
  const candidate = await hashPin(pin, settings.pinSalt);
  if (sameHash(candidate, settings.pinHash)) {
    await setMeta(FAILURES_KEY, 0);
    await setMeta(LOCKOUT_KEY, 0);
    return { ok: true, retryAfterMs: 0 };
  }
  const failures = (await getMeta<number>(FAILURES_KEY, 0)) + 1;
  const delay = (DELAYS[Math.min(failures, DELAYS.length - 1)] ?? DELAYS[DELAYS.length - 1] ?? 60) * 1000;
  await setMeta(FAILURES_KEY, failures);
  await setMeta(LOCKOUT_KEY, Date.now() + delay);
  return { ok: false, retryAfterMs: delay };
}
