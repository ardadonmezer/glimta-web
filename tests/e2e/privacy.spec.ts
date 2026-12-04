import { expect, test, type Page } from "@playwright/test";
import { zipFixtures } from "../../scripts/make-zip-fixtures.mjs";
import { ORIGIN, loadPage, openBytes, openFixture } from "./helpers";

/** Everything the viewer's own origin could keep (D33, G1). */
async function storage(page: Page) {
  const inPage = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    cookie: document.cookie,
    idb: "databases" in indexedDB ? (await indexedDB.databases()).length : 0,
    caches: "caches" in window ? (await caches.keys()).length : 0,
  }));
  const cookies = await page.context().cookies(ORIGIN);
  return { ...inPage, cookies: cookies.length };
}
const EMPTY = { local: 0, session: 0, cookie: "", idb: 0, caches: 0, cookies: 0 };

test("the viewer stores nothing: after load, a file, a zip, the demo, the PDF, the Dropbox click and the Google Drive flow", async ({ page, browserName }) => {
  // Every write is caught as it happens, not only what is left at a checkpoint.
  await page.addInitScript(() => {
    const w = window as unknown as { __writes: string[] };
    w.__writes = [];
    const note = (what: string) => w.__writes.push(what);
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      note(`storage:${k}`);
      return setItem.call(this, k, v);
    };
    const cookie = Object.getOwnPropertyDescriptor(Document.prototype, "cookie")!;
    Object.defineProperty(Document.prototype, "cookie", { get: cookie.get!, set(v: string) { note(`cookie:${v}`); cookie.set!.call(this, v); }, configurable: true });
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name: string, version?: number) {
      note(`indexeddb:${name}`);
      return open.call(this, name, version);
    };
    if ("caches" in window) {
      const cacheOpen = CacheStorage.prototype.open;
      CacheStorage.prototype.open = function (name: string) {
        note(`cache:${name}`);
        return cacheOpen.call(this, name);
      };
    }
  });
  const writes = () => page.evaluate(() => (window as unknown as { __writes: string[] }).__writes);
  await page.route("https://www.dropbox.com/**", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: "window.Dropbox = { choose(o) { o.cancel(); } };" }));
  await loadPage(page);
  expect(await storage(page), "after load").toEqual(EMPTY);
  expect(await writes(), "writes after load").toEqual([]);

  await openFixture(page, "v3-linux.json");
  await expect(page.getByRole("table")).toBeVisible();
  expect(await storage(page), "after a file").toEqual(EMPTY);

  await openBytes(page, "snapshot.zip", zipFixtures()["valid-deflate.zip"]!);
  await expect(page.locator(".snapshot-details")).toBeVisible();
  expect(await storage(page), "after a zip").toEqual(EMPTY);
  expect(await writes(), "writes after a file and a zip").toEqual([]);

  await page.goto("/?demo", { waitUntil: "networkidle" });
  await expect(page.locator(".snapshot-details")).toBeVisible();
  expect(await storage(page), "after the demo").toEqual(EMPTY);

  const during: string[] = [];
  page.on("request", (r) => during.push(r.url()));
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  // Chromium writes the PDF; the other engines render the print media (page.pdf is Chromium only).
  if (browserName === "chromium") await page.pdf({ format: "A4" });
  else await page.screenshot();
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  expect(during, "no request while preparing the PDF").toEqual([]);
  page.removeAllListeners("request");
  expect(await storage(page), "after the PDF").toEqual(EMPTY);
  expect(await writes(), "writes after the demo and the PDF").toEqual([]);

  await loadPage(page);
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect(page.locator("#status")).toHaveText("Cancelled.");
  expect(await storage(page), "after Open from Dropbox").toEqual(EMPTY);
  expect(await writes(), "writes after the Dropbox click").toEqual([]);

  // The Google Drive flow end to end against stand-ins: token, Picker, download (D50).
  await stubGoogleForStorage(page);
  await page.goto("/?gdrive", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Open from Google Drive" }).click();
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(page.getByRole("table")).toContainText("From-Drive");
  expect(await storage(page), "after Open from Google Drive").toEqual(EMPTY);
  expect(await writes(), "writes after the Google Drive flow").toEqual([]);
});

/** Minimal stand-ins for the two Google libraries and the Drive download (no real login). */
async function stubGoogleForStorage(page: Page): Promise<void> {
  await page.route("https://apis.google.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: `window.gapi = { load(n, o) { class V { setMimeTypes() { return this; } setMode() { return this; } setIncludeFolders() { return this; } setSelectFolderEnabled() { return this; } }
        class B { setAppId() { return this; } setOAuthToken() { return this; } setDeveloperKey() { return this; } setLocale() { return this; } addView() { return this; } setCallback(c) { this.c = c; return this; }
          build() { const c = this.c; return { setVisible() { c({ action: "picked", docs: [{ id: "f", name: "drive.json", sizeBytes: 200 }] }); } }; } }
        window.google = window.google || {}; window.google.picker = { DocsView: V, PickerBuilder: B, ViewId: { DOCS: "all" }, DocsViewMode: { LIST: "list" }, Action: { PICKED: "picked", CANCEL: "cancel" } }; o.callback(); } };`,
    }),
  );
  await page.route("https://accounts.google.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: `window.google = window.google || {}; window.google.accounts = { oauth2: { initTokenClient(c) { return { requestAccessToken() { c.callback({ access_token: "t", expires_in: 3599, scope: c.scope }); } }; } } };`,
    }),
  );
  await page.route("https://www.googleapis.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ schema_version: 3, scanned_at: "2026-10-06T00:00:00+00:00", source_platform: "android", networks: [{ bssid: "00:00:0c:00:00:01", ssid: "From-Drive" }] }),
    }),
  );
}
