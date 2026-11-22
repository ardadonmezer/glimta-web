import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;
// PW_BASE_URL runs the suite against a deployed site instead (the post-deploy
// live check, addendum 2 L2); no local server is started then.
const LIVE = process.env.PW_BASE_URL;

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
    baseURL: LIVE ?? `http://127.0.0.1:${PORT}`,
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
      // The whole suite (addendum 2, L5); tests that need page.pdf skip
      // themselves here, and print-firefox checks the print media instead.
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
      testIgnore: /print-firefox/,
    },
  ],
  // The built site, served with the headers from public/_headers applied -
  // the CSP is enforced here exactly as it is after deployment.
  webServer: LIVE ? [] : {
    command: `node scripts/serve-dist.mjs --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
