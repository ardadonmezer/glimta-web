import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { loadPage, openFixture } from "./helpers";

test("the open view passes axe", async ({ page }) => {
  await loadPage(page);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations).toEqual([]);
});

test("the loaded view passes axe and is keyboard operable", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  await expect(page.getByRole("table")).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations).toEqual([]);

  // Tab reaches the controls; the focus ring is the outline the stylesheet sets.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const focused = page.locator(":focus");
  await expect(focused).toHaveCount(1);
  const outline = await focused.evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(outline).not.toBe("none");
});

test("the error view passes axe", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "invalid-shape.json");
  await expect(page.getByRole("alert")).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(results.violations).toEqual([]);
});

test("the snapshot overview and a snapshot scan pass axe", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "handoff/linux/contract-snapshot.json");
  await expect(page.locator("svg.signal-chart")).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
  await page.locator('button.scan-open[data-scan="1"]').click();
  await expect(page.locator("#scan-heading")).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
});
