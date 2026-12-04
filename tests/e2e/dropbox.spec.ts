import { expect, test } from "@playwright/test";
import { ORIGIN, loadPage, openFixture, requestLog } from "./helpers";

const isDropbox = (url: string): boolean => /(^|\.)dropbox\.com$|dropboxusercontent\.com$/.test(new URL(url).hostname);

test("no request to any dropbox.com origin before the Dropbox button is clicked", async ({ page }) => {
  const log = requestLog(page);
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  await page.getByRole("button", { name: "Open another file" }).click();
  await page.waitForTimeout(500);
  expect(log.filter((r) => isDropbox(r.url()))).toEqual([]);
  expect(await page.locator("script#dropboxjs").count()).toBe(0);
});

test("clicking the button loads dropins.js from www.dropbox.com with the app key, and nothing else", async ({ page }) => {
  // Serve a stand-in for dropins.js so the test never reaches Dropbox.
  const fetched: string[] = [];
  await page.route("https://www.dropbox.com/**", async (route) => {
    fetched.push(route.request().url());
    await route.fulfill({ status: 200, contentType: "text/javascript", body: "window.Dropbox = { choose(o) { o.cancel(); } };" });
  });
  await loadPage(page);
  const log = requestLog(page);
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect(page.locator("#status")).toHaveText("Cancelled.");
  expect(fetched).toEqual(["https://www.dropbox.com/static/api/2/dropins.js"]);
  expect(await page.locator("script#dropboxjs").getAttribute("data-app-key")).toBe("hs1zdu1e369ggsr");
  const thirdParty = log.map((r) => r.url()).filter((u) => !u.startsWith(ORIGIN));
  expect(thirdParty).toEqual(["https://www.dropbox.com/static/api/2/dropins.js"]);
});

test("a chosen file is fetched from the direct link in the browser and shown", async ({ page }) => {
  await page.route("https://www.dropbox.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/javascript",
      body: `window.Dropbox = { choose(o) { o.success([{ name: "cloud.json", bytes: 200, link: "https://uc1234.dl.dropboxusercontent.com/cd/0/get/cloud.json" }]); } };`,
    }),
  );
  await page.route("https://*.dropboxusercontent.com/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ schema_version: 3, scanned_at: "2026-10-06T00:00:00+00:00", source_platform: "android", networks: [{ bssid: "00:00:0c:00:00:01", ssid: "From-Dropbox" }] }),
    }),
  );
  await loadPage(page);
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect(page.getByRole("table")).toContainText("From-Dropbox");
  await expect(page.locator(".details")).toContainText("cloud.json");
});

test("after a Dropbox file, Open another file reloads the page so no third-party code stays resident", async ({ page }) => {
  await page.route("https://www.dropbox.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/javascript", body: "window.Dropbox = { choose(o) { o.cancel(); } };" }),
  );
  await loadPage(page);
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect(page.locator("#status")).toHaveText("Cancelled.");
  await openFixture(page, "v3-empty.json");
  const reloaded = page.waitForEvent("load");
  await page.getByRole("button", { name: "Open another file" }).click();
  await reloaded;
  expect(await page.evaluate(() => "Dropbox" in window)).toBe(false);
  expect(await page.locator("script#dropboxjs").count()).toBe(0);
});

test("the Chooser offers .json and .zip, with the Android hint beside the button (F3, Z2)", async ({ page }) => {
  await page.route("https://www.dropbox.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/javascript", body: "window.Dropbox = { choose(o) { window.__ext = o.extensions; o.cancel(); } };" }),
  );
  await loadPage(page);
  await expect(page.locator(".source:has([data-source=\"dropbox\"]) .source-hint")).toHaveText("Glimta for Android saves to Apps/Glimta in your Dropbox.");
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect(page.locator("#status")).toHaveText("Cancelled.");
  expect(await page.evaluate(() => (window as unknown as { __ext: string[] }).__ext)).toEqual([".json", ".zip"]);
});

test("a zip from Dropbox (application/octet-stream) is read by its signature", async ({ page }) => {
  const { zipFixtures } = await import("../../scripts/make-zip-fixtures.mjs");
  await page.route("https://www.dropbox.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/javascript", body: `window.Dropbox = { choose(o) { o.success([{ name: "glimta-snapshot.zip", bytes: 7000, link: "https://uc1234.dl.dropboxusercontent.com/cd/0/get/s.zip" }]); } };` }),
  );
  await page.route("https://*.dropboxusercontent.com/**", (route) => route.fulfill({ status: 200, contentType: "application/octet-stream", body: zipFixtures()["valid-descriptor-utf8.zip"]! }));
  await loadPage(page);
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect(page.locator(".snapshot-details")).toContainText("glimta-snapshot.zip");
});

test("a failed dropins.js load is reported, not fatal", async ({ page }) => {
  await page.route("https://www.dropbox.com/**", (route) => route.abort());
  await loadPage(page);
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect(page.locator("#status")).toHaveText("The Dropbox script could not be loaded.");
});
