import { defineConfig } from "@playwright/test";

/**
 * End-to-end tests run against the production static export (npm run build),
 * served by scripts/serve-out.mjs. No network access is needed: everything
 * financial happens in the browser's IndexedDB.
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:4173",
    viewport: { width: 1280, height: 900 }
  },
  webServer: {
    command: "node scripts/serve-out.mjs",
    port: 4173,
    reuseExistingServer: true,
    timeout: 15_000
  }
});
