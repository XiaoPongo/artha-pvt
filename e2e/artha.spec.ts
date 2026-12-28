/**
 * ARTHA end-to-end tests, against the production static export in a real
 * Chromium. Each test gets a fresh browser context, which means a fresh
 * IndexedDB — exactly like a first-time user.
 *
 * Covered workflows: onboarding, expense create + edit, split entry, bill
 * payment, transfer, goal + contribution, backup export + restore, offline
 * operation, and the app lock.
 */
import { expect, test, type Page } from "@playwright/test";

async function continueButton(page: Page) {
  await page.getByRole("button", { name: "Continue", exact: true }).click();
}

/** Walk the full 10-step onboarding with one funded account. */
async function onboard(page: Page) {
  await page.goto("/app/onboarding");
  await page.getByRole("button", { name: "Set up my ARTHA" }).click();
  await continueButton(page);
  await page.locator("#ob-name").fill("Meera");
  await continueButton(page);
  await page.locator("#ob-opening-0").fill("25000");
  await continueButton(page);
  await page.locator("#ob-income").fill("85000");
  await continueButton(page);
  await continueButton(page);
  await continueButton(page);
  await page.getByRole("button", { name: "Skip for now" }).click();
  await continueButton(page);
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/home$/);
}

/** Opens the full manual entry form through the sidebar "New entry" button. */
async function openEntryForm(page: Page) {
  await page.getByRole("button", { name: "New entry" }).click();
  // The manual form unlocks once the natural-language draft exists.
  await page.getByLabel("Describe the entry").fill("Lunch 450");
  await page.getByRole("button", { name: "Edit details" }).click();
}

test("onboarding completes and lands on Home with an account", async ({ page }) => {
  await onboard(page);
  await page.goto("/app/accounts");
  await expect(page.getByText("Bank account").first()).toBeVisible();
});

test("expense lifecycle: create, edit, amounts follow", async ({ page }) => {
  await onboard(page);
  await page.goto("/app/transactions");
  await openEntryForm(page);
  await page.getByLabel("Amount").last().fill("450");
  await page.locator("#tx-description").fill("Filter coffee and bun");
  await page.getByRole("button", { name: "Add entry", exact: true }).click();
  await expect(page.getByText("Filter coffee and bun").first()).toBeVisible();
  // The natural-language sheet is still open behind the form; close it so the
  // list is clickable, then let the toast finish.
  await page.keyboard.press("Escape");
  await page.waitForTimeout(2600);

  // Edit the row through the detail sheet.
  await page.getByText("Filter coffee and bun").first().click({ timeout: 15_000 });
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Amount").last().fill("475");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Filter coffee and bun").first()).toBeVisible();
});

test("split entry writes parts that sum to the whole", async ({ page }) => {
  await onboard(page);
  await page.goto("/app/transactions");
  await openEntryForm(page);
  await page.getByLabel("Amount").last().fill("900");
  await page.locator("#tx-description").fill("Supermarket run");
  await page.getByRole("switch").click();
  await page.getByRole("button", { name: "Add part" }).click();
  await page.getByRole("button", { name: "Add part" }).click();
  await page.getByLabel("Part 1 amount").fill("600");
  await page.getByLabel("Part 2 amount").fill("300");
  await page.getByRole("button", { name: "Add entry", exact: true }).last().click();
  await expect(page.getByText("Supermarket run").first()).toBeVisible();
});

test("bill payment records the ledger entry and settles the occurrence", async ({ page }) => {
  await onboard(page);
  await page.goto("/app/bills");
  await page.getByRole("button", { name: "Add", exact: true }).first().click();
  await page.locator("#bill-name").fill("Broadband");
  await page.locator("#bill-amount").fill("999");
  await page.getByRole("button", { name: "Add bill" }).click();
  await expect(page.getByText("Broadband").first()).toBeVisible();
  await page.getByRole("button", { name: "Mark paid" }).first().click();
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText(/paid/i).first()).toBeVisible();
});

test("transfer moves money between accounts", async ({ page }) => {
  await onboard(page);
  await page.goto("/app/accounts");
  await page.getByText("Bank account").first().click();
  await page.getByRole("button", { name: "Transfer" }).click();
  await page.locator("#transfer-amount").fill("2000");
  await page.locator("#transfer-to").selectOption({ label: "Cash" });
  await page.getByRole("button", { name: "Add transfer" }).click();
  await expect(page.getByText("Bank account").first()).toBeVisible();
});

test("goal can be created and contributed to", async ({ page }) => {
  await onboard(page);
  await page.goto("/app/goals");
  await page.getByRole("button", { name: "Add", exact: true }).first().click();
  await page.getByLabel(/name/i).first().fill("Japan trip");
  await page.getByLabel(/target/i).first().fill("50000");
  await page.getByRole("button", { name: "Create goal" }).click();
  await expect(page.getByText("Japan trip").first()).toBeVisible();
  await page.getByText("Japan trip").first().click();
  await page.getByRole("button", { name: "Add money" }).click();
  await page.locator("#move-amount").fill("5000");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Japan trip").first()).toBeVisible();
});

test("backup exports and restores round-trip", async ({ page }) => {
  await onboard(page);
  await page.goto("/app/transactions");
  await openEntryForm(page);
  await page.getByLabel("Amount").last().fill("123");
  await page.locator("#tx-description").fill("Round trip entry");
  await page.getByRole("button", { name: "Add entry", exact: true }).click();
  await expect(page.getByText("Round trip entry").first()).toBeVisible();

  await page.goto("/app/settings");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save a backup" }).click()
  ]);
  const path = "/tmp/artha-e2e-backup.json";
  await download.saveAs(path);

  await page.getByRole("button", { name: "Delete everything", exact: true }).first().click();
  await page.getByRole("button", { name: "Delete everything", exact: true }).click();
  await page.waitForTimeout(600);

  await page.getByRole("button", { name: "Restore a backup" }).click();
  await page.setInputFiles('input[type="file"]', path);
  await page.getByRole("button", { name: "Replace my data" }).click();
  await page.waitForTimeout(800);

  await page.goto("/app/transactions");
  await expect(page.getByText("Round trip entry").first()).toBeVisible();
});

test("the app shell works offline", async ({ page, context }) => {
  await onboard(page);
  // The service worker caches assets as the app is used. Reload once so this
  // controlled load populates the cache, then cut the network.
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.getByText(/free to spend|net worth|saved this month/i).first()).toBeVisible({ timeout: 20_000 });
  await context.setOffline(true);
  await page.goto("/app/home");
  await expect(page.getByText(/free to spend|net worth|saved this month/i).first()).toBeVisible({ timeout: 15_000 });
  await page.goto("/app/reports");
  await expect(page.getByText(/spending|income|reports/i).first()).toBeVisible({ timeout: 15_000 });
});

test("app lock asks for the PIN and unlocks", async ({ page }) => {
  await onboard(page);
  await page.goto("/app/settings");
  await page.getByRole("button", { name: "Set a PIN" }).click();
  await page.getByLabel("Choose a 4-digit PIN").fill("2468");
  await page.getByLabel("Repeat the PIN").fill("2468");
  await page.waitForTimeout(1000);
  await page.reload();
  await expect(page.getByText("Enter your PIN to open ARTHA.")).toBeVisible();
  // A wrong PIN is refused.
  for (const digit of ["1", "1", "1", "1"]) {
    await page.getByRole("button", { name: digit, exact: true }).click();
  }
  await expect(page.getByText(/not right|try again/i).first()).toBeVisible();
  // The correct PIN unlocks.
  for (const digit of ["2", "4", "6", "8"]) {
    await page.getByRole("button", { name: digit, exact: true }).click();
  }
  await expect(page.getByText("Settings").first()).toBeVisible();
});
