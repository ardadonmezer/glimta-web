import { expect, test } from "@playwright/test";
import { fixturePath, loadPage, openFixture, requestLog } from "./helpers";

test("opening a fixture via the file picker renders it, with zero network requests afterwards", async ({ page }) => {
  await loadPage(page);
  const log = requestLog(page);

  await openFixture(page, "v3-linux.json");
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByRole("row")).toHaveCount(9); // header + 8 networks

  // Header facts as written in the file.
  const header = page.locator(".details");
  await expect(header).toContainText("linux");
  await expect(header).toContainText("wlan0");
  // The scan time in the viewer's zone (Europe/Berlin in playwright.config.ts) with the stamp as written beside it.
  await expect(header).toContainText("2026-10-03 16:21:48 GMT+2");
  await expect(header).toContainText("as written: 2026-10-03T14:21:48+00:00");
  await expect(header).toContainText("7.8 kB");

  // The data contract made visible: hidden, inferred vendor, multi-owner prefix, unknown width.
  const rows = page.locator("table.networks tbody tr");
  await expect(rows.filter({ hasText: "02:00:01:aa:bb:03" })).toContainText("hidden");
  await expect(rows.filter({ hasText: "02:00:01:aa:bb:03" })).toContainText("XEROX CORPORATION");
  await expect(rows.filter({ hasText: "02:00:01:aa:bb:03" }).locator(".chip-qualifier")).toHaveText("inferred");
  await expect(rows.filter({ hasText: "08:00:30:12:34:56" })).toContainText("CERN / NETWORK RESEARCH CORPORATION");
  await expect(rows.filter({ hasText: "de:ad:be:ef:00:08" })).toContainText("encrypted (type unknown)");
  await expect(rows.filter({ hasText: "00:00:01:aa:bb:01" })).toContainText("connected");
  await expect(rows.filter({ hasText: "00:00:01:aa:bb:01" })).toContainText("20 %");

  // The overview counts what the table lists.
  const tiles = page.locator(".tiles");
  await expect(tiles).toContainText("Networks8");
  await expect(tiles).toContainText("2.4 GHz3");
  await expect(tiles).toContainText("6 GHz2");
  await expect(tiles).toContainText("-48 dBm");
  await expect(tiles).toContainText("Fjord-Lane-5G");
  await expect(page.locator(".dist-block").first()).toContainText("Wi-Fi 6: 3");
  await expect(page.locator(".dist-block").nth(1)).toContainText("WPA3: 3");

  // Charts: one SVG per band present in the file.
  await expect(page.locator("svg.spectrum")).toHaveCount(3);
  await expect(page.locator("svg.spectrum path.net")).toHaveCount(7);
  await expect(page.locator("svg.spectrum line.net-marker")).toHaveCount(1);

  await page.waitForTimeout(1000);
  expect(log.map((r) => r.url())).toEqual([]);
});

test("the Choose a file button opens the native picker", async ({ page }) => {
  // Register before loading so the interception is in place long before the click.
  const chooser = page.waitForEvent("filechooser");
  await loadPage(page);
  await page.getByRole("button", { name: "Choose a file" }).click();
  await (await chooser).setFiles(fixturePath("v3-empty.json"));
  await expect(page.locator(".details")).toContainText("v3-empty.json");
});

test("the page itself makes no third-party request on load", async ({ page }) => {
  const log = requestLog(page);
  await loadPage(page);
  const origins = new Set(log.map((r) => new URL(r.url()).origin));
  expect([...origins]).toEqual(["http://127.0.0.1:4173"]);
});

test("sorting re-renders without a request and keeps unknown values last", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  const log = requestLog(page);
  await page.getByLabel("Sort by").selectOption("ssid");
  const last = page.locator("table.networks tbody tr").last();
  await expect(last).toContainText("hidden");
  await page.getByLabel("Sort by").selectOption("signal");
  await expect(page.locator("table.networks tbody tr").first()).toContainText("-48 dBm");
  expect(log).toEqual([]);
});

test("drag-and-drop opens a file too", async ({ page }) => {
  await loadPage(page);
  const dataTransfer = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.items.add(new File([JSON.stringify({ schema_version: 3, scanned_at: "2026-10-06T00:00:00+00:00", source_platform: "windows", networks: [{ bssid: "00:00:01:00:00:01", ssid: "Dropped" }] })], "dropped.json", { type: "application/json" }));
    return dt;
  });
  await page.locator(".open").dispatchEvent("drop", { dataTransfer });
  await expect(page.getByRole("table")).toContainText("Dropped");
  await expect(page.locator(".details")).toContainText("windows");
});

test("Open another file returns to the open panel", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-empty.json");
  await expect(page.locator(".details")).toContainText("Networks");
  await page.getByRole("button", { name: "Open another file" }).click();
  await expect(page.getByRole("button", { name: "Choose a file" })).toBeFocused();
});
