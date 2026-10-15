import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { ROOT, loadPage, openFixture } from "./helpers";

test("masking is on by default, applied before printing and undone after", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  await expect(page.getByLabel("Mask names and addresses in the PDF")).toBeChecked();

  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  const table = page.locator("table.networks");
  await expect(table).toContainText("network_1");
  await expect(table).toContainText("00:00:01:xx:xx:xx");
  await expect(table).not.toContainText("Fjord-Lane");
  await expect(table).not.toContainText("aa:bb:01");
  await expect(page.locator("svg.spectrum text.net-label").first()).not.toContainText("Fjord");
  await expect(page.locator(".scan-header")).toContainText("masked");
  await expect(page.locator(".scan-header")).not.toContainText("v3-linux.json");

  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(table).toContainText("Fjord-Lane");
  await expect(table).not.toContainText("network_1");

  // Unticked: printing shows the real names.
  await page.getByLabel("Mask names and addresses in the PDF").uncheck();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(table).toContainText("Fjord-Lane");
});

test("the print view has the header, footer and no sponsor, and a sample PDF is written", async ({ page }, testInfo) => {
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });

  const display = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).display);
  expect(await display(".sponsor")).toBe("none");
  expect(await display(".toolbar")).toBe("none");
  expect(await display(".print-footer")).toBe("block");
  await expect(page.locator(".print-footer")).toHaveText("Created with Glimta");
  const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bodyBg).toBe("rgb(255, 255, 255)");
  const inkTeal = await page.locator(".badge").first().evaluate((el) => getComputedStyle(el).color);
  expect(inkTeal).not.toBe("rgb(48, 213, 200)");

  const dir = resolve(ROOT, "playwright-pdf");
  mkdirSync(dir, { recursive: true });
  const path = resolve(dir, "sample-v3-linux.pdf");
  await page.pdf({ path, format: "A4", printBackground: true });
  await testInfo.attach("sample-pdf", { path, contentType: "application/pdf" });
});
