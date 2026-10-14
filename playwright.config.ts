import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;

// CI runs Playwright's own Chromium. Locally the system browser is used so
// nothing has to be downloaded; PW_CHANNEL overrides either.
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
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], ...(channel ? { channel } : {}) },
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
