import { expect, test } from "@playwright/test";
import { loadPage, openFixture, printedTexts, visibleText } from "./helpers";

/** Linux 0.2.0 files, built from the contract before its release (docs/DECISIONS.md, D74). */

const OLD = /0\.1\.x|escape text|SSID element was not received/;

test("a Linux 0.2.0 scan opens without a word about Linux 0.1.x; a missing name is never hidden (3.3)", async ({ page, browserName }, testInfo) => {
  await loadPage(page);
  await openFixture(page, "rev16/linux-020-scan.json");
  const cell = (last: string, col: string) => page.locator(`table.networks tr[data-bssid="02:00:00:16:00:${last}"] td.col-${col}`);
  await expect(page.locator(".details")).toContainText("Interfacecard 1Sourcenl80211:card 1");
  await expect(cell("22", "ssid")).toContainText("48e46d");
  await expect(cell("23", "ssid")).toHaveText("hidden");
  await expect(cell("23", "ssid").locator(".net-name")).not.toHaveAttribute("title");
  await expect(cell("25", "ssid")).toHaveText("name not received");
  await expect(cell("27", "ssid")).toHaveText("Kiosk\\x41");
  await expect(cell("27", "ssid").locator(".net-name")).not.toHaveAttribute("title");
  await expect(cell("21", "mld")).toHaveText("02:00:00:16:01:00 · link unread");
  await expect(cell("22", "mld")).toHaveText("not applicable");
  await expect(cell("24", "mld")).toHaveText("\u2014");
  await expect(cell("24", "features")).toHaveText("802.11k; not recorded: WPS, 802.11v, 802.11r");
  await expect(cell("26", "width")).toHaveAttribute("title", /5210 MHz and 5775 MHz/);
  expect(await visibleText(page)).not.toMatch(OLD);
  for (const masked of [true, false]) for (const text of await printedTexts(page, browserName, testInfo.outputPath(`linux020-${masked}.pdf`), masked)) {
    expect(text).not.toMatch(OLD);
    if (masked) expect(text).not.toMatch(/card 1|Orchard|Quarry|Meadow|Kiosk|48e46d|02:00:00/);
  }
});

test("a Linux 0.2.0 scan without raw elements: not collected, and no name is called hidden (4.1)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "rev16/linux-020-not-available.json");
  await expect(page.locator("table.networks td.col-ssid .net-name")).toHaveText(["name not received", "name not received"]);
  await expect(page.locator(".notes")).toContainText("Not collected on this platform for this scan (field names): mld_address, mlo_link_id, mfp,");
  expect(await visibleText(page)).not.toMatch(OLD);
  await expect(page.locator("main")).not.toContainText(/\bhidden\b/);
});

test("a Linux 0.1.0 scan keeps its note and its tooltip (9)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "handoff/linux/linux-scan.json");
  await expect(page.locator(".notes")).toContainText('Written by Linux 0.1.x: "hidden" also covers');
  await expect(page.locator(".hidden-name").first()).toHaveAttribute("title", /^Linux 0\.1\.x also writes hidden/);
});
