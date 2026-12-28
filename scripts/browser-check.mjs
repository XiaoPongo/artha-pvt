/**
 * Walks every ARTHA page in a real browser: the marketing site, onboarding
 * with demo data, then each app screen. Collects console errors and page
 * errors, and saves mobile + desktop screenshots of each page.
 *
 *   node scripts/browser-check.mjs
 */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://localhost:4173";
const SHOTS = "browser-check/shots";
mkdirSync(SHOTS, { recursive: true });

const MARKETING = [
  { name: "landing", path: "/" },
  { name: "features", path: "/features" },
  { name: "how-it-works", path: "/how-it-works" },
  { name: "privacy", path: "/privacy" },
  { name: "install", path: "/install" }
];

const APP = [
  { name: "home", path: "/app/home" },
  { name: "transactions", path: "/app/transactions" },
  { name: "accounts", path: "/app/accounts" },
  { name: "budgets", path: "/app/budgets" },
  { name: "goals", path: "/app/goals" },
  { name: "bills", path: "/app/bills" },
  { name: "calendar", path: "/app/bills/calendar" },
  { name: "net-worth", path: "/app/net-worth" },
  { name: "insights", path: "/app/insights" },
  { name: "reports", path: "/app/reports" },
  { name: "simulator", path: "/app/simulator" },
  { name: "companion", path: "/app/companion" },
  { name: "model-lab", path: "/app/model-lab" },
  { name: "settings", path: "/app/settings" },
  { name: "more", path: "/app/more" }
];

const problems = [];

async function collectConsole(page, name, errors) {
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`[${name}] console: ${message.text()}`);
  });
  page.on("pageerror", (error) => errors.push(`[${name}] pageerror: ${error.message}`));
}

async function shoot(page, name) {
  await page.screenshot({ path: `${SHOTS}/${name}-mobile.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${SHOTS}/${name}-desktop.png` });
  await page.setViewportSize({ width: 390, height: 844 });
}

const browser = await chromium.launch();

// Marketing site
const marketing = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const marketingPage = await marketing.newPage();
await collectConsole(marketingPage, "marketing", problems);
for (const route of MARKETING) {
  await marketingPage.goto(`${BASE}${route.path}`, { waitUntil: "networkidle" });
  await marketingPage.waitForTimeout(300);
  await shoot(marketingPage, route.name);
  console.log(`marketing: ${route.path} ok`);
}
await marketing.close();

// Installed app: onboarding with demo data, then every screen
const app = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await app.newPage();
await collectConsole(page, "app", problems);

await page.goto(`${BASE}/app/onboarding`, { waitUntil: "networkidle" });
await page.getByRole("button", { name: "Explore with demo data" }).click();
await page.waitForURL("**/app/home", { timeout: 30000 }).catch(() => problems.push("[onboarding] did not reach /app/home after demo data"));
// Demo data + live queries need a moment to appear.
await page.waitForTimeout(2500);
await shoot(page, "home");

for (const route of APP.slice(1)) {
  await page.goto(`${BASE}${route.path}`, { waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  await shoot(page, route.name);
  console.log(`app: ${route.path} ok`);
}

// A real interaction check: record an entry through the companion and confirm it.
await page.goto(`${BASE}/app/companion`, { waitUntil: "networkidle" });
await page.fill("input[aria-label='Message the companion']", "Spent 120 on a bus ticket");
await page.keyboard.press("Enter");
await page.waitForTimeout(1500);
const addButtons = await page.getByRole("button", { name: "Add this" }).count();
if (addButtons > 0) {
  await page.getByRole("button", { name: "Add this" }).first().click();
  await page.waitForTimeout(800);
  const added = await page.getByText(/Added/i).count();
  if (added === 0) problems.push("[companion] proposal confirm did not record");
  else console.log("companion: entry recorded");
} else {
  problems.push("[companion] no proposal card appeared for a plain entry");
}

// Offline check: reload once first so the service worker caches the assets,
// then cut the network and confirm the dashboard still renders.
await page.goto(`${BASE}/app/home`, { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
await page.reload({ waitUntil: "networkidle" });
await page.waitForTimeout(2000);
await app.setOffline(true);
await page.reload({ waitUntil: "load" }).catch(() => undefined);
await page.waitForTimeout(1200);
const offlineHeading = await page.getByText(/net worth|free to spend/i).count();
console.log(offlineHeading > 0 ? "offline: home dashboard renders" : problems.push("[offline] home did not render without network"));
await app.setOffline(false);

await app.close();
await browser.close();

console.log("\n=== problems ===");
if (problems.length === 0) console.log("none");
for (const problem of problems) console.log(problem);
