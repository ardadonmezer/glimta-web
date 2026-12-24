import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { ARTIFACTS, ROOT, loadPage, openFixture } from "./helpers";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

async function labelBoxes(page: Page): Promise<Box[][]> {
  return page.locator("svg.spectrum").evaluateAll((svgs) =>
    svgs.map((svg) =>
      Array.from(svg.querySelectorAll("text.net-label")).map((el) => {
        const b = (el as SVGGraphicsElement).getBBox();
        return { x: b.x, y: b.y, w: b.width, h: b.height };
      }),
    ),
  );
}

const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

for (const [width, ratio, tolerance] of [
  [1440, 16 / 7, 0.02],
  [390, 4 / 3, 0.02],
] as const) {
  test(`at ${width} px the charts keep their ratio, text size and label spacing, and a screenshot is written`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await loadPage(page);
    await openFixture(page, "v3-synthetic-showcase.json");
    await expect(page.getByRole("table")).toBeVisible();
    await page.waitForTimeout(200);

    const charts = page.locator("svg.spectrum");
    await expect(charts).toHaveCount(3);
    const boxes = await charts.evaluateAll((els) =>
      els.map((el) => {
        const [, , w, h] = (el.getAttribute("viewBox") ?? "").split(" ").map(Number);
        const r = el.getBoundingClientRect();
        return { w: w!, h: h!, par: el.getAttribute("preserveAspectRatio"), rw: r.width, rh: r.height };
      }),
    );
    for (const b of boxes) {
      expect(b.par).not.toBe("none");
      expect(Math.abs(b.w / b.h - ratio)).toBeLessThanOrEqual(ratio * tolerance);
      expect(b.rh).toBeGreaterThanOrEqual(220);
      // Rendered at its own size: no stretching in either direction.
      expect(Math.abs(b.rw / b.rh - b.w / b.h)).toBeLessThan(0.02);
    }
    // One geometry for every band.
    expect(new Set(boxes.map((b) => `${b.w}x${b.h}`)).size).toBe(1);

    const sizes = await page.locator("svg.spectrum text").evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize) * ((el.closest("svg")!.getBoundingClientRect().width || 1) / Number(el.closest("svg")!.getAttribute("viewBox")!.split(" ")[2]))));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(10.9);

    for (const chart of await labelBoxes(page)) {
      for (let i = 0; i < chart.length; i++) for (let j = i + 1; j < chart.length; j++) expect(overlap(chart[i]!, chart[j]!), `labels ${i} and ${j}`).toBe(false);
    }

    // Column headers never break inside a word.
    for (const th of await page.locator("table.networks th").all()) {
      const m = await th.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return { lines: new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top))).size, ws: getComputedStyle(el).whiteSpace };
      });
      expect(m.ws).toBe("nowrap");
      expect(m.lines).toBeLessThanOrEqual(1);
    }
    // No sideways scroll of the page itself.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    await page.screenshot({ path: resolve(ARTIFACTS, `single-scan-${width}.png`), fullPage: true });

    // The snapshot overview and one of its scans: the invented demo (L6, I3).
    await page.goto("/?demo", { waitUntil: "networkidle" });
    await expect(page.locator("svg.signal-chart")).toBeVisible();
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: resolve(ARTIFACTS, `snapshot-overview-${width}.png`), fullPage: true });
    await page.locator('button.scan-open[data-scan="1"]').click();
    await expect(page.locator("#scan-heading")).toBeVisible();
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: resolve(ARTIFACTS, `snapshot-scan-${width}.png`), fullPage: true });
  });
}

test("no screenshot, demo or document uses the Android sample derived from a real scan, or a file with real vendor prefixes (I1, I2)", () => {
  const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
  for (const p of ["site.json", "tests/e2e/design.spec.ts", "README.md", "docs/DECISIONS.md"]) expect(read(p), p).not.toContain(["02", "single", "scan", "with", "ies"].join("-"));
  const shots = read("tests/e2e/design.spec.ts").split("test(\"no screenshot")[0]!;
  for (const name of ["v3-linux.json", "handoff/linux/"]) expect(shots, name).not.toContain(name);
});

test("the open view at both widths is captured too", async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await loadPage(page);
    await page.screenshot({ path: resolve(ARTIFACTS, `open-${width}.png`), fullPage: true });
  }
});

test("hover and focus show a tooltip and highlight the table row; a row highlights its shape", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  const shape = page.locator('svg.spectrum .net-group[data-bssid="00:00:01:aa:bb:02"]');
  await shape.hover();
  const tip = page.locator('svg.spectrum[data-band="2.4"] .tip');
  await expect(tip).toHaveAttribute("visibility", "visible");
  await expect(tip).toContainText("Fjord-Lane");
  await expect(tip).toContainText("00:00:01:aa:bb:02");
  await expect(tip).toContainText("XEROX CORPORATION");
  await expect(tip).toContainText("Channel 6, 20 MHz");
  await expect(tip).toContainText("-55 dBm · 4 of 4 bars");
  await expect(page.locator('tr[data-bssid="00:00:01:aa:bb:02"]')).toHaveClass(/hl-row/);
  await page.mouse.move(0, 0);
  await expect(tip).toHaveAttribute("visibility", "hidden");

  await shape.focus();
  await expect(tip).toHaveAttribute("visibility", "visible");
  await shape.blur();

  await page.locator('tr[data-bssid="00:1b:c5:00:0a:0a"]').hover();
  await expect(page.locator('svg.spectrum .net-group[data-bssid="00:1b:c5:00:0a:0a"]')).toHaveClass(/hl/);
});

test("the band filter narrows the table and says so; the charts keep every network", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  await page.locator("#band-filter").selectOption("6");
  await expect(page.locator("table.networks tbody tr")).toHaveCount(2);
  await expect(page.locator("table.networks caption")).toHaveText("Networks (2 of 8)");
  await expect(page.locator("svg.spectrum")).toHaveCount(3);
  await page.locator("#band-filter").selectOption("all");
  await expect(page.locator("table.networks tbody tr")).toHaveCount(8);
});

test("the header, toolbar and footer are the compact pieces the brief names", async ({ page }) => {
  await loadPage(page);
  const logo = await page.locator(".site-header .brand-dark").evaluate((el) => el.getBoundingClientRect().height);
  expect(logo).toBeGreaterThanOrEqual(28);
  expect(logo).toBeLessThanOrEqual(32);
  await expect(page.locator(".privacy")).toHaveText("Read in your browser - not sent to Glimta");
  expect(await page.locator(".footer-logo").evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(20);
  expect(await page.locator(".glimta-bar-logo img").evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(24);
  await expect(page.locator(".glimta-bar")).toHaveText(/^Glimta scans your WiFi .* opens\.Get Glimta$/); // no label (D55)
  await expect(page.locator('[class*="sponsor"], [rel~="sponsored"]')).toHaveCount(0); // D69
  await expect(page.locator(".glimta-bar .glimta-bar-button")).toHaveText("Get Glimta");
  await expect(page.locator(".footer-meta a", { hasText: "Source" })).toHaveAttribute("href", "https://github.com/ardadonmezer/glimta-web"); // the public repository (D49)
  await openFixture(page, "v3-linux.json");
  const toolbar = page.locator(".toolbar");
  await expect(toolbar.getByLabel("Sort by")).toBeVisible();
  await expect(toolbar.getByRole("button", { name: "Save as PDF" })).toBeVisible();
  await expect(toolbar).toContainText("Headers and footers");
  await expect(page.locator(".site-header button, .site-header select")).toHaveCount(0);
});

test("every fact on the page comes from the file: an empty scan shows counts of zero and no strongest tile or Connected card", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-empty.json");
  await expect(page.locator(".tiles .tile")).toHaveCount(4);
  await expect(page.locator(".connected-card")).toHaveCount(0);
  await expect(page.locator(".tiles")).toContainText("Networks0");
  await expect(page.locator(".distributions")).toHaveCount(0);
  await expect(page.locator("svg.spectrum")).toHaveCount(0);
});

test("the printed footer date follows the file that is open", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  const rules = () => page.evaluate(() => Array.from(document.styleSheets).flatMap((s) => Array.from(s.cssRules).map((r) => r.cssText)).filter((t) => t.includes("@bottom-center")));
  const first = await rules();
  if (first.length) expect(first.join(" ")).toContain("2026-10-03");
  await page.getByRole("button", { name: "Open another file" }).click();
  await openFixture(page, "v3-android.json");
  await expect(page.locator(".details")).toContainText("android");
  const second = await rules();
  expect(second.length).toBeLessThanOrEqual(1);
  if (second.length) {
    expect(second.join(" ")).toContain("2026-10-02");
    expect(second.join(" ")).not.toContain("2026-10-03");
  }
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator(".print-footer")).toHaveText("Created with Glimta · Scan date 2026-10-02");
});
