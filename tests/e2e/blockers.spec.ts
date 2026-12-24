/** Glimta's own footer bar under the hiding rules of an ad blocker (docs/DECISIONS.md, D69). */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { loadPage, openFixture } from "./helpers";

const HIDING_CSS = ".sponsor, .sponsor-link, .sponsor-text, .sponsor-image, .sponsor-button { display: none !important; }";

/** Through a same-origin stylesheet: the page's CSP refuses an inline one. */
async function hideSponsorNames(page: Page): Promise<void> {
  await page.route("**/test-hiding-rules.css", (route) => route.fulfill({ contentType: "text/css", body: HIDING_CSS }));
  await page.addStyleTag({ url: "/test-hiding-rules.css" });
  // The rules are really in force, or the test would prove nothing.
  const probe = await page.evaluate(() => {
    const el = document.body.appendChild(document.createElement("p"));
    el.className = "sponsor-text";
    const { display } = getComputedStyle(el);
    el.remove();
    return display;
  });
  expect(probe).toBe("none");
}

const loaded = (img: Locator) => img.evaluate((el: HTMLImageElement) => el.decode().then(() => el.naturalWidth > 0, () => false));

/** Found by what a visitor sees, never by class name. */
async function expectWholeBar(page: Page, oneRow: boolean): Promise<void> {
  const footer = page.locator(".site-footer");
  const logo = footer.getByRole("link", { name: "Glimta", exact: true }).getByRole("img");
  const text = footer.getByText("Glimta scans your WiFi on Linux, Windows and Android and writes the files this viewer opens.");
  const button = footer.getByRole("link", { name: "Get Glimta" });
  for (const part of [logo, text, button]) await expect(part).toBeVisible();
  expect(await loaded(logo)).toBe(true);
  const [l, s, b] = [(await logo.boundingBox())!, (await text.boundingBox())!, (await button.boundingBox())!];
  expect(s.x).toBeGreaterThanOrEqual(l.x + l.width);
  if (oneRow) expect(b.x).toBeGreaterThanOrEqual(s.x + s.width);
  else expect(b.y).toBeGreaterThanOrEqual(s.y + s.height); // on a phone the button has its own row
}

for (const width of [1440, 390]) {
  test(`at ${width} px an ad blocker's sponsor rules leave logo, sentence and button in place on every screen (D69)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await loadPage(page);
    await hideSponsorNames(page);
    await expectWholeBar(page, width === 1440);
    await openFixture(page, "handoff/linux/contract-snapshot.json");
    await expect(page.locator("svg.signal-chart")).toBeVisible();
    await expectWholeBar(page, width === 1440);
    await openFixture(page, "v3-linux.json");
    await expect(page.locator("svg.spectrum")).toHaveCount(3);
    await expectWholeBar(page, width === 1440);
  });
}

for (const path of ["/no/such/page", "/licenses"]) {
  test(`${path} loads its logo from the neutral path (D69)`, async ({ page }) => {
    await page.goto(path);
    const logo = page.getByRole("img", { name: "Glimta" });
    await expect(logo).toHaveAttribute("src", "/brand/glimta-on-dark.svg");
    expect(await loaded(logo)).toBe(true);
  });
}
