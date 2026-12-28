/**
 * Console check: visits every app route in a real Chromium and reports every
 * console error/warning and page error. Exits non-zero when any error is
 * found. Run after `npm run build` with the static export served.
 */
import { chromium } from "@playwright/test";

const BASE = process.env.BASE_URL ?? "http://localhost:4173";
const ROUTES = [
  "/",
  "/app/home",
  "/app/transactions",
  "/app/accounts",
  "/app/bills",
  "/app/bills/calendar",
  "/app/budgets",
  "/app/goals",
  "/app/net-worth",
  "/app/reports",
  "/app/insights",
  "/app/simulator",
  "/app/companion",
  "/app/model-lab",
  "/app/more",
  "/app/settings",
  "/features",
  "/how-it-works",
  "/install",
  "/privacy"
];

const browser = await chromium.launch();
let failures = 0;
try {
  for (const route of ROUTES) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const problems = [];
    const consoleHandler = (message) => {
      const type = message.type();
      if (type === "error" || type === "warning") problems.push(`[console.${type}] ${message.text()}`);
    };
    page.on("console", consoleHandler);
    page.on("pageerror", (error) => problems.push(`[pageerror] ${error.message}`));
    await page.goto(`${BASE}${route}`, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    if (problems.length) {
      failures += problems.length;
      console.log(`FAIL ${route}`);
      for (const problem of problems) console.log(`   ${problem}`);
    } else {
      console.log(`OK   ${route}`);
    }
    await context.close();
  }
} finally {
  await browser.close();
}
console.log(failures === 0 ? "\nConsole check clean on all routes." : `\n${failures} console problem(s) found.`);
process.exit(failures === 0 ? 0 : 1);
