"use client";

import { useState } from "react";
import { PIN_LENGTH, changePin, setPin } from "@/lib/security/pin";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/misc";

interface PinFormProps {
  onSaved: () => void;
  onCancel: () => void;
  /** "change" first asks for the current PIN before a new one is accepted. */
  mode?: "set" | "change";
}

/** Sets or changes a PIN: prove the current one (when changing), choose, repeat. */
export function PinForm({ onSaved, onCancel, mode = "set" }: PinFormProps) {
  const [stage, setStage] = useState<"current" | "choose" | "repeat">(mode === "change" ? "current" : "choose");
  const [current, setCurrent] = useState("");
  const [first, setFirst] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const labels = {
    current: { title: "Enter your current PIN", hint: "Changing the PIN needs the one you already use." },
    choose: { title: "Choose a 4-digit PIN", hint: "You will enter it each time ARTHA opens. It never leaves this device." },
    repeat: { title: "Repeat the PIN", hint: "Once more to confirm." }
  } as const;

  const complete = (digits: string): void => {
    if (stage === "choose") {
      if (new Set(digits).size === 1) {
        setError("Pick four digits that are not all the same.");
        setValue("");
        return;
      }
      setFirst(digits);
      setStage("repeat");
      setValue("");
      setError(null);
      return;
    }
    if (digits !== first) {
      setError("The PINs do not match. Try again.");
      setValue("");
      return;
    }
    setBusy(true);
    const save = mode === "change" && current ? changePin(current, digits) : setPin(digits).then(() => undefined);
    save
      .then((result) => {
        if (result && typeof result === "object" && "ok" in result && !result.ok) {
          setError(result.error ?? "The PIN could not be changed.");
          setStage("current");
          setCurrent("");
          setValue("");
          return;
        }
        onSaved();
      })
      .catch(() => setError("The PIN could not be saved on this device."))
      .finally(() => setBusy(false));
  };

  const verifyCurrent = (digits: string): void => {
    setBusy(true);
    // Only remember the typed PIN; it is verified when the new one is saved,
    // so a wrong current PIN can never replace the lock.
    setCurrent(digits);
    setStage("choose");
    setValue("");
    setError(null);
    setBusy(false);
  };

  return (
    <div className="flex flex-col items-stretch gap-4 rounded-2xl border border-line bg-bg-2 p-5">
      <div>
        <p className="text-sm font-medium text-fg">{labels[stage].title}</p>
        <p className="mt-1 text-xs text-fg-3">{labels[stage].hint}</p>
      </div>
      <input
        value={value}
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-label={labels[stage].title}
        aria-invalid={!!error || undefined}
        maxLength={PIN_LENGTH}
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, "").slice(0, PIN_LENGTH);
          setValue(digits);
          if (digits.length === PIN_LENGTH) {
            if (stage === "current") verifyCurrent(digits);
            else complete(digits);
          }
        }}
        className="tnum h-14 w-full rounded-xl border border-line bg-bg px-4 text-center text-2xl font-semibold tracking-[0.9em] text-fg placeholder:text-fg-3 focus:border-lime-line focus:outline-none focus:ring-2 focus:ring-lime/15"
        placeholder="••••"
        type={stage === "current" ? "password" : "text"}
      />
      <p className={cn("min-h-4 text-xs", error ? "text-negative" : "text-fg-3")} role={error ? "alert" : undefined}>
        {error ?? (stage === "repeat" ? "Once more to confirm." : "")}
      </p>
      <div className="flex gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
