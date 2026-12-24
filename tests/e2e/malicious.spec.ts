import { expect, test } from "@playwright/test";
import { loadPage, openFixture } from "./helpers";

test("a malicious SSID is rendered as text and runs nothing", async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await loadPage(page);
  // Every image on the page is a bundled asset, a Glimta logo or a sponsor file from this origin.
  const foreignImages = page.locator('img:not([src^="data:"]):not([src^="/brand/"]):not([src^="/sponsors/"])');
  expect(await foreignImages.count()).toBe(0);
  await openFixture(page, "v3-malicious-ssid.json");
  await expect(page.getByRole("table")).toBeVisible();

  // The literal markup is visible as text...
  const cell = page.locator("table.networks tbody td", { hasText: '<img src=x onerror="window.__pwned=1">' });
  await expect(cell).toHaveCount(1);
  await expect(page.locator("table.networks")).toContainText('"><script>window.__pwned=2</script>');
  // An unrecognised security label is "unknown" in the table and named, as text, in the notes.
  await expect(page.locator(".notes")).toContainText("security=<script>window.__pwned=3</script>");
  await expect(page.locator("table.networks")).toContainText("Evil Vendor");
  await expect(page.locator(".details")).toContainText('<iframe src="javascript:window.__pwned=4"></iframe>');

  // ...and no element was created from it.
  expect(await page.locator("table img, table script, table iframe, table b").count()).toBe(0);
  expect(await foreignImages.count()).toBe(0);
  expect(await page.locator("script:not([type=module])").count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: unknown }).__pwned)).toBeUndefined();
  expect(dialogs).toEqual([]);

  // The chart labels and titles are text nodes too.
  await expect(page.locator("svg.spectrum text.net-label", { hasText: "<img src=x" })).toHaveCount(1);
  expect(await page.locator("svg img, svg script").count()).toBe(0);

  // Masking for print renders tokens instead, still as text.
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator("table.networks")).toContainText("network_1");
  expect(await page.locator("table img, table script").count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: unknown }).__pwned)).toBeUndefined();
});
