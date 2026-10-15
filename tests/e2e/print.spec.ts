import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { ARTIFACTS, LINUX_FIXTURE_SECRETS, loadPage, openFixture, poppler } from "./helpers";

const MASK_LABEL = "Mask names and addresses in the PDF";

test("masking is on by default, applied before printing and undone after", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  await expect(page.getByLabel(MASK_LABEL)).toBeChecked();

  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  const table = page.locator("table.networks");
  await expect(table).toContainText("network_1");
  await expect(table).toContainText("00:00:01:xx:xx:xx");
  await expect(table).not.toContainText("Fjord-Lane");
  await expect(table).not.toContainText("aa:bb:01");
  await expect(page.locator("svg.spectrum text.net-label").first()).not.toContainText("Fjord");
  await expect(page.locator(".tiles")).not.toContainText("Fjord");
  await expect(page.locator(".details")).toContainText("masked");
  await expect(page.locator(".details")).not.toContainText("v3-linux.json");
  // A masked report carries the stamp as written, not the printing machine's zone.
  await expect(page.locator(".details")).toContainText("2026-10-03T14:21:48+00:00");
  await expect(page.locator(".details")).not.toContainText("GMT+2");
  // One token per network everywhere: the connected tile, its dome's label and its table row agree.
  const connectedToken = await page.locator(".tile-connected .tile-value").textContent();
  expect(connectedToken).toMatch(/^network_\d+$/);
  await expect(page.locator('svg.spectrum .net-label[data-bssid="00:00:01:aa:bb:01"]')).toHaveText(connectedToken!);
  await expect(page.locator('tr[data-bssid="00:00:01:aa:bb:01"] .net-name')).toHaveText(connectedToken!);
  const weakest = await page.locator('tr[data-bssid="de:ad:be:ef:00:08"] .net-name').textContent();
  await expect(page.locator('svg.spectrum .net-label[data-bssid="de:ad:be:ef:00:08"]')).toHaveText(weakest!);
  expect(weakest).not.toBe(connectedToken);

  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(table).toContainText("Fjord-Lane");
  await expect(table).not.toContainText("network_1");

  // Unticked: printing shows the real names.
  await page.getByLabel(MASK_LABEL).uncheck();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(table).toContainText("Fjord-Lane");
});

test("an interface name that embeds a MAC is masked too; the mask leaves everything else", async ({ page }) => {
  await loadPage(page);
  await page.locator("#file-input").setInputFiles({
    name: "usb.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ schema_version: 3, scanned_at: "2026-10-06T00:00:00+00:00", source_platform: "linux", "interface": "wlx04421a68474f", source: "iw:wlx04421a68474f", networks: [{ bssid: "00:00:01:00:00:01", ssid: "Hidden-Mac", channel: 1, band: "2.4" }] })),
  });
  await expect(page.locator(".details")).toContainText("wlx04421a68474f");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator(".details")).toContainText("wlxxxxxxxxxxxxx");
  await expect(page.locator(".details")).not.toContainText("04421a68474f");
  await expect(page.locator(".details")).toContainText("linux");
  await expect(page.locator(".details")).toContainText("iw:wlxxxxxxxxxxxxx");
});

test("the print view is a white report with our footer and no sponsor; the masked PDF carries no name, address or file name", async ({ page }, testInfo) => {
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });

  const display = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).display);
  expect(await display(".sponsor")).toBe("none");
  expect(await display(".toolbar")).toBe("none");
  expect(await display(".site-header")).toBe("none");
  expect(await display(".print-header")).toBe("flex");
  await expect(page.locator(".print-header")).toContainText("Glimta scan report");
  await expect(page.locator(".print-header")).toContainText("Scan date 2026-10-03");
  const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bodyBg).toBe("rgb(255, 255, 255)");
  const chipInk = await page.locator(".chip").first().evaluate((el) => getComputedStyle(el).color);
  expect(chipInk).not.toBe("rgb(48, 213, 200)");
  // Chromium keeps the @page margin box, so the in-flow footer line steps aside; elsewhere it shows.
  const marginBoxes = await page.evaluate(() => document.body.classList.contains("margin-boxes"));
  expect(await display(".print-footer")).toBe(marginBoxes ? "none" : "block");
  await expect(page.locator(".print-footer")).toHaveText("Created with Glimta · Scan date 2026-10-03");

  const path = resolve(ARTIFACTS, "sample-v3-linux-masked.pdf");
  await page.pdf({ path, format: "A4", printBackground: true, preferCSSPageSize: true });
  await testInfo.attach("sample-pdf", { path, contentType: "application/pdf" });
  // The same report with backgrounds stripped, as a print dialog may do: it must still read (D20).
  await page.pdf({ path: resolve(ARTIFACTS, "sample-v3-linux-masked-no-backgrounds.pdf"), format: "A4", printBackground: false, preferCSSPageSize: true });

  // The PDF's own text (A4 in D13): nothing from the fixture that names a network, a device or the file.
  const text = poppler("pdftotext", ["-layout", path, "-"]);
  test.skip(text === undefined, "poppler-utils (pdftotext) is not installed; the PDF text was not checked");
  for (const secret of LINUX_FIXTURE_SECRETS) expect(text, secret).not.toContain(secret);
  expect(text).toContain("network_1");
  expect(text).toContain("00:00:01:xx:xx:xx");
  expect(text).toContain("Created with Glimta");
  expect(text).toMatch(/page 1 of \d+/);
  // The PDF metadata title is the app name, never the file name.
  const info = poppler("pdfinfo", [path]) ?? "";
  expect(info).toMatch(/^Title:\s+Glimta Web$/m);
  expect(info).not.toContain("v3-linux");

  // The pages as PNG, for the CI artifact and the review.
  poppler("pdftoppm", ["-r", "80", "-png", path, resolve(ARTIFACTS, "pdf-page")]);
  poppler("pdftoppm", ["-r", "80", "-png", resolve(ARTIFACTS, "sample-v3-linux-masked-no-backgrounds.pdf"), resolve(ARTIFACTS, "pdf-nobg-page")]);
  expect(readdirSync(ARTIFACTS).filter((f) => /^pdf-page-\d+\.png$/.test(f)).length).toBeGreaterThanOrEqual(2);
});

test("in print the table has its own landscape pages and fits them without breaking a word; rows, cards and charts avoid a page break", async ({ page }) => {
  // A4 landscape at 96 dpi is 1123 px wide; the 12 mm landscape @page margins leave 1032 px (D20).
  await page.setViewportSize({ width: 1032, height: 800 });
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  const table = page.locator("table.networks");
  expect(await page.locator(".table-card").evaluate((el) => getComputedStyle(el).getPropertyValue("page"))).toBe("landscape");
  expect(await page.locator(".chart-card").first().evaluate((el) => getComputedStyle(el).getPropertyValue("page"))).toBe("auto");
  const widths = await table.evaluate((el) => ({ scroll: el.scrollWidth, client: el.parentElement!.clientWidth }));
  expect(widths.scroll).toBeLessThanOrEqual(widths.client);
  // The smallest table text is 8 pt.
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
  // Tiles are drawn with borders, not fills.
  const tile = await page.locator(".tile").first().evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, border: getComputedStyle(el).borderTopWidth }));
  expect(tile.bg).toBe("rgb(255, 255, 255)");
  expect(parseFloat(tile.border)).toBeGreaterThan(0);
  // The smallest SVG text is 8 pt (10.67 px) or more.
  const sizes = await page.locator("svg text").evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(10.6);
});
