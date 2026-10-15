import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;

// CI runs Playwright's own browsers. Locally the system Edge stands in for
// Chromium so nothing has to be downloaded; PW_CHANNEL overrides it. Firefox
// has no system stand-in: `npx playwright install firefox` once, locally.
const channel = process.env.PW_CHANNEL ?? (process.env.CI ? undefined : "msedge");

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    // A fixed zone so the local scan time the details card shows is the same everywhere.
    timezoneId: "Europe/Berlin",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], ...(channel ? { channel } : {}) },
      testIgnore: /print-firefox/,
    },
    {
      // Only the print-media checks: Firefox cannot write a PDF through Playwright.
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
      testMatch: /print-firefox/,
    },
  ],
  // The built site, served with the headers from public/_headers applied -
  // the CSP is enforced here exactly as it is after deployment.
  webServer: {
    command: `node scripts/serve-dist.mjs --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
