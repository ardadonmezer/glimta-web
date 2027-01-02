import { expect, test, type Page } from "@playwright/test";
import { loadPage, openBytes, openFixture, poppler, printedTexts, visibleText } from "./helpers";

/** The reader rules for damaged files on the page and in the PDF (docs/DECISIONS.md, D70, D72), and the Linux side's sample (D71). */

type Raw = Record<string, unknown>;
const BSS = { hidden: false, freq_mhz: 5180, band: "5", channel: 36, width_mhz: 80, center_freq_mhz: 5210, signal_dbm: -55, encrypted: true, security: "WPA3", mfp: "required", generation: 7, associated: false };
const scan = (networks: Raw[], i = 0, extra: Raw = {}): Raw => ({ schema_version: 3, scanned_at: `2026-12-20T10:00:0${i}+00:00`, source_platform: "android", networks, ...extra });
const bundle = (scans: Raw[]): Raw => ({ kind: "snapshot", bundle_version: 1, meta: { site: { id: "s", name: "Site" }, started_at: "2026-12-20T10:00:00+00:00", ended_at: "2026-12-20T10:00:09+00:00", warmup_scans: 0 }, scans });
const open = (page: Page, value: Raw): Promise<void> => openBytes(page, "damaged.json", Buffer.from(JSON.stringify(value)), "application/json");
const GOOD = scan([{ ...BSS, bssid: "02:00:00:70:00:01", ssid: "Orchard" }]);
const WRONG = scan([
  { ...BSS, bssid: "00:00:0c:11:22:31", ssid: 5, associated: "yes", encrypted: "no", security: ["Open"], ft: 1, wps: "x", akm_suites: [1], vendor: 7, not_applicable_fields: ["mfp", 5] },
  { ...BSS, bssid: "02:00:00:70:00:02", ssid: "Meadow" },
], 1);

test("wrong types: the file opens, alone and in a bundle; unknown or not recorded, never a claim (D70)", async ({ page }) => {
  await loadPage(page);
  const check = async (): Promise<void> => {
    const row = page.locator('table.networks tr[data-bssid="00:00:0c:11:22:31"]');
    await expect(row.locator("td.col-ssid")).toHaveText("unknown");
    await expect(row.locator("td.col-security")).toHaveText("unknown");
    // Not looked up, although the prefix has an owner.
    await expect(row.locator("td.col-vendor")).toHaveText("unknown");
    await expect(row.locator("td.col-mfp")).toHaveText("required");
    await expect(page.locator(".connected-card")).toHaveCount(0);
    await expect(page.locator(".notes")).toContainText('Out of range, too long or of the wrong type, and shown as "unknown" (field names): ssid, security, vendor, akm_suites.');
    await expect(page.locator(".notes")).toContainText("Not recorded for 1 of 2 networks (field name): associated.");
    expect(await page.locator("main").innerText()).not.toMatch(/\bOpen\b(?! another)|Cisco/);
  };
  await open(page, WRONG);
  await check();
  await open(page, bundle([GOOD, WRONG]));
  await expect(page.locator(".scan-invalid")).toHaveCount(0);
  await page.locator('button.scan-open[data-scan="1"]').click();
  await check();
});

test("a bssid that is not an address: a clear refusal; in a bundle the scan is skipped and counted (D70)", async ({ page }) => {
  await loadPage(page);
  const bad = scan([{ ...BSS, bssid: "02:00:00:70:00:01", ssid: "Orchard" }, { ...BSS, bssid: "02-00-00-70-00-02", ssid: "Meadow" }], 1);
  const problem = 'networks[1].bssid is not an address (six pairs of hex digits with colons): "02-00-00-70-00-02"';
  await open(page, bad);
  await expect(page.getByRole("alert")).toContainText("does not match the Glimta scan schema");
  await expect(page.locator(".problems li")).toHaveText([problem]);
  await expect(page.locator("table.networks")).toHaveCount(0);
  await open(page, bundle([GOOD, bad, GOOD]));
  await expect(page.locator(".scan-invalid .problems li")).toHaveText([problem]);
  await expect(page.locator(".notes").first()).toContainText("1 scan(s) could not be read and were skipped");
  await expect(page.locator("table.stats tbody tr")).toHaveCount(1);
  await expect(page.locator("table.stats .col-presence").last()).toContainText("of 2 scans");
});

test("an upper-case bssid is the same network in the next scan, and the masked PDF does not show it in any case (D70)", async ({ page, browserName }, testInfo) => {
  const upper = "AA:BB:CC:70:0E:0F";
  const at = (bssid: string, i: number): Raw => scan([{ ...BSS, bssid, ssid: "Orchard", last_seen_boottime_s: 100 + i * 8 }], i, { last_heard_basis: "heard" });
  await loadPage(page);
  for (const value of [at(upper, 0), bundle([at(upper, 0), at(upper.toLowerCase(), 1)])]) {
    await open(page, value);
    if ("scans" in value) {
      await expect(page.locator("table.stats tbody tr")).toHaveCount(1);
      await expect(page.locator("table.stats .col-presence").last()).toHaveText("reported as fresh in 2 of 2 scans");
    }
    await expect(page.locator("main")).toContainText(upper.toLowerCase());
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await page.emulateMedia({ media: "print" });
    const texts = [await page.locator("main").evaluate((el) => [el.textContent, ...[...el.querySelectorAll("[title], [aria-label]")].flatMap((x) => [x.getAttribute("title"), x.getAttribute("aria-label")])].join("\n"))];
    if (browserName === "chromium") {
      const path = testInfo.outputPath("upper-case.pdf");
      await page.pdf({ path, format: "A4", printBackground: true, preferCSSPageSize: true });
      const text = poppler("pdftotext", ["-layout", path, "-"]);
      if (text !== undefined) texts.push(text);
    }
    for (const text of texts) {
      expect(text).toContain("ap_1");
      expect(text).not.toMatch(/aa:bb:cc|70:0e:0f/i);
    }
    await page.emulateMedia({ media: "screen" });
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  }
});

test("the Linux side's Android snapshot: delivery times, two links, vendors by rule 5.5 (D71)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "handoff/linux/android-snapshot-synthetic-v1.json");
  await expect(page.locator(".scan-list .scan-meta")).toHaveText([/14 networks/, /11 networks/, /14 networks/, /14 networks/]);
  await expect(page.locator(".notes").first()).toContainText("This file records when the scan list was delivered, not when each network was heard.");
  await expect(page.locator("table.stats tbody tr")).toHaveCount(18);
  const stat = (bssid: string) => page.locator(`table.stats tr[data-bssid="${bssid}"]`);
  await expect(stat("3a:1a:11:56:78:b5").locator(".col-presence")).toHaveText("listed in 4 of 4 scans");
  await expect(stat("3a:1a:11:56:78:b5").locator("td.num.mono")).toHaveText(["-89 dBm", "-86.7 dBm", "-85 dBm"]);
  await expect(stat("00:03:7f:12:34:a8").locator(".col-presence")).toHaveText("listed in 3 of 4 scans");
  await expect(stat("62:00:5e:00:54:20").locator(".stat-merged")).toHaveText("-83 dBm (one scan)");
  expect(await page.locator("main").innerText()).not.toMatch(/fresh|repeat/i);

  const vendor = (bssid: string) => page.locator(`table.networks tr[data-bssid="${bssid}"] td.col-vendor`);
  await page.locator('button.scan-open[data-scan="0"]').click();
  await expect(page.locator(".conn-network")).toHaveText("Connected (2 links)home mlo");
  await expect(vendor("00:1a:11:56:78:b4")).toHaveText("Google, Inc. from address");
  await expect(vendor("3a:1a:11:56:78:b4")).toHaveText("Google, Inc. from address inferred");
  // The second scan has no global sibling for it: no name.
  await page.getByRole("button", { name: "Back to the snapshot overview" }).click();
  await page.locator('button.scan-open[data-scan="1"]').click();
  await expect(page.locator(".conn-network")).toHaveText("Connected (2 links)home mlo");
  await expect(vendor("3a:1a:11:56:78:b4")).toHaveText("\u2014");
  await expect(vendor("62:03:7f:12:34:a3")).toHaveText("Atheros Communications, Inc. from address inferred");
});

/** A scan with every case of D72: a readable and an unreadable MLD address, both cases of hex, broken hex beside a name. */
const NAMES = scan(
  [
    { ...BSS, bssid: "02:00:00:70:00:01", ssid: "Orchard", associated: true },
    { ...BSS, bssid: "02:00:00:70:00:02", ssid: "Orchard", ssid_hex: "4F72E4", security: "WPA2" },
    { ...BSS, bssid: "02:00:00:70:00:03", ssid: null, ssid_hex: "48E46D" },
    { ...BSS, bssid: "02:00:00:70:00:04", ssid: "Meadow", ssid_hex: "48e46" },
    { ...BSS, bssid: "02:00:00:70:00:05", ssid: "Quarry", mld_address: "router", not_applicable_fields: ["mlo_link_id"] },
  ],
  1,
);

test("names and MLD addresses that cannot be read, alone and in a bundle (D72)", async ({ page }) => {
  await loadPage(page);
  const row = (last: string) => page.locator(`table.networks tr[data-bssid="02:00:00:70:00:${last}"]`);
  const check = async (): Promise<void> => {
    await expect(row("02").locator("td.col-ssid")).toHaveText("unknown");
    await expect(row("03").locator("td.col-ssid")).toContainText("48e46d");
    await expect(row("04").locator("td.col-ssid")).toHaveText("Meadow");
    await expect(row("05").locator("td.col-mld")).toHaveText("unknown");
    // The contradicting BSS is not in the own network: one BSS, WPA3, nothing that differs.
    await expect(page.locator(".conn-security")).toContainText("WPA3");
    await expect(page.locator(".conn-security")).not.toContainText("WPA2");
    const notes = page.locator(".notes");
    await expect(notes).toContainText("1 network(s) carry both ssid and ssid_hex");
    await expect(notes).toContainText('shown as "unknown" (field names): ssid_hex, mld_address.');
    await expect(notes).not.toContainText("Not applicable here");
    expect(await visibleText(page)).not.toMatch(/4f72e4|router/i);
  };
  await open(page, NAMES);
  await check();
  // An address in either case is evidence, so the claim beside it holds.
  await open(page, scan([{ ...BSS, bssid: "02:00:00:70:00:01", ssid: "Orchard", mld_address: "02:00:00:70:01:0C" }, { ...BSS, bssid: "02:00:00:70:00:02", ssid: "Meadow", not_applicable_fields: ["mld_address", "mlo_link_id"] }]));
  await expect(row("01").locator("td.col-mld")).toContainText("02:00:00:70:01:0c");
  await expect(row("02").locator("td.col-mld")).toHaveText("not applicable");
  await open(page, bundle([GOOD, NAMES]));
  await expect(page.locator(".scan-invalid")).toHaveCount(0);
  await expect(page.locator('table.stats tr[data-bssid="02:00:00:70:00:02"] .col-network')).toHaveText("unknown");
  expect(await visibleText(page)).not.toMatch(/4f72e4/i);
  await page.locator('button.scan-open[data-scan="1"]').click();
  await check();
});

test("a contradicting name is in no form on the page, in a tooltip or in either PDF (D72, rule 4)", async ({ page, browserName }, testInfo) => {
  // Alone in the file, so that no other network can bring the name in.
  const both = scan([{ ...BSS, bssid: "02:00:00:70:00:01", ssid: "Orchard", ssid_hex: "4F72E4", associated: true }, { ...BSS, bssid: "02:00:00:70:00:02", ssid: "Meadow" }]);
  const forms = /orchard|4f72e4/i;
  await loadPage(page);
  for (const [name, value] of [["scan", both], ["bundle", bundle([both, both])]] as const) {
    await open(page, value);
    await page.locator("svg.spectrum .net-group").first().focus();
    expect(await visibleText(page), name).not.toMatch(forms);
    for (const masked of [true, false])
      for (const text of await printedTexts(page, browserName, testInfo.outputPath(`${name}-${masked}.pdf`), masked)) {
        expect(text, name).not.toMatch(forms);
        expect(text, name).toContain(masked ? "network_1" : "unknown");
        if (masked) expect(text, name).not.toContain("Meadow");
        else expect(text, name).toContain("Meadow");
      }
  }
});
