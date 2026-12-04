import { expect, test } from "@playwright/test";
import { ORIGIN, fixturePath, loadPage, openFixture, requestLog } from "./helpers";

test("opening a fixture via the file picker renders it, with zero network requests afterwards", async ({ page }) => {
  await loadPage(page);
  const log = requestLog(page);

  await openFixture(page, "v3-linux.json");
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByRole("row")).toHaveCount(9); // header + 8 networks

  const header = page.locator(".details");
  await expect(header).toContainText("linux");
  await expect(header).toContainText("wlan0");
  await expect(header).toContainText("2026-10-03 16:21:48 GMT+2");
  await expect(header).toContainText("as written: 2026-10-03T14:21:48+00:00");

  // The file's own vendor claims, shown as written with their basis.
  const rows = page.locator("table.networks tbody tr");
  const row = (bssid: string) => rows.filter({ hasText: bssid });
  await expect(row("02:00:01:aa:bb:03")).toContainText("hidden");
  await expect(row("02:00:01:aa:bb:03")).toContainText("XEROX CORPORATION");
  await expect(row("02:00:01:aa:bb:03").locator(".chip-qualifier")).toHaveText("inferred");
  await expect(row("08:00:30:12:34:56")).toContainText("CERN / NETWORK RESEARCH CORPORATION");
  // The shared words (D25): a null security beside encrypted, a null width.
  await expect(row("de:ad:be:ef:00:08")).toContainText("encrypted, type unknown");
  await expect(row("de:ad:be:ef:00:08").locator("td.col-width")).toHaveText("unread");
  await expect(row("00:00:01:aa:bb:01")).toContainText("connected");
  await expect(row("00:00:01:aa:bb:01")).toContainText("20 %");
  // Signal: bars and the number (D26).
  await expect(row("00:00:01:aa:bb:01").locator(".sig-bars")).toHaveAttribute("aria-label", /of 4 bars/);

  const tiles = page.locator(".tiles");
  await expect(tiles).toContainText("Networks8");
  await expect(tiles).toContainText("2.4 GHz3");
  await expect(tiles).toContainText("-48 dBm");
  await expect(page.locator(".dist-block").first()).toContainText("Wi-Fi 6: 3");
  await expect(page.locator(".dist-block").nth(1)).toContainText("WPA3: 3");

  // Charts: one SVG per band; colours are per BSSID, set as attributes.
  await expect(page.locator("svg.spectrum")).toHaveCount(3);
  await expect(page.locator("svg.spectrum path.net")).toHaveCount(7);
  await expect(page.locator("svg.spectrum line.net-marker")).toHaveCount(1);
  expect(await page.locator("svg.spectrum path.net").first().getAttribute("stroke")).toMatch(/^hsl\(\d+, 75%, 66%\)$/);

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
  expect([...origins]).toEqual([ORIGIN]);
});

test("sorting re-renders without a request and keeps unknown values last", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  const log = requestLog(page);
  await page.getByLabel("Sort by").selectOption("ssid");
  await expect(page.locator("table.networks tbody tr").last()).toContainText("hidden");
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

test("the footer links come from site.json; Privacy and Terms show with legalPagesLive; Licenses is the viewer's own page; Source opens the public repository (L3, D45, D48, D49)", async ({ page }) => {
  const site = JSON.parse((await import("node:fs")).readFileSync("site.json", "utf8"));
  await loadPage(page);
  const links = page.locator(".footer-meta a");
  const expected = [["Glimta", "https://glimta.app"], ["About the viewer", "https://glimta.app/web"]];
  if (site.legalPagesLive) expected.push(["Privacy", "https://glimta.app/privacy"], ["Terms", "https://glimta.app/terms"]);
  expected.push(["Licenses", "/licenses"], ["support@glimta.app", "mailto:support@glimta.app"], ["Source", "https://github.com/ardadonmezer/glimta-web"]);
  await expect(links).toHaveText(expected.map((e) => e[0]!));
  expect(await links.evaluateAll((els) => els.map((a) => a.getAttribute("href")))).toEqual(expected.map((e) => e[1]));
  expect(site.legalPagesLive).toBe(true);
  expect(site.links.source).toBe("https://github.com/ardadonmezer/glimta-web");
  const source = links.last();
  await expect(source).toHaveAttribute("target", "_blank");
  await expect(source).toHaveAttribute("rel", "noopener noreferrer");
});
