/**
 * D44: an engine without CSS named pages (WebKit) prints the networks table
 * on portrait pages, in its stacked form. WebKit is detected; Chromium and
 * Firefox are forced into the same form, so the layout is checked on all
 * three engines. The emulated print media lays out at the viewport width, so
 * the viewport is A4 portrait's content width.
 */
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { ARTIFACTS, loadPage, openFixture, poppler } from "./helpers";

/** A4 portrait, 210 mm less the 2 x 14 mm page margins, at 96 px per inch. */
const PORTRAIT_WIDTH = 688;
const MASK_LABEL = "Mask names and addresses in the PDF";

/** Detection must say "no named pages" on WebKit only; elsewhere the class is forced. */
async function portraitForm(page: Page, engine: string): Promise<void> {
  // The app sets or clears the class when it starts, so it has to have started.
  await expect(page.locator("#main")).toBeVisible();
  const detected = await page.evaluate(() => document.documentElement.classList.contains("no-named-pages"));
  expect(detected, `named-pages detection on ${engine}`).toBe(engine === "webkit");
  if (!detected) await page.evaluate(() => document.documentElement.classList.add("no-named-pages"));
}

async function printMedia(page: Page): Promise<void> {
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
}

/** Every table in a .table-card fits its card, no cell overflows, the text stays at 8 pt or more. */
async function expectFits(page: Page): Promise<void> {
  for (const card of await page.locator(".table-card").all()) {
    expect(await card.evaluate((el) => getComputedStyle(el).getPropertyValue("page"))).not.toBe("landscape");
    const table = card.locator("table");
    const widths = await table.evaluate((el) => ({ scroll: el.scrollWidth, client: el.parentElement!.clientWidth }));
    expect(widths.scroll).toBeLessThanOrEqual(widths.client);
    // With overflow-wrap: normal a word is never broken; a too-long word would overflow its cell instead.
    const overflowing = await table.locator("td, th").evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent));
    expect(overflowing).toEqual([]);
    const sizes = await table.locator("td, th, td *, th *").evaluateAll((els) => els.filter((el) => el.textContent?.trim()).map((el) => parseFloat(getComputedStyle(el).fontSize)));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(10.6);
  }
}

for (const file of ["v3-linux.json", "v3-synthetic-showcase.json"]) {
  test(`without named pages the table prints in its portrait form and fits A4 portrait: ${file}`, async ({ page }, testInfo) => {
    const engine = testInfo.project.name;
    await page.setViewportSize({ width: PORTRAIT_WIDTH, height: 900 });
    await loadPage(page);
    await portraitForm(page, engine);
    await openFixture(page, file);
    // Unmasked: the vendor column is shown, the widest form of the table.
    await page.getByLabel(MASK_LABEL).uncheck();
    await printMedia(page);
    const table = page.locator("table.networks");
    await expect(table.locator("th.stack")).not.toHaveCount(0);
    // Nothing is dropped: every column title is still in the header.
    for (const title of ["SSID", "BSSID", "Band", "Ch.", "Width", "Signal", "Security"]) await expect(table.locator("thead")).toContainText(title);
    await expectFits(page);
    // Room to spare, so a different font rasteriser on another machine still fits: min-content at least 24 px under the page.
    const room = await table.evaluate((el) => {
      (el as HTMLElement).style.width = "min-content";
      const min = el.scrollWidth;
      (el as HTMLElement).style.width = "";
      return el.parentElement!.clientWidth - min;
    });
    expect(room).toBeGreaterThanOrEqual(24);
    // A name breaks only at a space (D20's last resort is not needed for these names).
    const breaks = await table.locator("td.col-ssid .net-name").evaluateAll((els) => els.filter((el) => el.textContent && !/\s/.test(el.textContent) && el.getClientRects().length > 1).map((el) => el.textContent));
    expect(breaks).toEqual([]);
    await page.locator(".table-card").screenshot({ path: resolve(ARTIFACTS, `print-table-${engine}-${file.replace(/\.json$/, "")}.png`) });
  });
}

test("without named pages the printed PDF is portrait A4 with the whole table (Chromium, the form forced)", async ({ page, browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "page.pdf is Chromium only");
  await page.setViewportSize({ width: PORTRAIT_WIDTH, height: 900 });
  await loadPage(page);
  await portraitForm(page, testInfo.project.name);
  await openFixture(page, "v3-linux.json");
  await page.getByLabel(MASK_LABEL).uncheck();
  await printMedia(page);
  const path = testInfo.outputPath("portrait.pdf");
  await page.pdf({ path, format: "A4", printBackground: true, preferCSSPageSize: true });
  const info = poppler("pdfinfo", ["-f", "1", "-l", "99", path]);
  test.skip(info === undefined, "poppler-utils is not installed; the PDF was not checked");
  const sizes = [...info!.matchAll(/^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+)/gm)].map((m) => [Number(m[1]), Number(m[2])]);
  expect(sizes.length).toBeGreaterThan(0);
  for (const [w, h] of sizes) expect(w!).toBeLessThan(h!);
  const text = poppler("pdftotext", ["-layout", path, "-"]) ?? "";
  expect(text).toContain("Features");
  expect(text).toContain("00:00:01:aa:bb:01");
});

test("without named pages the snapshot statistics table fits A4 portrait too", async ({ page }, testInfo) => {
  const engine = testInfo.project.name;
  await page.setViewportSize({ width: PORTRAIT_WIDTH, height: 900 });
  await page.goto("/?demo", { waitUntil: "networkidle" });
  await portraitForm(page, engine);
  await page.getByLabel(MASK_LABEL).uncheck();
  await printMedia(page);
  await expect(page.locator("table.stats")).toHaveCount(1);
  await expectFits(page);
  await page.locator(".table-card").first().screenshot({ path: resolve(ARTIFACTS, `print-stats-${engine}.png`) });
});
