import { expect, test } from "@playwright/test";
import { loadPage, openFixture, printedTexts, visibleText } from "./helpers";

/** Linux 0.2.0 files: edge cases built from the contract (docs/DECISIONS.md, D74), and the samples its own export wrote (D75). */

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

const SAMPLE = "handoff/linux/linux-0.2.0-scan.json";
const SAMPLE_NO_ELEMENTS = "handoff/linux/linux-0.2.0-scan-no-elements.json";

test("the Linux 0.2.0 sample: what the page shows, and the full notes", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, SAMPLE);
  const cell = (last: string, col: string) => page.locator(`table.networks tr[data-bssid="02:00:00:00:00:${last}"] td.col-${col}`);
  await expect(page.locator("table.networks tbody tr")).toHaveCount(7);
  await expect(page.locator(".details")).toContainText("Interfacecard 1Sourceiw:card 1Networks7");
  await expect(page.locator(".conn-network")).toHaveText("Connectedexample-home");
  await expect(page.locator(".conn-link")).toHaveText(["5 GHz \u00b7 channel 36-48 dBm"]);
  await expect(page.locator(".conn-security")).toHaveText("SecurityWPA2MFP none");
  await expect(cell("02", "ssid")).toContainText("636166e9");
  await expect(cell("05", "ssid")).toHaveText("example-cut");
  await expect(cell("06", "ssid")).toHaveText("name not received");
  await expect(cell("07", "ssid")).toHaveText("hidden");
  await expect(cell("07", "ssid").locator(".net-name")).not.toHaveAttribute("title");
  await expect(cell("01", "mld")).toHaveText("not applicable");
  await expect(cell("03", "mld")).toHaveText("02:00:00:00:00:07 \u00b7 link 3");
  await expect(cell("04", "mld")).toHaveText("02:00:00:00:00:07 \u00b7 link unread");
  await expect(cell("01", "features")).toHaveText("none");
  await expect(cell("05", "security")).toHaveText("encrypted, type unknown");
  for (const last of ["05", "06"]) for (const col of ["mfp", "stations", "utilisation", "features", "mld"]) await expect(cell(last, col)).toHaveText("\u2014");
  await expect(page.locator(".notes li")).toHaveText([
    "Not present in this file: Vendor.",
    "Not applicable here (field names): center_freq2_mhz, mld_address, mlo_link_id.",
    "Vendor names without a mark come from the file.",
  ]);
  const text = await visibleText(page);
  expect(text).not.toMatch(OLD);
  // age_s is read and not shown (D76).
  expect(text).not.toMatch(/age_s|21\.7/);
});

test("the Linux 0.2.0 sample without raw elements: what the page shows, and the full notes", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, SAMPLE_NO_ELEMENTS);
  await expect(page.locator(".details")).toContainText("Interfacecard 1Sourceiw:card 1Networks2");
  await expect(page.locator("table.networks td.col-ssid")).toHaveText(["name not received", "name not received"]);
  await expect(page.locator("table.networks td.col-security")).toHaveText(["encrypted, type unknown", "Open"]);
  await expect(page.locator(".notes li")).toHaveText([
    "Not present in this file: Vendor, Width, MFP, Wi-Fi, Stations, Util., Features, MLO.",
    "Not collected on this platform for this scan (field names): mld_address, mlo_link_id, mfp, group_cipher, pairwise_ciphers, akm_suites, wps, rm_neighbor_report, bss_transition, ft, station_count, channel_utilisation.",
    "Vendor names without a mark come from the file.",
  ]);
  expect(await visibleText(page)).not.toMatch(OLD);
  await expect(page.locator("main")).not.toContainText(/\bhidden\b/);
});

test("the masked PDF of the Linux 0.2.0 samples holds no name, no card label and no address", async ({ page, browserName }, testInfo) => {
  await loadPage(page);
  for (const [file, count] of [[SAMPLE, 7], [SAMPLE_NO_ELEMENTS, 2]] as const) {
    await openFixture(page, file);
    await expect(page.locator("table.networks tbody tr")).toHaveCount(count);
    for (const text of await printedTexts(page, browserName, testInfo.outputPath("masked.pdf"), true)) {
      expect(text, file).toContain("network_1");
      expect(text, file).toContain("card_1");
      expect(text, file).toContain(`ap_${count}`);
      expect(text, file).not.toMatch(/example|636166e9|card 1/i);
      // Colons only, as the viewer writes an address: the axis labels "-90-80-70-60-50-40" are no address.
      expect(text, file).not.toMatch(/(?:[0-9a-f]{2}:){5}[0-9a-f]{2}|02:00:00/i);
      expect(text, file).not.toContain("linux-0.2.0");
    }
  }
});
