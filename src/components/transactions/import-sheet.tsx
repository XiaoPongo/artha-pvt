"use client";

import { useMemo, useRef, useState } from "react";
import { AlertTriangle, FileUp } from "lucide-react";
import type { Account } from "@/types/finance";
import { parseCsv } from "@/lib/import-export/csv";
import { buildImportCandidates, detectCsvColumns, EMPTY_MAPPING, importCandidates, type CsvMapping, type ImportCandidate } from "@/lib/import-export/import";
import { formatMoney } from "@/lib/finance/money";
import { formatDate } from "@/lib/utils/date";
import { cn } from "@/lib/utils/misc";
import { Button } from "@/components/ui/button";
import { Field, Select, TextArea } from "@/components/ui/field";
import { toast } from "@/components/ui/feedback";
import { Sheet } from "@/components/ui/sheet";

/** How the file says which way the money went. */
type AmountMode = "two_columns" | "signed" | "unsigned";
type Step = "source" | "columns" | "preview" | "result";

const MAPPED_FIELDS: Array<{ key: keyof CsvMapping; label: string; required?: boolean }> = [
  { key: "date", label: "Date", required: true },
  { key: "description", label: "Description" },
  { key: "amount", label: "Amount (single column)" },
  { key: "debit", label: "Money out (debit)" },
  { key: "credit", label: "Money in (credit)" },
  { key: "time", label: "Time" },
  { key: "merchant", label: "Merchant" },
  { key: "reference", label: "Reference / UTR" }
];

const MODE_OPTIONS: Array<{ value: AmountMode; label: string }> = [
  { value: "two_columns", label: "Money in and money out in separate columns" },
  { value: "signed", label: "One amount column, minus means money out" },
  { value: "unsigned", label: "One amount column, all positive" }
];

interface ImportSheetProps {
  open: boolean;
  onClose: () => void;
  accounts: Account[];
  onImported?: () => void;
}

/** Picks the amount mode the guessed mapping implies, so most bank files need no changes. */
function modeFor(mapping: CsvMapping, rows: string[][]): AmountMode {
  if (mapping.debit !== null && mapping.credit !== null) return "two_columns";
  if (mapping.amount !== null && rows.some((row) => isNegativeAmount(row[mapping.amount ?? 0]))) return "signed";
  return "unsigned";
}

/** True when a cell is a negative number, which marks an amount column as signed. */
function isNegativeAmount(text: string | undefined): boolean {
  if (typeof text !== "string") return false;
  const value = Number(text.replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(value) && value < 0;
}

/**
 * CSV statement import. The file never leaves the device: it is read in the
 * browser, shown back as a preview, and only rows the user has seen are written.
 */
export function ImportSheet({ open, onClose, accounts, onImported }: ImportSheetProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>("source");
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [accountId, setAccountId] = useState("");
  const [mapping, setMapping] = useState<CsvMapping>({ ...EMPTY_MAPPING });
  const [mode, setMode] = useState<AmountMode>("two_columns");
  const [defaultType, setDefaultType] = useState<"expense" | "income">("expense");
  const [outcome, setOutcome] = useState<{ created: number; skipped: number; duplicates: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const usable = accounts.filter((account) => !account.archived && account.type !== "credit_card" && account.type !== "loan" && account.type !== "liability");
  const { rows, body } = useMemo(() => {
    const parsed = parseCsv(text);
    return { rows: parsed, body: parsed.slice(1) };
  }, [text]);
  const header = rows[0] ?? [];
  const account = usable.find((item) => item.id === accountId) ?? null;

  const candidates: ImportCandidate[] = step === "preview" ? buildImportCandidates(body, mapping, { signedAmount: mode === "signed", defaultType }) : [];
  const ready = candidates.filter((candidate) => candidate.issues.length === 0);
  const blocked = candidates.length - ready.length;

  function reset(nextText: string, nextName: string) {
    setText(nextText);
    setFileName(nextName);
    const parsed = parseCsv(nextText);
    const nextMapping = detectCsvColumns(parsed[0] ?? []);
    setMapping(nextMapping);
    setMode(modeFor(nextMapping, parsed.slice(1)));
  }

  async function readFile(file: File) {
    reset(await file.text(), file.name);
  }

  function patch(key: keyof CsvMapping, index: number | null) {
    // One column can only stand for one thing.
    const next = { ...mapping, [key]: index };
    if (index !== null) {
      for (const other of Object.keys(next) as Array<keyof CsvMapping>) if (other !== key && next[other] === index) next[other] = null;
    }
    setMapping(next);
  }

  const amountReady = mode === "two_columns" ? mapping.debit !== null && mapping.credit !== null : mapping.amount !== null;
  const columnsValid = mapping.date !== null && amountReady;

  function apply() {
    if (!account) return;
    setBusy(true);
    importCandidates(candidates, { fileName: fileName || "Pasted statement", accountId: account.id, currency: account.currency })
      .then((result) => {
        if (!result.ok) {
          toast("Nothing was imported", { body: result.error, tone: "error" });
          return;
        }
        setOutcome({ created: result.created, skipped: result.skipped, duplicates: result.duplicates });
        setStep("result");
        onImported?.();
      })
      .catch(() => toast("The import could not be completed", { tone: "error" }))
      .finally(() => setBusy(false));
  }

  function close() {
    setStep("source");
    setText("");
    setFileName("");
    setOutcome(null);
    onClose();
  }

  const canContinue =
    step === "source" ? !!account && body.length > 0 && header.length > 1 : step === "columns" ? columnsValid : step === "preview" ? ready.length > 0 : false;

  return (
    <Sheet
      open={open}
      onClose={close}
      size="lg"
      title={step === "source" ? "Import a statement" : step === "columns" ? "Match the columns" : step === "preview" ? "Check before importing" : "Import finished"}
      description={step === "source" ? "CSV files from your bank or wallet. Read on this device only." : undefined}
      footer={
        step !== "result" ? (
          <div className="flex gap-2">
            {step !== "source" ? <Button onClick={() => setStep(step === "columns" ? "source" : "columns")}>Back</Button> : null}
            <Button variant="primary" className="flex-1" disabled={!canContinue || busy} loading={busy} onClick={() => (step === "preview" ? apply() : setStep(step === "source" ? "columns" : "preview"))}>
              {step === "source" ? "Continue" : step === "columns" ? "Preview" : `Import ${ready.length} ${ready.length === 1 ? "entry" : "entries"}`}
            </Button>
          </div>
        ) : (
          <Button variant="primary" className="w-full" onClick={close}>
            Done
          </Button>
        )
      }
    >
      {step === "source" ? (
        <div className="flex flex-col gap-5">
          <Field label="Import into" htmlFor="import-account">
            <Select id="import-account" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
              <option value="">Choose an account</option>
              {usable.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
          </Field>

          <div>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv,text/plain"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void readFile(file);
              }}
            />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              className="flex w-full cursor-pointer flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong bg-bg-2 px-4 py-8 text-center transition-colors hover:border-lime-line"
            >
              <FileUp className="h-6 w-6 text-fg-3" aria-hidden />
              <span className="text-sm font-medium text-fg">{fileName || "Choose a CSV file"}</span>
              <span className="text-xs text-fg-3">{fileName ? "Tap to choose a different file" : "Bank or wallet statement, saved as CSV"}</span>
            </button>
          </div>

          {fileName ? (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-bg-2 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-fg">{fileName}</p>
                <p className="text-xs text-fg-3">
                  {body.length} {body.length === 1 ? "row" : "rows"} · {header.length} {header.length === 1 ? "column" : "columns"}
                </p>
              </div>
              <Button size="sm" onClick={() => reset("", "")}>
                Clear
              </Button>
            </div>
          ) : (
            <Field label="Or paste the file's contents" hint="Include the first row with the column names." htmlFor="import-paste">
              <TextArea
                id="import-paste"
                value={text}
                placeholder={"Date, Description, Debit, Credit\n05/04/2026, UPI/P2M/ZOMATO, 640.00,"}
                onChange={(event) => reset(event.target.value, "")}
              />
            </Field>
          )}
          {text.trim() && body.length === 0 ? <p className="text-xs text-warning">Only a header row was found. Add at least one entry below it.</p> : null}
        </div>
      ) : null}

      {step === "columns" ? (
        <div className="flex flex-col gap-5">
          <div>
            <p className="mono-label mb-2">Amounts</p>
            <div className="flex flex-col gap-2 rounded-2xl border border-line bg-bg-2 p-2">
              {MODE_OPTIONS.map((option) => {
                const active = option.value === mode;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setMode(option.value)}
                    className={cn("cursor-pointer rounded-xl px-3 py-2.5 text-left text-sm transition-colors", active ? "bg-surface-3 text-fg" : "text-fg-2 hover:bg-surface-2")}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          {mode === "unsigned" ? (
            <Field label="Each row is" hint="Change the amount style above if your file uses minus signs for money out." htmlFor="import-default-type">
              <Select id="import-default-type" value={defaultType} onChange={(event) => setDefaultType(event.target.value === "income" ? "income" : "expense")}>
                <option value="expense">An expense</option>
                <option value="income">Income</option>
              </Select>
            </Field>
          ) : null}

          <div className="flex flex-col gap-3">
            <p className="mono-label">Columns</p>
            {MAPPED_FIELDS.filter((field) => (mode === "two_columns" ? field.key !== "amount" : field.key !== "debit" && field.key !== "credit")).map((field) => (
              <Field key={field.key} label={field.label} htmlFor={`map-${field.key}`}>
                <Select id={`map-${field.key}`} value={mapping[field.key] ?? ""} onChange={(event) => patch(field.key, event.target.value === "" ? null : Number(event.target.value))}>
                  <option value="">Not mapped</option>
                  {header.map((cell, index) => (
                    <option key={index} value={index}>
                      {cell.trim() || `Column ${index + 1}`}
                    </option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
          {!columnsValid ? (
            <p className="flex items-start gap-2 text-xs text-warning" role="alert">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {mapping.date === null ? "Choose the column that holds the date." : "Choose the column (or columns) that hold the amount."}
            </p>
          ) : null}
        </div>
      ) : null}

      {step === "preview" ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <span className="rounded-full border border-line bg-bg-2 px-3 py-1 text-xs text-fg-2">
              {ready.length} ready
            </span>
            {blocked ? (
              <span className="rounded-full border border-warning/40 bg-warning/10 px-3 py-1 text-xs text-warning">
                {blocked} will be skipped
              </span>
            ) : null}
            <span className="rounded-full border border-line bg-bg-2 px-3 py-1 text-xs text-fg-2">Into {account?.name}</span>
          </div>
          <p className="text-xs text-fg-3">Rows that already exist in your ledger are skipped when you import.</p>

          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-fg-3">
                  <th className="px-4 py-2.5 font-medium">Line</th>
                  <th className="px-4 py-2.5 font-medium">Date</th>
                  <th className="px-4 py-2.5 font-medium">Description</th>
                  <th className="px-4 py-2.5 font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {candidates.slice(0, 12).map((candidate) => {
                  const issue = candidate.issues.join(" · ");
                  return (
                    <tr key={candidate.line} className={cn("border-b border-line last:border-b-0", issue && "text-fg-3")}>
                      <td className="tnum px-4 py-2.5 text-xs">{candidate.line}</td>
                      <td className="tnum whitespace-nowrap px-4 py-2.5">{candidate.date ? formatDate(candidate.date) : "—"}</td>
                      <td className="max-w-[240px] px-4 py-2.5">
                        <p className="truncate">{candidate.description || "—"}</p>
                        {issue ? (
                          <p className="text-xs text-warning">
                            Skipped: {issue}
                          </p>
                        ) : null}
                      </td>
                      <td className={cn("tnum whitespace-nowrap px-4 py-2.5 text-right font-medium", candidate.type === "income" ? "text-positive" : "text-fg")}>
                        {candidate.type === "income" ? "+" : "−"}
                        {formatMoney(candidate.amountMinor, account?.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {candidates.length > 12 ? <p className="text-xs text-fg-3">Showing the first 12 of {candidates.length} rows.</p> : null}
          {ready.length === 0 ? (
            <p className="flex items-start gap-2 text-xs text-warning" role="alert">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              No row can be imported with these columns. Go back and match them again.
            </p>
          ) : null}
          <p className="text-xs leading-relaxed text-fg-3">
            Imported entries start without a category. Select them in the list and use “Categorise” to sort them afterwards.
          </p>
        </div>
      ) : null}

      {step === "result" && outcome ? (
        <div className="flex flex-col gap-4">
          <div className="rounded-2xl border border-lime-line bg-lime/5 p-5">
            <p className="display-figure text-4xl text-fg">{outcome.created}</p>
            <p className="mt-1 text-sm text-fg-2">
              {outcome.created === 1 ? "entry added" : "entries added"} to {account?.name}
            </p>
          </div>
          <dl className="overflow-hidden rounded-2xl border border-line text-sm">
            {[
              ["Already in your ledger (skipped)", outcome.duplicates],
              ["Rows that could not be read (skipped)", outcome.skipped],
              ["Account", account?.name ?? ""]
            ].map(([label, value]) => (
              <div key={String(label)} className="flex items-center justify-between gap-4 border-b border-line px-4 py-3 last:border-b-0">
                <dt className="text-fg-3">{label}</dt>
                <dd className="tnum font-medium text-fg">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs leading-relaxed text-fg-3">The import is kept together as one batch, so it can be removed again from Settings.</p>
        </div>
      ) : null}
    </Sheet>
  );
}
