import { expect, test } from "@playwright/test";
import { loadPage, openFixture } from "./helpers";

// Firefox cannot write a PDF through Playwright, so the print media is
// emulated and the computed styles checked (docs/DECISIONS.md, D20).
test("Firefox: the print styles apply and the in-flow footer line stands in for the margin box", async ({ page, browserName }) => {
  test.skip(browserName !== "firefox", "the Firefox project only");
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  await expect(page.getByRole("table")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  const display = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).display);
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(255, 255, 255)");
  expect(await display(".toolbar")).toBe("none");
  expect(await display(".glimta-bar")).toBe("none");
  expect(await display(".print-header")).toBe("flex");
  const marginBoxes = await page.evaluate(() => document.body.classList.contains("margin-boxes"));
  expect(await display(".print-footer")).toBe(marginBoxes ? "none" : "block");
  await expect(page.locator("table.networks")).toContainText("network_1");
  await expect(page.locator("table.networks")).not.toContainText("Fjord-Lane");
  const sizes = await page.locator("svg.spectrum text").evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(10.6);
  // Said in the report: whether Firefox kept the @page margin box.
  console.log(`firefox margin boxes: ${marginBoxes}`);
});
