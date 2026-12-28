/**
 * Live UI check for the overdue-goal fix: drives the real production UI to
 * create goals with a past target date and a due-today target date, then
 * verifies the Overdue pill, the notes, and the detail sheet. Also watches the
 * console for errors. Run after `npm run build` with the export served on 4173.
 */
import { chromium } from "@playwright/test";

const BASE = process.env.BASE_URL ?? "http://localhost:4173";

const pad = (n) => String(n).padStart(2, "0");
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = new Date();
const tenDaysAgo = new Date(today.getTime() - 10 * 86_400_000);
const todayKey = keyOf(today);
const pastKey = keyOf(tenDaysAgo);

let failures = 0;
const ok = (label) => console.log(`ok   ${label}`);
const fail = (label, detail) => {
  failures++;
  console.log(`FAIL ${label}${detail ? ` — ${detail}` : ""}`);
};
async function assertVisible(page, selectorOrLocator, label) {
  try {
    const locator = typeof selectorOrLocator === "string" ? page.locator(selectorOrLocator) : selectorOrLocator;
    await locator.first().waitFor({ state: "visible", timeout: 5000 });
    ok(label);
  } catch (error) {
    fail(label, error.message.split("\n")[0]);
  }
}

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();
const problems = [];
page.on("console", (m) => {
  if (m.type() === "error" || m.type() === "warning") problems.push(`[console.${m.type()}] ${m.text()}`);
});
page.on("pageerror", (e) => problems.push(`[pageerror] ${e.message}`));

try {
  // Onboarding with one funded account.
  await page.goto(`${BASE}/app/onboarding`);
  await page.getByRole("button", { name: "Set up my ARTHA" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.locator("#ob-name").fill("Meera");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.locator("#ob-opening-0").fill("25000");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.locator("#ob-income").fill("85000");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await page.waitForURL(/\/app\/home$/, { timeout: 10000 });
  ok("onboarding completes");

  // A goal with a target date ten days in the past.
  await page.goto(`${BASE}/app/goals`);
  await page.getByRole("button", { name: "Add", exact: true }).first().click();
  await page.getByLabel(/name/i).first().fill("Late laptop");
  await page.getByLabel(/target amount/i).first().fill("40000");
  await page.locator("#goal-date").fill(pastKey);
  await page.getByRole("button", { name: "Create goal" }).click();
  await assertVisible(page, page.getByText("Late laptop"), "past-deadline goal card appears");
  await assertVisible(page, page.getByText("Overdue", { exact: true }), "Overdue pill shown on the card");
  await assertVisible(page, page.getByText(new RegExp(`past its target date`, "i")), "overdue note under the meter");

  // The detail sheet: needed-per-month is a dash, not ₹Infinity/₹NaN.
  await page.getByText("Late laptop").first().click();
  await assertVisible(page, page.getByText("Needed per month"), "detail sheet lists Needed per month");
  const neededRow = page.locator("div.flex.items-start.justify-between", { hasText: "Needed per month" }).first();
  const neededText = (await neededRow.textContent()) ?? "";
  if (neededText.includes("—") && !/Infinity|NaN/i.test(neededText)) {
    ok(`needed per month shows a dash ("${neededText.trim()}")`);
  } else {
    fail("needed per month shows a dash", `row text: "${neededText.trim()}"`);
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  // A goal due exactly today (deadline arrived, still incomplete).
  await page.getByRole("button", { name: "Add", exact: true }).first().click();
  await page.getByLabel(/name/i).first().fill("Due today fund");
  await page.getByLabel(/target amount/i).first().fill("10000");
  await page.locator("#goal-date").fill(todayKey);
  await page.getByRole("button", { name: "Create goal" }).click();
  await assertVisible(page, page.getByText("Due today fund"), "due-today goal card appears");
  await assertVisible(page, page.getByText(/target date is today/i), "due-today note is explicit");
  await page.keyboard.press("Escape");

  // The home Dashboard (with its Goals card) only renders once the ledger has
  // at least one entry, so record a small expense first. Wait for a committed
  // list row (signed amount), not the form text, so the write is durable.
  await page.goto(`${BASE}/app/transactions`);
  await page.getByRole("button", { name: "New entry" }).click();
  await page.getByLabel("Describe the entry").fill("Lunch 450");
  await page.getByRole("button", { name: "Edit details" }).click();
  await page.getByRole("button", { name: "Add entry", exact: true }).click();
  await assertVisible(page, page.getByText("−₹450").first(), "one expense committed so the dashboard renders");

  // Home page summary communicates the overdue state too.
  await page.goto(`${BASE}/app/home`);
  await assertVisible(page, page.getByText(/past its target date/i), "home page flags the overdue goal");

  // No Infinity or NaN anywhere on either page.
  for (const route of ["/app/goals", "/app/home"]) {
    await page.goto(`${BASE}${route}`);
    await page.waitForTimeout(500);
    const body = (await page.locator("body").innerText()) ?? "";
    if (/\bInfinity\b|\bNaN\b/.test(body)) {
      fail(`no Infinity/NaN text on ${route}`);
    } else {
      ok(`no Infinity/NaN text on ${route}`);
    }
  }
} catch (error) {
  fail("probe crashed", error.message);
} finally {
  await context.close();
  await browser.close();
}

// "No available adapters." is logged by Chromium itself (not app code) when
// navigator.gpu.requestAdapter() finds no GPU — expected in headless runs.
// The app already treats that as webgpu:false via its capability probe.
const BROWSER_ENV_WARNINGS = /No available adapters\./;
const realProblems = problems.filter((p) => !BROWSER_ENV_WARNINGS.test(p));
if (realProblems.length) {
  failures += realProblems.length;
  console.log("Console problems:");
  for (const problem of realProblems) console.log(`   ${problem}`);
} else {
  console.log("ok   no console errors or warnings (headless GPU-adapter notices ignored)");
}
console.log(failures === 0 ? "\nOVERDUE UI CHECK PASSED" : `\n${failures} OVERDUE UI CHECK FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
