import { expect, test } from "@playwright/test";
import { zipFixtures } from "../../scripts/make-zip-fixtures.mjs";
import { ORIGIN, loadPage, openBytes, openFixture, requestLog } from "./helpers";

test("a snapshot bundle opens on its overview: header, scan list, signal chart, statistics, notes (D29)", async ({ page }) => {
  await loadPage(page);
  const log = requestLog(page);
  await openFixture(page, "handoff/linux/contract-snapshot.json");
  const header = page.locator(".snapshot-details");
  await expect(header).toContainText("Default");
  await expect(header).toContainText("Area 1");
  await expect(header).toContainText("2026-11-20 11:00:00 GMT+1");
  await expect(header.locator("[title='2026-11-20 10:00:00 UTC']")).toHaveCount(1);
  await expect(header).toContainText("20 s");
  await expect(header).toContainText("Warm-up scans1");
  await expect(page.locator(".scan-list li")).toHaveCount(5);
  await expect(page.locator(".scan-list li").first()).toContainText("warm-up");
  await expect(page.locator("svg.signal-chart")).toHaveCount(1);
  await expect(page.locator("svg.signal-chart .warmup-band")).toHaveCount(1);
  // R2 / section 6: presence is the number of scans with a fresh sample, warm-up excluded.
  const stats = page.locator("table.stats tbody tr");
  await expect(stats.filter({ hasText: "04:d9:f5:a5:cb:81" })).toContainText("in 4 of 4 scans");
  await expect(stats.filter({ hasText: "04:d9:f5:a5:cb:81" })).toContainText("-74.5 dBm");
  await expect(stats.filter({ hasText: "62:45:b7:81:f6:60" })).toContainText("in 3 of 4 scans");
  await expect(page.locator(".notes")).toContainText("excluded from every count and statistic");
  // The toolbar's table controls stay out of the overview.
  await expect(page.locator("#sort")).toBeHidden();
  await page.waitForTimeout(500);
  expect(log.map((r) => r.url())).toEqual([]);
});

test("a scan opens the single-scan view, with back, previous and next", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "handoff/linux/contract-snapshot.json");
  await page.locator('button.scan-open[data-scan="3"]').click();
  await expect(page.locator("#scan-heading")).toHaveText("Scan 4 of 5");
  await expect(page.locator("#scan-heading")).toBeFocused();
  await expect(page.locator("table.networks tbody tr")).toHaveCount(7);
  await page.getByRole("button", { name: "Next scan" }).click();
  await expect(page.locator("#scan-heading")).toHaveText("Scan 5 of 5");
  await page.getByRole("button", { name: "Back to the snapshot overview" }).click();
  await expect(page.locator(".scan-list")).toBeVisible();
  await expect(page.locator('button.scan-open[data-scan="4"]')).toContainText("in the PDF");
});

test("no area reads No area; an invalid scan is marked with its reason and skipped (D27)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "handoff/linux/contract-snapshot-no-area.json");
  await expect(page.locator(".snapshot-details")).toContainText("No area");
  await openFixture(page, "handoff/linux/edge-snapshot-bad-scan.json");
  const bad = page.locator(".scan-list li").nth(1);
  await expect(bad).toContainText("invalid, skipped");
  await expect(bad).toContainText("networks[0] missing bssid");
  await expect(page.locator(".snapshot-details")).toContainText("Skipped (invalid)1");
  await expect(page.locator(".notes")).toContainText("1 scan(s) could not be read and were skipped");
});

test("an unsupported bundle version is refused as made by a newer Glimta", async ({ page }) => {
  await loadPage(page);
  const text = (await import("node:fs")).readFileSync("fixtures/handoff/linux/contract-snapshot-one-scan.json", "utf8").replace('"bundle_version": 1', '"bundle_version": 2');
  await openBytes(page, "newer.json", Buffer.from(text), "application/json");
  await expect(page.getByRole("alert")).toContainText("made by a newer Glimta");
});

test("a section 7a zip opens by its signature whatever its name and type, and requests nothing (Z2)", async ({ page }) => {
  await loadPage(page);
  const log = requestLog(page);
  await openBytes(page, "download.bin", zipFixtures()["valid-extra-field.zip"]!);
  await expect(page.locator(".snapshot-details")).toContainText("Area 1");
  await expect(page.locator(".scan-list li")).toHaveCount(5);
  await page.waitForTimeout(500);
  expect(log.map((r) => r.url())).toEqual([]);
});

test("the phones' own section 7a zips open: Pixel 3 scans, Xperia 1, nothing skipped, nothing requested (D46)", async ({ page }) => {
  await loadPage(page);
  const log = requestLog(page);
  for (const [phone, count] of [["pixel", 3], ["xperia", 1]] as const) {
    await openFixture(page, `handoff/android/glimta-scans-20261114T210005Z-${phone}.zip`);
    await expect(page.locator(".snapshot-details")).toContainText("Area 1");
    await expect(page.locator(".scan-list li")).toHaveCount(count);
    await expect(page.locator(".snapshot-details")).not.toContainText("Skipped");
  }
  await page.waitForTimeout(500);
  expect(log.map((r) => r.url())).toEqual([]);
});

test("zip refusals and a skipped scan are said plainly (Z5)", async ({ page }) => {
  await loadPage(page);
  const zips = zipFixtures();
  await openBytes(page, "s.zip", zips["one-invalid-scan.zip"]!);
  await expect(page.locator(".snapshot-details")).toContainText("Skipped (invalid)1");
  await openBytes(page, "a.zip", zips["no-manifest.zip"]!);
  await expect(page.getByRole("alert")).toContainText("no manifest.json");
  await openBytes(page, "b.zip", zips["entry-too-large.zip"]!);
  await expect(page.getByRole("alert")).toContainText("more than 8 MiB");
  await openBytes(page, "c.zip", zips["total-too-large.zip"]!);
  await expect(page.getByRole("alert")).toContainText("more than 64 MiB");
  await openBytes(page, "d.zip", zips["unlisted-entry.zip"]!);
  await expect(page.getByRole("alert")).toContainText("does not list (notes.json)");
  await openBytes(page, "e.zip", zips["newer-bundle-version.zip"]!);
  await expect(page.getByRole("alert")).toContainText("made by a newer Glimta");
  await openFixture(page, "handoff/android/glimta-scans-20261114T210005Z.zip");
  await expect(page.getByRole("alert")).toContainText("no manifest.json");
});

test("Try a demo and /?demo open the configured same-origin demo; nothing else is fetched (F1)", async ({ page }) => {
  await loadPage(page);
  const log = requestLog(page);
  await page.getByRole("button", { name: "Try a demo" }).click();
  await expect(page.locator(".snapshot-details")).toContainText("Demo site");
  await expect(page.locator(".snapshot-details")).toContainText("Room A");
  await page.waitForTimeout(500);
  expect(log.map((r) => new URL(r.url()).pathname)).toEqual(["/demo/demo-snapshot.json"]);

  const direct = requestLog(page);
  await page.goto("/?demo", { waitUntil: "networkidle" });
  await expect(page.locator(".scan-list li")).toHaveCount(5);
  await expect(page.locator(".scan-list li").first()).toContainText("warm-up");
  // Every demo address is locally administered: no vendor is shown at all (L6).
  await page.locator('button.scan-open[data-scan="1"]').click();
  await expect(page.locator("th.col-vendor")).toHaveCount(0);
  expect(direct.filter((r) => !r.url().startsWith(`${ORIGIN}/`))).toEqual([]);
});

test("scans keep the order the producer received them, even when scanned_at says otherwise (R5)", async ({ page }) => {
  const bundle = JSON.parse((await import("node:fs")).readFileSync("fixtures/handoff/linux/contract-snapshot-no-area.json", "utf8"));
  // Swap the time stamps of the first two scans; the list order stays as written.
  const [a, b] = [bundle.scans[0].scanned_at, bundle.scans[1].scanned_at];
  bundle.scans[0].scanned_at = b;
  bundle.scans[1].scanned_at = a;
  await loadPage(page);
  await openBytes(page, "order.json", Buffer.from(JSON.stringify(bundle)), "application/json");
  const metas = await page.locator(".scan-list .scan-meta").allTextContents();
  expect(metas[0]).toContain("11:00:05");
  expect(metas[1]).toContain("11:00:00");
  await expect(page.locator(".notes")).toContainText("never re-sorted");
});

test("a manifest.json opened on its own is refused as the index of a zip (R4)", async ({ page }) => {
  const bundle = JSON.parse((await import("node:fs")).readFileSync("fixtures/handoff/linux/contract-snapshot.json", "utf8"));
  delete bundle.scans;
  bundle.scan_files = ["scan-01.json"];
  await loadPage(page);
  await openBytes(page, "manifest.json", Buffer.from(JSON.stringify(bundle)), "application/json");
  await expect(page.getByRole("alert")).toContainText("This is the index file of a Glimta zip - open the .zip itself.");
});
