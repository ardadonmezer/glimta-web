import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { ARTIFACTS, LINUX_FIXTURE_SECRETS, ROOT, loadPage, openFixture, oui, poppler } from "./helpers";

const MASK_LABEL = "Mask names and addresses in the PDF";

test("masking is on by default, mirrors the Linux tokens, is applied before printing and undone after (E1)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  await expect(page.getByLabel(MASK_LABEL)).toBeChecked();

  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  const table = page.locator("table.networks");
  await expect(table).toContainText("network_1");
  await expect(table).toContainText("ap_1");
  await expect(table).not.toContainText("Fjord-Lane");
  await expect(table).not.toContainText("00:00:01");
  // No vendor and no locally administered flag in a masked report (D30).
  await expect(page.locator("th.col-vendor")).toHaveCount(0);
  await expect(table).not.toContainText("XEROX");
  await expect(page.locator(".details")).toContainText("card_1");
  await expect(page.locator(".details")).not.toContainText("wlan0");
  await expect(page.locator(".details")).not.toContainText("v3-linux.json");
  await expect(page.locator(".details")).toContainText("2026-10-03T14:21:48+00:00");
  await expect(page.locator(".details")).not.toContainText("GMT+2");
  // One token per network everywhere: the Connected card, its bell's label and its table row agree.
  const connectedToken = await page.locator(".connected-card .conn-name").textContent();
  expect(connectedToken).toMatch(/^network_\d+$/);
  await expect(page.locator('svg.spectrum .net-label[data-bssid="ap_1"]')).toHaveText(connectedToken!);
  await expect(page.locator('tr[data-bssid="ap_1"] .net-name')).toHaveText(connectedToken!);
  // Tokens follow file order (Linux Mapping): the first network is network_1 and ap_1.
  await expect(page.locator('tr[data-bssid="ap_1"] td.col-bssid')).toHaveText("ap_1");
  // The markup holds no address either (D78).
  expect(await page.locator(".results").innerHTML()).not.toContain("00:00:01:aa:bb:01");

  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(table).toContainText("Fjord-Lane");
  await expect(table).not.toContainText("network_1");

  await page.getByLabel(MASK_LABEL).uncheck();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(table).toContainText("Fjord-Lane");
});

test("an interface name that embeds a MAC becomes a card token; the source is reduced to its kind", async ({ page }) => {
  await loadPage(page);
  await page.locator("#file-input").setInputFiles({
    name: "usb.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ schema_version: 3, scanned_at: "2026-10-06T00:00:00+00:00", source_platform: "linux", interface: "wlx04421a68474f", source: "iw:wlx04421a68474f", networks: [{ bssid: "00:00:01:00:00:01", ssid: "Hidden-Mac", channel: 1, band: "2.4" }] })),
  });
  await expect(page.locator(".details")).toContainText("wlx04421a68474f");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator(".details")).toContainText("card_1");
  await expect(page.locator(".details")).not.toContainText("04421a68474f");
  await expect(page.locator(".details")).not.toContainText("wlx");
  await expect(page.locator(".details")).toContainText("iw");
});

const PDF_ONLY = "page.pdf is Chromium only; Firefox and WebKit check the print media instead";

test("the print view is a white report with our footer and no Glimta bar; the masked PDF carries no name, address, vendor, card or file name (E3)", async ({ page, browserName }, testInfo) => {
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });

  const display = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).display);
  expect(await display(".glimta-bar")).toBe("none");
  expect(await display(".toolbar")).toBe("none");
  expect(await display(".site-header")).toBe("none");
  expect(await display(".print-header")).toBe("flex");
  await expect(page.locator(".print-header")).toContainText("Glimta scan report");
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(255, 255, 255)");
  // Print strokes are the dark variant of the network's hue (D26).
  expect(await page.locator("svg.spectrum path.net").first().getAttribute("stroke")).toMatch(/^hsl\(\d+, 75%, 38%\)$/);
  const marginBoxes = await page.evaluate(() => document.body.classList.contains("margin-boxes"));
  expect(await display(".print-footer")).toBe(marginBoxes ? "none" : "block");

  test.skip(browserName !== "chromium", PDF_ONLY);
  const path = testInfo.outputPath("v3-linux-masked.pdf");
  await page.pdf({ path, format: "A4", printBackground: true, preferCSSPageSize: true });
  const text = poppler("pdftotext", ["-layout", path, "-"]);
  test.skip(text === undefined, "poppler-utils (pdftotext) is not installed; the PDF text was not checked");
  for (const secret of LINUX_FIXTURE_SECRETS) expect(text, secret).not.toContain(secret);
  expect(text).toContain("network_1");
  expect(text).toContain("ap_1");
  expect(text).toContain("card_1");
  expect(text).toContain("Created with Glimta");
  expect(text).toMatch(/page 1 of \d+/);
  const info = poppler("pdfinfo", [path]) ?? "";
  expect(info).toMatch(/^Title:\s+Glimta Web$/m);
});

test("a masked snapshot PDF: the summary then the selected scan, one masker for all scans, nothing that names a place, network, device or file (E1-E3)", async ({ page, browserName }, testInfo) => {
  const bundle = JSON.parse(readFileSync(resolve(ROOT, "fixtures/handoff/linux/contract-snapshot.json"), "utf8")) as { scans: Array<{ interface: string; source: string; networks: Array<{ bssid: string; ssid: string | null; vendor: string | null }> }> };
  const networks = bundle.scans.flatMap((s) => s.networks);
  const secrets = [
    ...new Set([
      ...networks.flatMap((n) => [n.bssid, oui(n.bssid), n.ssid ?? "", n.vendor ?? ""]),
      ...bundle.scans.flatMap((s) => [s.interface, s.source.split(":")[1]!]),
      "Default",
      "Area 1",
      "contract-snapshot.json",
    ]),
  ].filter((x) => x.length > 1);
  await loadPage(page);
  await openFixture(page, "handoff/linux/contract-snapshot.json");
  await page.locator('button.scan-open[data-scan="2"]').click();
  await page.getByRole("button", { name: "Back to the snapshot overview" }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-header")).toContainText("Glimta snapshot report");
  await expect(page.locator(".snapshot-details")).toContainText("area_1");
  await expect(page.locator(".snapshot-details")).toContainText("area_2");
  await expect(page.locator("#scan-report-heading")).toHaveText("Scan report: Scan 3 of 5");
  // The same token for the same BSS in the statistics (all scans) and the scan report.
  const statToken = await page.locator('table.stats tr[data-bssid="ap_1"] .net-name').textContent();
  await expect(page.locator('.scan-report tr[data-bssid="ap_1"] .net-name')).toHaveText(statToken!);
  test.skip(browserName !== "chromium", PDF_ONLY);
  const path = testInfo.outputPath("snapshot-masked.pdf");
  await page.pdf({ path, format: "A4", printBackground: true, preferCSSPageSize: true });
  const text = poppler("pdftotext", ["-layout", path, "-"]);
  test.skip(text === undefined, "poppler-utils (pdftotext) is not installed; the PDF text was not checked");
  for (const secret of secrets) expect(text, secret).not.toContain(secret);
  for (const token of ["network_1", "ap_1", "card_1", "area_1", "Scan report"]) expect(text).toContain(token);
});

test("the masked PDF pages of synthetic files are written for review (I3)", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", PDF_ONLY);
  for (const [name, file, open] of [
    ["single", "v3-synthetic-showcase.json", false],
    ["snapshot", "", true],
  ] as const) {
    await page.emulateMedia({ media: "screen" });
    if (file) {
      await loadPage(page);
      await openFixture(page, file);
    } else await page.goto("/?demo", { waitUntil: "networkidle" });
    if (open) {
      await page.locator('button.scan-open[data-scan="1"]').click();
      await page.getByRole("button", { name: "Back to the snapshot overview" }).click();
    }
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await page.emulateMedia({ media: "print" });
    const path = resolve(ARTIFACTS, `pdf-${name}-masked.pdf`);
    await page.pdf({ path, format: "A4", printBackground: true, preferCSSPageSize: true });
    poppler("pdftoppm", ["-r", "80", "-png", path, resolve(ARTIFACTS, `pdf-${name}-page`)]);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  }
  const pages = readdirSync(ARTIFACTS).filter((f) => /^pdf-(single|snapshot)-page-\d+\.png$/.test(f));
  test.skip(!poppler("pdfinfo", ["-v"]) && pages.length === 0, "poppler-utils is not installed");
  expect(pages.length).toBeGreaterThanOrEqual(3);
});

test("in print the table has its own landscape pages and fits them without breaking a word; rows, cards and charts avoid a page break", async ({ page }) => {
  await page.setViewportSize({ width: 1032, height: 800 });
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  // WebKit has no CSS named pages (page: landscape): the table cannot get landscape pages there (D42).
  // (WebKit answers CSS.supports("page", ...) with true but computes nothing.)
  const namedPages = (await page.locator(".table-card").evaluate((el) => getComputedStyle(el).getPropertyValue("page"))) !== "";
  test.skip(!namedPages, "this engine has no CSS named pages; the table prints in its portrait form (D42, D44; print-portrait.spec.ts)");
  const table = page.locator("table.networks");
  expect(await page.locator(".table-card").evaluate((el) => getComputedStyle(el).getPropertyValue("page"))).toBe("landscape");
  expect(await page.locator(".chart-card").first().evaluate((el) => getComputedStyle(el).getPropertyValue("page"))).toBe("auto");
  const widths = await table.evaluate((el) => ({ scroll: el.scrollWidth, client: el.parentElement!.clientWidth }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client);
  const cellSizes = await table.locator("td, th").evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
  expect(Math.min(...cellSizes)).toBeGreaterThanOrEqual(10.6);
  for (const th of await table.locator("th").all()) {
    const m = await th.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth, ws: getComputedStyle(el).whiteSpace }));
    expect(m.ws).toBe("nowrap");
    expect(m.scroll).toBeLessThanOrEqual(m.client);
  }
  const avoid = async (selector: string) => {
    for (const el of await page.locator(selector).all()) expect(await el.evaluate((e) => getComputedStyle(e).breakInside), selector).toBe("avoid");
  };
  await avoid("table.networks tbody tr");
  await avoid(".card");
  await avoid(".chart-card");
  await avoid(".tile");
  await avoid(".connected-card");
  const sizes = await page.locator("svg text").evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(10.6);
});
