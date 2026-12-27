import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { assembledWindowsBundle, WINDOWS_MULTI_LINK, WINDOWS_SINGLE_LINK, WINDOWS_SNAPSHOT_META } from "../windows-samples";
import { ARTIFACTS, fixturePath, loadPage, openBytes, openFixture, poppler, printedTexts } from "./helpers";

/** The Windows app's own samples on the page and in the PDF (docs/DECISIONS.md, D73). */

/** The bundle is assembled by the tests from the scans of the Windows snapshot folder; see tests/windows-samples.ts. */
const openAssembled = (page: Page): Promise<void> => openBytes(page, "assembled-here.json", Buffer.from(JSON.stringify(assembledWindowsBundle())), "application/json");
const row = (page: Page, last: string) => page.locator(`table.networks tr[data-bssid="d6:e7:a1:${last}"]`);

for (const [file, card, connected, links, security] of [
  [WINDOWS_MULTI_LINK, "WLAN 7", "Connected (2 links)Example Tower", ["5 GHz · channel 100-50 dBm", "6 GHz · channel 37-63 dBm"], "Security · same on all 3 BSSWPA3MFP required"],
  [WINDOWS_SINGLE_LINK, "WLAN 3", "ConnectedExample Harbour", ["5 GHz · channel 36-61 dBm"], "Security · same on all 2 BSSWPA2/WPA3MFP capable"],
] as const)
  test(`a single scan of the Windows app, ${links.length} link(s) (3, 4.3, 4.4)`, async ({ page }) => {
    await loadPage(page);
    await openFixture(page, file);
    await expect(page.locator("table.networks tbody tr")).toHaveCount(14);
    await expect(page.locator(".details")).toContainText("Platformwindows");
    await expect(page.locator(".details")).toContainText(`Interface${card}Sourcewlanapi:${card}`);
    await expect(page.locator(".conn-network")).toHaveText(connected);
    await expect(page.locator(".conn-link")).toHaveText([...links]);
    await expect(page.locator(".conn-security")).toHaveText(security);
    await expect(page.locator(".chip-connected")).toHaveCount(links.length);
    await expect(row(page, "50:00:00").locator("td.col-ssid")).toHaveText("hidden");
    await expect(row(page, "60:00:00").locator("td.col-ssid")).toHaveText("name not received");
    await expect(row(page, "20:00:00").locator("td.col-mld")).toHaveText("not applicable");
    await expect(row(page, "10:00:02").locator("td.col-mld")).toHaveText("d6:e7:a1:10:00:0f · link 2");
    // The incomplete element list: no claim, never "no" or "none" (4.4).
    await expect(row(page, "60:00:00").locator("td.col-mld")).toHaveText("\u2014");
    await expect(row(page, "60:00:00").locator("td.col-features")).toHaveText("not recorded: WPS, 802.11k, 802.11v");
    const notes = page.locator(".notes");
    await expect(notes).toContainText("Not applicable here (field names): center_freq2_mhz, mld_address, mlo_link_id.");
    await expect(notes).toContainText("Fields this viewer does not know were ignored: age_s.");
    await expect(notes).not.toContainText("Linux");
  });

test("the Windows snapshot's scans in a bundle assembled here: repeats are counted as repeats (6)", async ({ page }) => {
  await loadPage(page);
  await openAssembled(page);
  await expect(page.locator(".scan-list .scan-open")).toHaveCount(11);
  await expect(page.locator(".scan-invalid")).toHaveCount(0);
  await expect(page.locator("table.stats tbody tr")).toHaveCount(14);
  const presence = (last: string) => page.locator(`table.stats tr[data-bssid="d6:e7:a1:${last}"] .col-presence`);
  await expect(presence("10:00:01")).toHaveText("reported as fresh in 10 of 10 scans");
  await expect(presence("60:00:00")).toHaveText("reported as fresh in 6 of 10 scans");
  await expect(presence("90:00:00")).toHaveText("reported as fresh in 6 of 10 scans");
  await expect(page.locator(".signal-chart .point-repeat")).toHaveCount(8);
  await expect(page.locator(".swatch-ring")).toHaveCount(1);
  await expect(page.locator("main")).not.toContainText("listed in");
  await expect(page.locator("main")).not.toContainText("when the scan list was delivered");
});

test("snapshot-meta.json dropped on the page gives a message of its own (D73)", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await loadPage(page);
  const data = await page.evaluateHandle((text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], "snapshot-meta.json", { type: "application/json" }));
    return dt;
  }, readFileSync(fixturePath(WINDOWS_SNAPSHOT_META), "utf8"));
  await page.locator(".open").dispatchEvent("drop", { dataTransfer: data });
  await expect(page.getByRole("alert")).toContainText("This is the record of a Glimta snapshot folder (snapshot-meta.json), not a scan.");
  await expect(page.getByRole("alert")).not.toContainText("schema version");
  expect(errors).toEqual([]);
  // The page goes on working.
  await openFixture(page, WINDOWS_SINGLE_LINK);
  await expect(page.locator("table.networks tbody tr")).toHaveCount(14);
});

test("the masked PDF of the Windows samples holds no name, no card and no address", async ({ page, browserName }, testInfo) => {
  await loadPage(page);
  for (const file of [WINDOWS_MULTI_LINK, WINDOWS_SINGLE_LINK, "assembled"]) {
    if (file === "assembled") await openAssembled(page);
    else await openFixture(page, file);
    await expect(page.locator(file === "assembled" ? "table.stats" : "table.networks").first()).toBeVisible();
    for (const text of await printedTexts(page, browserName, testInfo.outputPath("masked.pdf"), true)) {
      expect(text, file).toContain("network_1");
      expect(text, file).toContain("card_1");
      expect(text, file).toContain("ap_14");
      expect(text, file).not.toMatch(/Example|Tower|Harbour|Orchard|Lantern|Meadow|Kiosk|Depot|Ferry|Quarry|Assembled/);
      expect(text, file).not.toMatch(/WLAN ?\d|d6:e7|(?:[0-9a-f]{2}:){5}[0-9a-f]{2}/i);
      expect(text, file).not.toContain(basename(WINDOWS_MULTI_LINK));
    }
  }
});

test("the Windows views are captured for review", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "one engine's pictures are enough");
  await loadPage(page);
  for (const name of ["multi-link", "overview"]) {
    if (name === "overview") await openAssembled(page);
    else await openFixture(page, WINDOWS_MULTI_LINK);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator("table.networks").first()).toBeVisible();
      await page.waitForTimeout(300);
      await page.screenshot({ path: resolve(ARTIFACTS, `windows-${name}-${width}.png`), fullPage: true });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const path = resolve(ARTIFACTS, `windows-${name}-masked.pdf`);
    await printedTexts(page, browserName, path, true);
    poppler("pdftoppm", ["-r", "80", "-png", path, resolve(ARTIFACTS, `windows-${name}-page`)]);
  }
});
