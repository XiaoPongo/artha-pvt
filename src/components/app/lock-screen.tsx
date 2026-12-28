"use client";

import { useEffect, useState } from "react";
import { Delete, Fingerprint, Lock } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/feedback";
import { useAppStore } from "@/lib/app/store";
import { useSettingsValue } from "@/lib/db/queries";
import { PIN_LENGTH, lockoutRemainingMs, verifyPin } from "@/lib/security/pin";
import { unlockWithBiometric } from "@/lib/security/biometric";
import { cn } from "@/lib/utils/misc";

/** `null` leaves the bottom-left slot empty; `"back"` deletes the last digit. */
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", null, "0", "back"];

/** Full-screen PIN pad shown whenever the app lock is engaged. */
export function LockScreen() {
  const { settings } = useSettingsValue();
  const setLocked = useAppStore((state) => state.setLocked);
  const [pin, setPin] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waitMs, setWaitMs] = useState(0);

  // A lockout from earlier failed attempts keeps counting after a reload.
  useEffect(() => {
    let live = true;
    lockoutRemainingMs().then((remaining) => {
      if (live && remaining > 0) setWaitMs(remaining);
    });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (waitMs <= 0) return;
    const timer = window.setTimeout(() => setWaitMs(Math.max(0, waitMs - 500)), 500);
    return () => window.clearTimeout(timer);
  }, [waitMs]);

  useEffect(() => {
    if (pin.length !== PIN_LENGTH) return;
    let live = true;
    setChecking(true);
    verifyPin(pin)
      .then((result) => {
        if (!live) return;
        if (result.ok) {
          setLocked(false);
        } else {
          setError(result.retryAfterMs >= 1000 ? `Too many attempts. Try again in ${Math.ceil(result.retryAfterMs / 1000)} s.` : "That PIN is not right. Try again.");
          if (result.retryAfterMs >= 1000) setWaitMs(result.retryAfterMs);
          setPin("");
        }
      })
      .finally(() => {
        if (live) setChecking(false);
      });
    return () => {
      live = false;
    };
  }, [pin, setLocked]);

  function press(key: string) {
    setError(null);
    if (key === "back") setPin((current) => current.slice(0, -1));
    else if (pin.length < PIN_LENGTH) setPin((current) => current + key);
  }

  async function useBiometrics() {
    if (await unlockWithBiometric()) setLocked(false);
    else toast("Biometric unlock was not completed", { body: "Use your PIN instead.", tone: "info" });
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-bg px-6 text-fg">
      <div className="flex flex-col items-center">
        <span className="text-lime">
          <BrandMark className="h-12 w-12" />
        </span>
        <h1 className="mt-6 text-xl font-semibold">Locked</h1>
        <p className="mt-1.5 text-center text-sm text-fg-3">Enter your PIN to open ARTHA.</p>
        <div className="mt-6 flex gap-3" aria-label={`${pin.length} of ${PIN_LENGTH} digits entered`}>
          {Array.from({ length: PIN_LENGTH }, (_, index) => (
            <span key={index} className={cn("h-3 w-3 rounded-full border transition-colors", index < pin.length ? "border-lime bg-lime" : error ? "border-negative" : "border-line-strong")} />
          ))}
        </div>
        <p className="mt-3 h-5 text-center text-xs text-negative" role="alert">
          {error ?? ""}
        </p>
      </div>

      <div className="mt-2 grid w-full max-w-xs grid-cols-3 gap-2" role="group" aria-label="PIN pad">
        {KEYS.map((key, index) =>
          key === null ? (
            <div key={`spacer-${index}`} />
          ) : key === "back" ? (
            <button key="back" type="button" onClick={() => press("back")} aria-label="Delete last digit" className="flex h-16 cursor-pointer items-center justify-center rounded-2xl text-fg-3 transition-colors hover:bg-surface-2 hover:text-fg">
              <Delete className="h-6 w-6" aria-hidden />
            </button>
          ) : (
            <button
              key={key}
              type="button"
              disabled={checking || waitMs > 0}
              onClick={() => press(key)}
              className="h-16 cursor-pointer rounded-2xl border border-line bg-surface text-2xl font-medium text-fg transition-colors hover:border-line-strong active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {key}
            </button>
          )
        )}
      </div>

      <div className="mt-6 flex h-12 items-center">
        {waitMs > 0 ? (
          <span className="inline-flex items-center gap-2 text-sm text-fg-3">
            <Lock className="h-4 w-4" aria-hidden />
            Try again in {Math.ceil(waitMs / 1000)} s
          </span>
        ) : settings?.biometricEnabled ? (
          <Button variant="secondary" icon={<Fingerprint className="h-5 w-5" aria-hidden />} onClick={() => void useBiometrics()}>
            Use biometrics
          </Button>
        ) : null}
      </div>
    </div>
  );
}
