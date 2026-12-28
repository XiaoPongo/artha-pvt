/**
 * Verifies the simulator fails safely and shows a visible error (instead of
 * crashing or showing Infinity) when a scenario exceeds the money range.
 */
import { chromium } from "@playwright/test";

const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const browser = await chromium.launch();
const page = await browser.newPage();
const problems = [];
page.on("pageerror", (error) => problems.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") problems.push(message.text());
});

// Onboard first: the shell redirects to onboarding until it is complete.
async function continueButton() {
  await page.getByRole("button", { name: "Continue", exact: true }).click();
}
await page.goto(`${BASE}/app/onboarding`);
await page.getByRole("button", { name: "Set up my ARTHA" }).click();
await continueButton();
await page.locator("#ob-name").fill("Meera");
await continueButton();
await page.locator("#ob-opening-0").fill("25000");
await continueButton();
await page.locator("#ob-income").fill("85000");
await continueButton();
await continueButton();
await continueButton();
await page.getByRole("button", { name: "Skip for now" }).click();
await continueButton();
await page.getByRole("button", { name: "Finish", exact: true }).click();
await page.waitForURL(/\/app\/home$/);
await page.goto(`${BASE}/app/simulator`, { waitUntil: "networkidle" });
// A ₹90 trillion loan at an absurd rate: beyond the safe-integer range.
await page.locator("#sim-principal").fill("90000000000000");
await page.locator("#sim-loan-rate").fill("5000");
await page.locator("#sim-loan-years").fill("50");
await page.waitForTimeout(400);
const errorPill = await page.getByText(/beyond the largest amount|interest rate and term/i).first().isVisible().catch(() => false);
const bodyText = await page.locator("body").innerText();
const showsInfinity = /Infinity|NaN/.test(bodyText);
console.log("visible error shown:", errorPill);
console.log("no Infinity/NaN in page:", !showsInfinity);
console.log("no page/console errors:", problems.length === 0, problems.slice(0, 3));

// A realistic scenario still computes after an error was shown.
await page.locator("#sim-principal").fill("8000000");
await page.locator("#sim-loan-rate").fill("9");
await page.locator("#sim-loan-years").fill("5");
await page.waitForTimeout(400);
const emi = await page.getByText("Monthly EMI").isVisible();
const emiValue = await page.locator("dd.display-figure").first().innerText().catch(() => "");
console.log("EMI row restored:", emi, emiValue.trim());

await browser.close();
const ok = errorPill && !showsInfinity && problems.length === 0 && emi;
console.log(ok ? "SIMULATOR FAIL-SAFE: PASS" : "SIMULATOR FAIL-SAFE: FAIL");
process.exit(ok ? 0 : 1);
