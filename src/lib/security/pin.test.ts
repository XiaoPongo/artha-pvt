/**
 * App-lock security tests: PIN hashing, format enforcement, throttling and
 * the change-PIN proof-of-knowledge flow. Runs against fake-indexeddb, which
 * is exactly where the lock state lives.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/lib/db/schema";
import { getSettings } from "@/lib/db/settings";
import { changePin, clearPin, hashPin, lockoutRemainingMs, randomSalt, setPin, verifyPin } from "./pin";

describe("PIN authentication", () => {
  beforeEach(async () => {
    await getDb().settings.put({ ...(await getSettings()), id: "app" });
  });

  it("hashes with a per-PIN random salt and never stores the PIN", async () => {
    const salt = randomSalt();
    const hash = await hashPin("1234", salt);
    expect(hash).not.toContain("1234");
    expect(hash).toHaveLength(64);
    // Same PIN + different salt → different hash (salt is actually used).
    expect(await hashPin("1234", randomSalt())).not.toBe(hash);
    // Same PIN + same salt → same hash (deterministic).
    expect(await hashPin("1234", salt)).toBe(hash);
  });

  it("accepts only exactly four digits", async () => {
    await expect(setPin("12")).rejects.toThrow();
    await expect(setPin("12345")).rejects.toThrow();
    await expect(setPin("abcd")).rejects.toThrow();
    await expect(setPin("12 4")).rejects.toThrow();
    await setPin("4321");
    const settings = await getSettings();
    expect(settings.pinHash).toBeTruthy();
    expect(settings.pinSalt).toBeTruthy();
    expect(settings.lockEnabled).toBe(true);
  });

  it("verifies the correct PIN and rejects a wrong one", async () => {
    await setPin("4321");
    expect(await verifyPin("4321")).toMatchObject({ ok: true });
    const wrong = await verifyPin("1234");
    expect(wrong.ok).toBe(false);
    // Progressive delay state was written and survives a reload.
    expect(await lockoutRemainingMs()).toBeGreaterThan(0);
  });

  it("locks out progressively and recovers after the wait", async () => {
    await setPin("9999");
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const result = await verifyPin("0000");
      expect(result.ok).toBe(false);
    }
    const blocked = await lockoutRemainingMs();
    expect(blocked).toBeGreaterThan(0);
    // A further attempt while locked out fails without touching the hash.
    expect((await verifyPin("9999")).ok).toBe(false);
    // Simulate the wait passing.
    await getDb().meta.put({ key: "lock.lockedUntil", value: Date.now() - 1 });
    expect(await verifyPin("9999")).toMatchObject({ ok: true });
    // Success resets the failure counter.
    expect(await lockoutRemainingMs()).toBe(0);
  });

  it("changes the PIN only after proving the current one", async () => {
    await setPin("1357");
    const wrong = await changePin("0000", "2468");
    expect(wrong.ok).toBe(false);
    expect(wrong.error).toContain("current PIN");
    // A wrong "current PIN" counts as a failed attempt: the lock is engaged.
    expect(await lockoutRemainingMs()).toBeGreaterThan(0);
    await getDb().meta.put({ key: "lock.lockedUntil", value: 0 });
    // The old PIN still works; the new one does not.
    expect((await verifyPin("1357")).ok).toBe(true);
    expect((await verifyPin("2468")).ok).toBe(false);
    // That last failed attempt engaged the throttle again; let it pass.
    await getDb().meta.put({ key: "lock.lockedUntil", value: 0 });
    const right = await changePin("1357", "2468");
    expect(right.ok).toBe(true);
    expect((await verifyPin("2468")).ok).toBe(true);
    expect((await verifyPin("1357")).ok).toBe(false);
  });

  it("clearing the PIN also disables biometrics state", async () => {
    await setPin("1357");
    await clearPin();
    const settings = await getSettings();
    expect(settings.pinHash).toBeNull();
    expect(settings.pinSalt).toBeNull();
    expect(settings.lockEnabled).toBe(false);
    expect(settings.biometricEnabled).toBe(false);
  });

  it("the raw PIN never appears anywhere in the database", async () => {
    await setPin("7410");
    const dump = JSON.stringify({
      settings: await getDb().settings.toArray(),
      meta: await getDb().meta.toArray(),
      audit: await getDb().audit.toArray()
    });
    expect(dump).not.toContain("7410");
  });
});
