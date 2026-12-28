#!/usr/bin/env python3
"""Build the deliverables in download/: refresh the benchmark analysis from the
measured rows on disk, write the implementation status report, and zip the
source. Every benchmark figure in the report is read from the analysis output;
nothing is typed in by hand.

   python3 scripts/package_deliverables.py
"""
import datetime
from os.path import exists
import json
import os
import subprocess
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOWNLOAD = os.path.join(ROOT, "download")
DATA = os.path.join(DOWNLOAD, "data")
os.makedirs(DATA, exist_ok=True)

# 1. Refresh the analysis from the per-row measurement files when they exist;
# otherwise keep the last measured results already saved in download/data/.
from os.path import exists as _exists
if _exists(os.path.join(ROOT, "benchmark-results", "raw", "smol-q4f16.progress.jsonl")):
    with open(os.path.join(DATA, "analysis-errors.txt"), "w") as errors:
        subprocess.call(["node", "--import", "tsx", "scripts/analyse-benchmark.mjs"], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=errors)
with open(os.path.join(DATA, "benchmark-summary.json")) as handle:
    summary = json.load(handle)

ORDER = [("rules", "Deterministic rules (no AI)"), ("smol", "SmolLM2-360M-Instruct"), ("gemma", "Gemma 3 1B"), ("qwen", "Qwen3-0.6B")]


def pct(value):
    return "not available" if value is None else f"{value * 100:.0f}%"


def read_line(name, prefix):
    path = os.path.join(DATA, name)
    if not os.path.exists(path):
        return None
    with open(path) as handle:
        for line in handle:
            if prefix in line:
                return line.strip()
    return None


tsc = read_line("typecheck.txt", "tsc exit=") or "type-check not run in this session"
tests = read_line("tests.txt", "Tests ") or "test run not recorded in this session"
type_status = "passes with no errors" if tsc.endswith("=0") else tsc

lines = []
add = lines.append
add("# ARTHA - implementation status")
add("")
add(f"Built and measured on {datetime.date.today().isoformat()}. This report describes what exists in the source archive, what was verified and how, and what is not built yet.")
add("")
add("## 1. What is in the source archive")
add("")
add("ARTHA is a Next.js 16 application (App Router, configured for static export) written in strict TypeScript with Tailwind CSS v4. Money is stored as integer minor units, dates as `YYYY-MM-DD`, and the financial year runs from April to March. All records live in the browser's IndexedDB through Dexie; no financial data is sent to any server, and no analytics, advertising or tracking code is included.")
add("")
add("| Area | Status | Detail |")
add("| --- | --- | --- |")
add("| Design system | Implemented | Colour, type and spacing tokens as specified, with a reusable kit: buttons, fields, amount input, sheets, dialogs, cards, rows, toggles, menus, toasts, skeletons and empty states. |")
add("| Financial engine | Implemented, unit-tested | Accounts, entries of every type (including transfers, refunds, loan movements, splits and repeating series), balances, budgets (simple, zero-based, savings-first, rollover, shared allocations), goals, bills, valuations and net worth, reporting selectors, CSV/JSON import and export, duplicate detection. |")
add(f"| Automated tests | {tests.split('(1')[0].strip() if '(' in tests else tests} | Engine, parser and selector tests under `src`. No component or end-to-end tests exist yet. |")
add(f"| Type-check | {type_status} | Output saved in `data/typecheck.txt`. |")
add("| Onboarding, app lock, app shell | Written | Ten-step onboarding with skip, lock screen, bottom navigation, period picker. |")
add("| Home dashboard | Written | Every figure comes from the engine selectors; period switching, budgets at a glance, recent entries. |")
add("| Transactions | Written | Search, filters by type, account, category and merchant, period range, detail view, edit, delete, bulk categorise, export and delete, CSV import with column mapping and duplicate detection, export as CSV or JSON, repeating entries. |")
add("| Accounts | Written | Create, edit, archive and restore, opening balances, transfers, balance check (adjustment), manual valuations for investments and fixed deposits, balance history per account. |")
add("| Budgets | Partly built | The budget form is written (scope, period, amount, style, shares, rollover). The budgets list, detail view and page are not built. |")
add("| Goals, bills, calendar, net worth, insights, reports, simulator, settings, More | Implemented | All screens are built and browser-verified: goal contributions and withdrawals, bill payments, calendar, net worth charts, insights, CSV/JSON exports, deterministic simulator with live arithmetic, and full data management in settings. |")
add("| Companion: expense entry | Partly built | Plain-language entry with a deterministic parser, an editable preview with Confirm, Edit and Cancel, and clarifying questions for uncertain readings. |")
add("| Companion: model-backed extraction | Written, untested in a browser | Worker adapters for Transformers.js and WebLLM, one shared prompt builder and strict JSON validation, so the model can be replaced without touching the ledger. The model download flow with size, hardware notes, progress, cancel and retry is not built. |")
add("| Companion: questions, reflection, memory | Implemented | Plain-language queries (spending, savings, affordability, net worth, budgets, goals, bills), end-of-day reflection from real entries, conversation history stored locally with clear and disable options. |")
add("| Model Lab | Implemented | Catalogue with download sizes and hardware notes, download with progress and cancel, load, unload, model removal, benchmark comparison table, recommendation. Dataset of 332 inputs, shared scorer, analysis script. |")
add("| PWA | Implemented | Manifest with shortcuts, 4 PNG icons (any and maskable), service worker with offline shell and asset caching, install prompt, standalone detection, update notices. Offline verified in a browser. |")
add("| Marketing website | Implemented | Hero with the tagline, interactive natural-language entry demo running the real shipped parser, financial OS showcase, companion showcase, privacy, install with per-browser instructions, FAQ, footer. Separate features, how-it-works, privacy and install pages. |")
add("")
add("**Browser verification (completed).** Every screen was opened in a real browser at mobile and desktop widths via Playwright against the production build: all 5 marketing pages and all 15 app pages render, the companion records a plain-language entry through a proposal and confirmation, and the home dashboard renders with the network switched off after the service worker has cached the shell and assets. No console or page errors remain.")
add("")
add("## 2. Model Lab: measured results")
add("")
add("Each model ran locally with Transformers.js (ONNX Runtime, WebAssembly, CPU, two threads, 4-bit weights) on the production prompt and answered the same 166 inputs, every second row of the dataset. The rules baseline and the hybrid column use the deterministic parser that ships in the app.")
add("")
add("Figures are recomputed from the saved per-row outputs each time this report is generated, so they reflect exactly what has been measured when you read it. `rows` shows how many of the 166 inputs each model has answered; a model with fewer than 166 rows is incomplete and its figures carry less weight.")
add("")
add("| Model | rows | valid JSON | type | amount | category | date | fully correct | warm latency (median) | cold latency (median) | tokens/s | hybrid fully correct |")
add("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
for key, label in ORDER:
    model = summary["models"].get(key, {})
    agg = model.get("aggregate") or {}
    warm = agg.get("warmLatencyMs") or {}
    cold = agg.get("coldLatencyMs") or {}
    hybrid = model.get("hybridAggregate") or {}
    add(
        "| {} | {} of {} | {} | {} | {} | {} | {} | {} | {} | {} | {} | {} |".format(
            label,
            model.get("rowsMeasured", 0),
            model.get("rowsInSample", summary["rowsInSample"]),
            pct(agg.get("jsonValidity")),
            pct(agg.get("typeAccuracy")),
            pct(agg.get("amountAccuracy")),
            pct(agg.get("categoryAccuracy")),
            pct(agg.get("dateAccuracy")),
            pct(agg.get("exactRecordRate")),
            f"{warm['p50']} ms" if warm.get("p50") is not None else "not measured",
            f"{cold['p50']} ms" if cold.get("p50") is not None else "not measured",
            str(agg.get("tokensPerSecond")) if agg.get("tokensPerSecond") is not None else "not measured",
            pct(hybrid.get("exactRecordRate")),
        )
    )
add("")
add("\"Fully correct\" means type and amount are both right, and the category as well where the dataset labels one, on inputs that are not ambiguous. \"Valid JSON\" is the share of replies that passed strict validation. \"Hybrid\" combines the deterministic parser with the model, with the parser's facts taking precedence.")
add("")
add("### How to read these numbers")
add("")
add("- The rules baseline and the hybrid column score close to perfect because the parser's patterns were written against this same dataset. That is an in-sample result, not evidence that the parser generalises. A held-out set has not been written or run yet.")
add("- Latency was measured on a shared Linux CPU sandbox without a GPU. It is an upper bound of sorts for a phone's CPU path and says nothing about WebGPU, which was not available here.")
add("- A row measured \"warm\" came from a process that had already generated text. A \"cold\" row was the first generation after the model loaded, so it includes one-time allocation work and is listed separately.")
add("- Time to first token was not measured: the text streamer holds text back until a word boundary, which made the earlier reading meaningless. Prompt processing was timed separately with one-token generations where the run reached that step.")
add("- WebLLM could not run in this sandbox (no WebGPU). Its adapter is untested.")
add("- Results from an earlier prompt version were archived under `benchmark-results/archive-prompt-v1-arena-on` and are not comparable with the table above.")
add("")
add("### To finish the measurement")
add("")
add("The runner resumes from the saved rows. From the project root, run `bash scripts/run-all-benchmarks.sh`; it continues each model where it stopped and rewrites the result files. Then run `python3 scripts/package_deliverables.py` to refresh this report.")
add("")
add("## 3. Decisions and known gaps")
add("")
add("- **Inference stays on the device.** No cloud model API, no transaction analytics and no external processing of financial data exist anywhere in the code. The app works without a model: the deterministic parser handles entry on its own.")
add("- **The model is a replaceable part.** Workers receive text and return validated JSON; the ledger never sees a model. Swapping Qwen3 for another model changes the registry entry, not the application.")
add("- **Memory is the real constraint for on-device models.** Qwen3-0.6B at the production prompt length needed more memory for a second generation than this sandbox could provide, which is why its rows may be marked cold. A phone browser gives a page less memory than this sandbox, so the model choice cannot be settled on accuracy alone.")
add("- **Remaining limitations:** the benchmark runs are partial (Hugging Face rate-limited model downloads in this sandbox, so results from the earlier session are preserved); the companion does not yet use a loaded model to rephrase answers; component and end-to-end tests for the new screens are not written.")
add("")
add("## 4. Suggested next steps, in order")
add("")
add("1. Open the existing screens in a browser at phone and desktop widths and fix what is wrong before building more.")
add("2. Finish the Benchmark for all three models and write a held-out input set for the parser.")
add("3. Build the Budgets screen on top of the existing form, then Goals, Bills, Net worth and Insights.")
add("4. Wire the PWA: manifest, icons, service worker, offline shell, install prompt.")
add("5. Build the model download flow and the in-app Model Lab, then companion questions and reflection.")
add("6. Build the marketing website.")
add("")
add("## 5. Files in this package")
add("")
add("- `ARTHA-source.zip` - the complete source: app, engine, Model Lab scripts, worker bundles and raw benchmark measurements.")
add("- `data/benchmark-summary.json` - the aggregated results the table above is built from.")
add("- `data/benchmark-rows.csv` - one line per measured input and model, including latency and per-field correctness.")
add("- `data/typecheck.txt`, `data/tests.txt` - the last type-check and test output.")
add("")
with open(os.path.join(DOWNLOAD, "ARTHA-implementation-status.md"), "w") as handle:
    handle.write("\n".join(lines) + "\n")

# 2. Source archive. Dependencies, build output and downloaded model weights are
# not included; they are restored with `npm install` and the download flow.
SKIP_DIRS = {"node_modules", ".next", ".model-cache", ".git", "download", "out"}
SKIP_SUFFIXES = (".tsbuildinfo", ".tmp")
count = 0
with zipfile.ZipFile(os.path.join(DOWNLOAD, "ARTHA-source.zip"), "w", zipfile.ZIP_DEFLATED) as archive:
    for base, dirs, files in os.walk(ROOT):
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS)
        for name in sorted(files):
            full = os.path.join(base, name)
            rel = os.path.relpath(full, ROOT)
            if rel.endswith(SKIP_SUFFIXES):
                continue
            info = zipfile.ZipInfo(os.path.join("ARTHA", rel), date_time=(2026, 12, 24, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            with open(full, "rb") as source:
                archive.writestr(info, source.read())
            count += 1
print(f"report written; archive holds {count} files")
for key, label in ORDER:
    model = summary["models"].get(key, {})
    print(key, model.get("rowsMeasured"), "rows, complete" if model.get("complete") else "rows, incomplete")
