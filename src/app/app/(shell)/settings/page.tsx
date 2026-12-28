"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Cpu, Database, Download, HardDrive, ShieldCheck, Sparkles, Trash2, Upload, User, WifiOff } from "lucide-react";
import { COUNTRIES } from "@/config/currencies";
import { getDb, getMeta, persistentStorageStatus, requestPersistentStorage, setMeta } from "@/lib/db/schema";
import { applyCountryProfile, updateSettings } from "@/lib/db/settings";
import { useSettingsValue, useLedger } from "@/lib/db/queries";
import { useAiStore } from "@/lib/ai/runtime/store";
import { modelById } from "@/lib/ai/runtime/models";
import { formatBytes } from "@/lib/ai/runtime/protocol";
import { buildBackup, deleteAllData, downloadJson, restoreBackup, validateBackup, type BackupValidation } from "@/lib/import-export/backup";
import { listImportBatches, removeImportBatch } from "@/lib/import-export/import";
import type { ImportBatch } from "@/types/finance";
import { hasDemoData, removeDemoData, seedDemoData } from "@/lib/demo/seed";
import { clearPin, setPin } from "@/lib/security/pin";
import { biometricAvailable, registerBiometric, removeBiometric } from "@/lib/security/biometric";
import { isStandalone } from "@/lib/pwa/standalone";
import { formatMoney, parseDecimalToMinor } from "@/lib/finance/money";
import { todayKey } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Field, Select, TextInput, Toggle } from "@/components/ui/field";
import { Pill, toast } from "@/components/ui/feedback";
import { ConfirmDialog } from "@/components/ui/sheet";
import { PinForm } from "@/components/app/pin-form";

export default function SettingsPage() {
  const { settings, update } = useSettingsValue();
  const { data, ready } = useLedger();
  const ai = useAiStore();
  const [name, setName] = useState("");
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [bioAvailable, setBioAvailable] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [demo, setDemo] = useState(false);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [confirmDemo, setConfirmDemo] = useState<"remove" | "load" | null>(null);
  const [restoreState, setRestoreState] = useState<{ validation: BackupValidation; file: File } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void getMeta<string | null>("user.name", null).then((value) => setName(value ?? ""));
    void persistentStorageStatus().then((status) => setPersisted(status.persisted));
    void biometricAvailable().then(setBioAvailable);
    void listImportBatches().then(setBatches);
    void hasDemoData().then(setDemo);
  }, []);

  if (!settings) {
    return (
      <div className="flex items-center justify-center py-20" aria-busy="true">
        <Sparkles className="h-6 w-6 animate-spin text-fg-3" aria-hidden />
      </div>
    );
  }

  async function saveName() {
    await setMeta("user.name", name.trim() || null);
    toast("Name saved", { tone: "info" });
  }

  async function enableBiometrics(next: boolean) {
    if (next) {
      const ok = await registerBiometric();
      if (ok) await update({ biometricEnabled: true });
      else toast("The device could not set up biometrics", { body: "The browser or device does not expose the keys ARTHA needs to verify the unlock locally.", tone: "info" });
    } else {
      await removeBiometric();
      await update({ biometricEnabled: false });
    }
  }

  async function pickRestoreFile(file: File) {
    const text = await file.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      toast("That file is not readable", { body: "Choose a backup file you saved from ARTHA.", tone: "error" });
      return;
    }
    const validation = validateBackup(parsed);
    if (!validation.ok) {
      toast("Backup rejected", { body: validation.issues[0] ?? "The file did not pass validation.", tone: "error" });
      return;
    }
    setRestoreState({ validation, file });
  }

  async function runRestore(mode: "replace" | "merge") {
    if (!restoreState) return;
    setBusy(true);
    try {
      const parsed = JSON.parse(await restoreState.file.text());
      const result = await restoreBackup(parsed, { mode });
      toast(
        mode === "replace" ? "Backup restored" : "Backup merged in",
        { body: `${result.restored.transactions} entries, ${result.restored.accounts} accounts, ${result.restored.budgets} budgets.`, tone: "info" }
      );
      setRestoreState(null);
      setBatches(await listImportBatches());
      setDemo(await hasDemoData());
    } catch {
      toast("The restore could not be completed", { tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  const selectedModel = modelById(settings.selectedModelId);

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Settings</h1>
      <div>
        <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">Settings</h2>
        <p className="mt-1 text-sm text-fg-3">Preferences, privacy and your data — all of it stays on this device.</p>
      </div>

      <Card>
        <CardHeader title="Profile" />
        <div className="flex flex-col gap-5">
          <Field label="What should ARTHA call you?" htmlFor="settings-name">
            <div className="flex gap-2">
              <TextInput id="settings-name" value={name} maxLength={40} placeholder="Meera" onChange={(event) => setName(event.target.value)} autoComplete="off" />
              <Button onClick={() => void saveName()}>Save</Button>
            </div>
          </Field>
          <Field label="Country and currency" htmlFor="settings-country" hint="Sets number grouping, dates and the financial year.">
            <Select
              id="settings-country"
              value={settings.country}
              onChange={(event) => {
                void applyCountryProfile(event.target.value).then(() => toast("Profile updated", { tone: "info" }));
              }}
            >
              {COUNTRIES.map((country) => (
                <option key={country.code} value={country.code}>
                  {country.label} · {country.currency}
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Typical monthly income" hint="Used for savings-first budgets and Home." htmlFor="settings-income">
              <TextInput
                id="settings-income"
                inputMode="decimal"
                defaultValue={settings.monthlyIncomeMinor !== null ? String(settings.monthlyIncomeMinor / 100) : ""}
                onBlur={(event) => {
                  const minor = parseDecimalToMinor(event.target.value.trim());
                  void update({ monthlyIncomeMinor: minor !== null && minor > 0 ? minor : null });
                }}
              />
            </Field>
            <Field label="Payday" hint="Day of the month income usually arrives." htmlFor="settings-payday">
              <Select id="settings-payday" value={String(settings.paydayDay)} onChange={(event) => void update({ paydayDay: Number(event.target.value) })}>
                {Array.from({ length: 28 }, (_, index) => (
                  <option key={index + 1} value={index + 1}>
                    {index + 1}
                    {index === 0 ? "st" : index === 1 ? "nd" : index === 2 ? "rd" : "th"}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Privacy and security" />
        <div className="flex flex-col divide-y divide-line">
          <div className="py-1">
            <p className="text-sm font-medium text-fg">App lock</p>
            <p className="mt-0.5 text-xs text-fg-3">A four-digit PIN, asked whenever ARTHA opens. Only a salted hash is stored.</p>
            {settings.lockEnabled ? (
              <div className="mt-3 flex flex-col gap-3">
                {pinOpen ? (
                  <PinForm
                    mode="change"
                    onSaved={() => {
                      setPinOpen(false);
                      toast("PIN changed", { tone: "info" });
                    }}
                    onCancel={() => setPinOpen(false)}
                  />
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone="lime">PIN is on</Pill>
                    <Button size="sm" onClick={() => setPinOpen(true)}>
                      Change PIN
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        void clearPin().then(() => {
                          setPinOpen(false);
                          toast("App lock turned off", { tone: "info" });
                        })
                      }
                    >
                      Turn off
                    </Button>
                  </div>
                )}
              </div>
            ) : pinOpen ? (
              <div className="mt-3">
                <PinForm
                  mode="set"
                  onSaved={() => {
                    setPinOpen(false);
                    toast("App lock is on", { tone: "info" });
                  }}
                  onCancel={() => setPinOpen(false)}
                />
              </div>
            ) : (
              <Button size="sm" className="mt-3" onClick={() => setPinOpen(true)}>
                Set a PIN
              </Button>
            )}
          </div>

          {bioAvailable || settings.biometricEnabled ? (
            <div className="py-1">
              <Toggle
                checked={settings.biometricEnabled}
                onChange={(next) => void enableBiometrics(next)}
                disabled={!settings.lockEnabled}
                label="Quick unlock with biometrics"
                description={settings.lockEnabled ? "Face or fingerprint. The device's answer is verified locally against the credential created here." : "Set a PIN first."}
              />
            </div>
          ) : null}

          <div className="py-1">
            <p className="text-xs leading-relaxed text-fg-3">
              What the lock does and does not do: it asks for the PIN (or biometrics) before ARTHA opens. It is not encryption — your ledger is stored in
              the browser's own storage space, readable by anything with access to this browser profile. For data at rest, rely on your device's full-disk
              encryption and screen lock.
            </p>
          </div>

          <div className="py-3">
            <Toggle
              checked={settings.memoryEnabled}
              onChange={(next) => void update({ memoryEnabled: next })}
              label="Remember conversations"
              description="Keeps your companion chats on this device. Turning it off stops new chats being saved; nothing is uploaded either way."
            />
          </div>

          <div className="py-3">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-fg">Keep data on this device</p>
                <p className="mt-0.5 text-xs text-fg-3">Asks the browser not to clear ARTHA's storage when space runs low.</p>
              </div>
              {persisted === true ? (
                <Pill tone="positive">Persistent</Pill>
              ) : (
                <Button
                  size="sm"
                  onClick={() =>
                    void requestPersistentStorage().then((granted) => {
                      setPersisted(granted);
                      toast(granted ? "Storage is now persistent" : "The browser declined for now", { tone: "info" });
                    })
                  }
                >
                  Request
                </Button>
              )}
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="On-device model" />
        <div className="flex flex-col gap-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-medium text-fg">{selectedModel ? selectedModel.label : "No model selected"}</p>
              <p className="mt-0.5 text-xs text-fg-3">
                {selectedModel ? `${formatBytes(selectedModel.approxBytes)} download · ${ai.capability?.webgpu ? "WebGPU available" : "CPU only on this device"}` : "ARTHRA works fully without one."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {ai.status === "ready" ? <Pill tone="lime">Loaded</Pill> : ai.status === "downloading" || ai.status === "loading" ? <Pill tone="warning">Preparing…</Pill> : null}
              {ai.downloadedId ? (
                <Button size="sm" variant="ghost" className="text-fg-3 hover:text-negative" onClick={() => void ai.clearDownloads().then(() => toast("Model files removed", { tone: "info" }))}>
                  Remove files
                </Button>
              ) : null}
            </div>
          </div>
          <Link href="/app/model-lab" className="inline-flex items-center gap-1.5 text-lime hover:underline">
            <Cpu className="h-4 w-4" aria-hidden /> Open the Model Lab
          </Link>
        </div>
      </Card>

      <Card>
        <CardHeader title="Your data" hint="Everything below happens on this device." />
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <Button
              icon={<Download className="h-4 w-4" aria-hidden />}
              onClick={async () => {
                const backup = await buildBackup();
                downloadJson(`artha-backup-${todayKey()}.json`, backup);
                toast("Backup saved", { body: `${backup.data.transactions.length} entries in one file.`, tone: "info" });
              }}
            >
              Save a backup
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void pickRestoreFile(file);
              }}
            />
            <Button icon={<Upload className="h-4 w-4" aria-hidden />} onClick={() => fileInput.current?.click()}>
              Restore a backup
            </Button>
            <Button
              variant="danger"
              icon={<Trash2 className="h-4 w-4" aria-hidden />}
              onClick={() => setConfirmWipe(true)}
              disabled={!ready || data.transactions.length === 0}
            >
              Delete everything
            </Button>
          </div>

          {demo ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning/30 bg-warning/5 px-4 py-3">
              <p className="text-sm text-fg-2">Sample data is loaded on this device.</p>
              <Button size="sm" variant="outline" onClick={() => setConfirmDemo("remove")}>
                Remove it
              </Button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmDemo("load")} className="self-start cursor-pointer text-sm text-lime hover:underline">
              Load sample data to explore with
            </button>
          )}

          {batches.length ? (
            <div>
              <p className="mono-label mb-2">Statement imports</p>
              <ul className="overflow-hidden rounded-2xl border border-line">
                {batches.map((batch) => (
                  <li key={batch.id} className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5 last:border-b-0 text-sm">
                    <span className="min-w-0">
                      <span className="block truncate text-fg">{batch.fileName}</span>
                      <span className="block text-xs text-fg-3">
                        {batch.count} {batch.count === 1 ? "entry" : "entries"} · {new Date(batch.importedAt).toLocaleDateString("en-IN")}
                      </span>
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-fg-3 hover:text-negative"
                      onClick={() =>
                        void removeImportBatch(batch.id).then((count) => {
                          toast("Import removed", { body: `${count} entries deleted.`, tone: "info" });
                          void listImportBatches().then(setBatches);
                        })
                      }
                    >
                      Remove
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </Card>

      <Card>
        <CardHeader title="About ARTHA" />
        <ul className="flex flex-col gap-2.5 text-sm text-fg-2">
          <li className="flex items-start gap-2.5">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-lime" aria-hidden /> No account, no server copy, no analytics. Your ledger lives in this browser's storage.
          </li>
          <li className="flex items-start gap-2.5">
            <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-lime" aria-hidden /> Every financial calculation runs on the device, online or offline.
          </li>
          <li className="flex items-start gap-2.5">
            <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-lime" aria-hidden /> {isStandalone() ? "Running as an installed app." : "Running in a browser tab. Install it from the website for the full experience."}
          </li>
          <li className="flex items-start gap-2.5">
            <Database className="mt-0.5 h-4 w-4 shrink-0 text-lime" aria-hidden /> {ready ? `${data.transactions.length} entries, ${data.accounts.length} accounts, ${data.budgets.length} budgets on this device.` : "Loading…"}
          </li>
        </ul>
      </Card>

      {restoreState ? (
        <ConfirmDialog
          open
          title="Restore this backup?"
          message={`It holds ${restoreState.validation.counts.transactions} entries, ${restoreState.validation.counts.accounts} accounts, ${restoreState.validation.counts.budgets} budgets, ${restoreState.validation.counts.goals} goals and ${restoreState.validation.counts.bills} bills. Everything you have now is replaced by it.`}
          confirmLabel="Replace my data"
          tone="danger"
          loading={busy}
          onClose={() => setRestoreState(null)}
          onConfirm={() => void runRestore("replace")}
        />
      ) : null}

      {confirmDemo === "remove" ? (
        <ConfirmDialog
          open
          title="Remove the sample data?"
          message="Every sample entry, bill, budget and goal is deleted. Accounts and goals you added yourself stay, and so do your own entries."
          confirmLabel="Remove sample data"
          tone="danger"
          onConfirm={() =>
            void removeDemoData().then((result) => {
              setConfirmDemo(null);
              setDemo(false);
              toast("Sample data removed", { body: `${result.transactions} entries deleted.`, tone: "info" });
            })
          }
          onClose={() => setConfirmDemo(null)}
        />
      ) : null}

      {confirmDemo === "load" ? (
        <ConfirmDialog
          open
          title="Load sample data?"
          message="A six-month ledger for Meera in Bengaluru is added and clearly labelled. You can remove it any time."
          confirmLabel="Load sample data"
          onConfirm={() =>
            void seedDemoData().then((summary) => {
              setConfirmDemo(null);
              setDemo(true);
              toast("Sample data loaded", { body: `${summary.transactions} entries.`, tone: "info" });
            })
          }
          onClose={() => setConfirmDemo(null)}
        />
      ) : null}

      <ConfirmDialog
        open={confirmWipe}
        title="Delete everything?"
        message="Every account, entry, budget, goal, bill and conversation is removed from this device. Export a backup first if you might want it back."
        confirmLabel="Delete everything"
        tone="danger"
        loading={busy}
        onClose={() => setConfirmWipe(false)}
        onConfirm={() => {
          setBusy(true);
          void deleteAllData()
            .then(() => {
              setConfirmWipe(false);
              setDemo(false);
              setBatches([]);
              toast("Everything deleted", { body: "The app is empty. Add an account to start again.", tone: "info" });
            })
            .finally(() => setBusy(false));
        }}
      />
    </div>
  );
}
