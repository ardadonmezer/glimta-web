import { expect, test, type Page, type Route } from "@playwright/test";
import { ORIGIN, loadPage, openFixture, requestLog } from "./helpers";

/** Every Google host the flow could touch, and a few it must never touch (D50, D51). */
const isGoogle = (url: string): boolean => /(^|\.)(google\.com|googleapis\.com|gstatic\.com|googleusercontent\.com|google-analytics\.com|googletagmanager\.com)$/.test(new URL(url).hostname);

const GAPI = "https://apis.google.com/js/api.js";
const GIS = "https://accounts.google.com/gsi/client";
const TOKEN = "ya29.stub-token-never-stored";

type Scenario = "pick" | "pick-zip" | "cancel-picker" | "popup-blocked" | "consent-closed" | "consent-denied" | "big";

/** The Picker configuration a test wants back, per page (a function is exposed once per page). */
const current = new WeakMap<Page, { seen: { picker?: Record<string, unknown> } }>();

/**
 * Stand-ins for the two Google libraries: no real login, no request leaves
 * the test. The scenario decides what the token client and the Picker do.
 */
async function stubGoogle(page: Page, scenario: Scenario, seen: { picker?: Record<string, unknown> } = {}): Promise<string[]> {
  const fetched: string[] = [];
  const target = current.get(page);
  if (target) target.seen = seen;
  else {
    const holder = { seen };
    current.set(page, holder);
    await page.exposeFunction("__pickerConfig", (config: Record<string, unknown>) => {
      holder.seen.picker = config;
    });
  }
  await page.route("https://apis.google.com/**", async (route: Route) => {
    fetched.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: `
        window.gapi = { load(name, o) {
          const scenario = ${JSON.stringify(scenario)};
          const config = {};
          class DocsView { constructor(v) { config.view = v; }
            setMimeTypes(t) { config.mimeTypes = t; return this; } setMode(m) { config.mode = m; return this; }
            setIncludeFolders(f) { config.folders = f; return this; } setSelectFolderEnabled(f) { config.selectFolder = f; return this; } }
          class PickerBuilder {
            setAppId(a) { config.appId = a; return this; } setOAuthToken(t) { config.token = t; return this; }
            setDeveloperKey(k) { config.key = k; return this; } setLocale(l) { config.locale = l; return this; }
            addView(v) { return this; } setCallback(c) { this.c = c; return this; }
            build() { const c = this.c; return { setVisible() { window.__pickerConfig(config);
              if (scenario === "cancel-picker") c({ action: "cancel" });
              else if (scenario === "pick-zip") c({ action: "picked", docs: [{ id: "zip-1", name: "glimta-scans.zip", sizeBytes: 1234 }] });
              else if (scenario === "big") c({ action: "picked", docs: [{ id: "big-1", name: "big.json" }] });
              else c({ action: "picked", docs: [{ id: "file-1", name: "drive-scan.json", sizeBytes: 200 }] }); } }; }
          }
          window.google = window.google || {};
          window.google.picker = { DocsView, PickerBuilder, ViewId: { DOCS: "all" }, DocsViewMode: { LIST: "list" }, Action: { PICKED: "picked", CANCEL: "cancel" } };
          o.callback();
        } };`,
    });
  });
  await page.route("https://accounts.google.com/**", async (route: Route) => {
    fetched.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: `
        window.google = window.google || {};
        window.google.accounts = { oauth2: {
          initTokenClient(c) { return { requestAccessToken() {
            const scenario = ${JSON.stringify(scenario)};
            // Was this called inside the user's click? (undefined where the engine has no userActivation.)
            const active = navigator.userActivation ? navigator.userActivation.isActive : null;
            (window.__tokenRequests = window.__tokenRequests || []).push(active);
            if (window.__tokenRequested) window.__tokenRequested(active);
            window.__tokenConfig = { client_id: c.client_id, scope: c.scope };
            if (scenario === "popup-blocked") c.error_callback({ type: "popup_failed_to_open" });
            else if (scenario === "consent-closed") c.error_callback({ type: "popup_closed" });
            else if (scenario === "consent-denied") c.callback({ error: "access_denied" });
            else c.callback({ access_token: ${JSON.stringify(TOKEN)}, expires_in: 3599, scope: c.scope });
          } }; },
          hasGrantedAllScopes(r, s) { return (r.scope || "").split(" ").includes(s); },
        } };`,
    });
  });
  return fetched;
}

/** The two clicks (D52): the first loads Google's scripts, the second signs in inside the click. */
async function openDrive(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Open from Google Drive" }).click();
  await expect(page.locator("#status")).toHaveText('Google is ready. Click "Continue with Google" to sign in and choose a file.');
  await page.getByRole("button", { name: "Continue with Google" }).click();
}

const SCAN = JSON.stringify({ schema_version: 3, scanned_at: "2026-10-06T00:00:00+00:00", source_platform: "android", networks: [{ bssid: "00:00:0c:00:00:01", ssid: "From-Drive" }] });

test("without ?gdrive the button shows too, and nothing from Google is requested before the click (D53)", async ({ page }) => {
  const log = requestLog(page);
  await loadPage(page);
  await expect(page.getByRole("button", { name: "Open from Dropbox" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open from Google Drive" })).toBeVisible();
  await expect(page.getByText("A scan, snapshot or session you saved to your Google Drive.")).toBeVisible();
  await openFixture(page, "v3-linux.json");
  await page.getByRole("button", { name: "Open another file" }).click();
  await page.waitForTimeout(300);
  expect(log.filter((r) => isGoogle(r.url())).map((r) => r.url())).toEqual([]);
  expect(await page.locator("script#gapi, script#gis").count()).toBe(0);
});

test("?gdrive is harmless: the same button in its card, and nothing from Google before the click", async ({ page }) => {
  const log = requestLog(page);
  await page.goto("/?gdrive", { waitUntil: "networkidle" });
  const button = page.getByRole("button", { name: "Open from Google Drive" });
  await expect(button).toBeVisible();
  await expect(page.locator('.source[data-card="gdrive"]')).toHaveText("Google DriveA scan, snapshot or session you saved to your Google Drive.Open from Google Drive");
  await openFixture(page, "v3-linux.json");
  await page.getByRole("button", { name: "Open another file" }).click();
  await expect(button).toBeVisible();
  await page.waitForTimeout(300);
  expect(log.filter((r) => isGoogle(r.url())).map((r) => r.url())).toEqual([]);
  expect(await page.locator("script#gapi, script#gis").count()).toBe(0);
  expect(await page.evaluate(() => "gapi" in window || "google" in window)).toBe(false);
});

test("the click loads the two Google scripts, asks for drive.file, opens the Picker and downloads the picked file with the token in a header", async ({ page }) => {
  const seen: { picker?: Record<string, unknown> } = {};
  const fetched = await stubGoogle(page, "pick", seen);
  const downloads: { url: string; auth: string | undefined }[] = [];
  await page.route("https://www.googleapis.com/**", async (route) => {
    downloads.push({ url: route.request().url(), auth: route.request().headers()["authorization"] });
    await route.fulfill({ status: 200, contentType: "application/json", body: SCAN, headers: { "access-control-allow-origin": "*" } });
  });
  const consoleText: string[] = [];
  page.on("console", (m) => consoleText.push(m.text()));
  await page.goto("/?gdrive", { waitUntil: "networkidle" });
  const log = requestLog(page);
  await openDrive(page);
  await expect(page.getByRole("table")).toContainText("From-Drive");
  await expect(page.locator(".details")).toContainText("drive-scan.json");

  expect(fetched.sort()).toEqual([GIS, GAPI].sort());
  expect(downloads).toEqual([{ url: "https://www.googleapis.com/drive/v3/files/file-1?alt=media", auth: `Bearer ${TOKEN}` }]);
  const thirdParty = log.map((r) => r.url()).filter((u) => !u.startsWith(ORIGIN));
  expect(thirdParty.sort()).toEqual([GIS, GAPI, "https://www.googleapis.com/drive/v3/files/file-1?alt=media"].sort());
  expect(await page.evaluate(() => (window as unknown as { __tokenConfig: unknown }).__tokenConfig)).toEqual({
    client_id: "444129201678-g490gbr08nmer7cfqopa2ne4fdsdbeoe.apps.googleusercontent.com",
    scope: "https://www.googleapis.com/auth/drive.file",
  });
  expect(seen.picker).toEqual({
    view: "all",
    mimeTypes: "application/json,application/zip,application/x-zip-compressed,application/x-zip,application/octet-stream",
    mode: "list",
    folders: true,
    selectFolder: false,
    appId: "444129201678",
    token: TOKEN,
    key: "AIzaSyAvQ3NxeZdbzdxlG101ryAEhs-8gWFknFM",
    locale: "en",
  });
  // The token goes to Google only: not into the address, the document or the console.
  expect(page.url()).not.toContain(TOKEN);
  expect(await page.content()).not.toContain(TOKEN);
  expect(consoleText.join("\n")).not.toContain(TOKEN);
});

test("a picked zip is told by its signature and opens as a snapshot", async ({ page }) => {
  const { zipFixtures } = await import("../../scripts/make-zip-fixtures.mjs");
  await stubGoogle(page, "pick-zip");
  await page.route("https://www.googleapis.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/octet-stream", body: Buffer.from(zipFixtures()["valid-deflate.zip"]!), headers: { "access-control-allow-origin": "*" } }),
  );
  await page.goto("/?gdrive", { waitUntil: "networkidle" });
  await openDrive(page);
  await expect(page.locator(".snapshot-details")).toBeVisible();
});

test("a picked session opens as a session", async ({ page }) => {
  const { sessionZip } = await import("../session-files");
  await stubGoogle(page, "pick-zip");
  const body = sessionZip({ turns: [[{ bssid: "02:00:00:00:00:01", signal_dbm: -50 }], { skip: "scan_failed" }] });
  await page.route("https://www.googleapis.com/**", (route) => route.fulfill({ status: 200, contentType: "application/octet-stream", body, headers: { "access-control-allow-origin": "*" } }));
  await page.goto("/?gdrive", { waitUntil: "networkidle" });
  await openDrive(page);
  await expect(page.locator(".session-details")).toBeVisible();
});

for (const [scenario, message] of [
  ["cancel-picker", "Cancelled."],
  ["popup-blocked", 'The Google sign-in window was blocked. Click "Continue with Google" again, or allow pop-ups for this site.'],
  ["consent-closed", "Google sign-in was cancelled, or access to Drive was not given."],
  ["consent-denied", "Google sign-in was cancelled, or access to Drive was not given."],
] as const) {
  test(`${scenario}: a clear status, nothing thrown, nothing downloaded`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await stubGoogle(page, scenario);
    const downloads: string[] = [];
    await page.route("https://www.googleapis.com/**", (route) => {
      downloads.push(route.request().url());
      return route.abort();
    });
    await page.goto("/?gdrive", { waitUntil: "networkidle" });
    await openDrive(page);
    await expect(page.locator("#status")).toHaveText(message);
    // An error keeps the page and its second step; a cancelled pick starts a clean page at the first (D83).
    await expect(page.getByRole("button", { name: scenario === "cancel-picker" ? "Open from Google Drive" : "Continue with Google" })).toBeEnabled();
    expect(await page.evaluate(() => "gapi" in window)).toBe(scenario !== "cancel-picker");
    expect(downloads).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("the Google scripts not loading, a failed download and a file over the limit are said plainly", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("https://apis.google.com/**", (route) => route.abort());
  await page.route("https://accounts.google.com/**", (route) => route.abort());
  await page.goto("/?gdrive", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Open from Google Drive" }).click();
  await expect(page.locator("#status")).toHaveText("The Google scripts could not be loaded.");
  await page.unrouteAll();

  await stubGoogle(page, "pick");
  await page.route("https://www.googleapis.com/**", (route) => route.fulfill({ status: 404, body: "", headers: { "access-control-allow-origin": "*" } }));
  await page.goto("/?gdrive", { waitUntil: "networkidle" });
  await openDrive(page);
  await expect(page.locator("#status")).toHaveText("The file could not be downloaded from Google Drive (HTTP 404).");
  await page.unrouteAll();

  await stubGoogle(page, "big");
  await page.route("https://www.googleapis.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: Buffer.alloc(26 * 1024 * 1024, 0x20), headers: { "access-control-allow-origin": "*" } }),
  );
  await page.goto("/?gdrive", { waitUntil: "networkidle" });
  await openDrive(page);
  await expect(page.locator(".error")).toContainText("25 MB");
  expect(errors).toEqual([]);
});

test("after a Google Drive file, Open another file reloads the page so no Google code or token stays", async ({ page }) => {
  await stubGoogle(page, "pick");
  await page.route("https://www.googleapis.com/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: SCAN, headers: { "access-control-allow-origin": "*" } }));
  await page.goto("/?gdrive", { waitUntil: "networkidle" });
  await openDrive(page);
  await expect(page.getByRole("table")).toContainText("From-Drive");
  await Promise.all([page.waitForEvent("load"), page.getByRole("button", { name: "Open another file" }).click()]);
  expect(await page.evaluate(() => "gapi" in window || "google" in window)).toBe(false);
  await expect(page.getByRole("button", { name: "Open from Google Drive" })).toBeVisible();
});

test("the first click only loads Google's scripts and turns the button into Continue with Google; the second asks for the token inside the click (D52)", async ({ page }) => {
  const fetched = await stubGoogle(page, "cancel-picker");
  // The cancelled pick loads the page anew (D83): what the click asked for is noted outside it.
  const requests: (boolean | null)[] = [];
  await page.exposeFunction("__tokenRequested", (active: boolean | null) => void requests.push(active));
  await page.goto("/?gdrive", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Open from Google Drive" }).click();
  const next = page.getByRole("button", { name: "Continue with Google" });
  await expect(next).toBeVisible();
  await expect(next).toBeFocused();
  await expect(page.getByRole("button", { name: "Open from Google Drive" })).toHaveCount(0);
  expect(fetched.sort()).toEqual([GIS, GAPI].sort());
  expect(await page.evaluate(() => (window as unknown as { __tokenRequests?: unknown[] }).__tokenRequests)).toBeUndefined();
  await next.click();
  await expect(page.locator("#status")).toHaveText("Cancelled.");
  expect(requests).toHaveLength(1);
  // Where the engine reports it, the request ran while the click's activation was live.
  expect(requests[0]).not.toBe(false);
  expect(fetched).toHaveLength(2);
});
