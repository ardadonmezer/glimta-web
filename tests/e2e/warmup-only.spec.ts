/** Networks seen only in warm-up scans (docs/DECISIONS.md, D86), and errors while drawing (D87). */
import { expect, test, type Page } from "@playwright/test";
import { fixturePath, loadPage, openBytes, openFixture, printedTexts, visibleText } from "./helpers";

type Raw = Record<string, unknown>;
const A = "00:00:01:00:00:01";
const B = "00:00:01:00:00:02";
const net = (bssid: string, ssid: string, signal: number | null, seen: number): Raw => ({ bssid, ssid, signal_dbm: signal, last_seen_boottime_s: seen, channel: 6, band: "2.4", freq_mhz: 2437, width_mhz: 20, center_freq_mhz: 2437 });
const scan = (i: number, networks: Raw[], extra: Raw = {}): Raw => ({ schema_version: 3, scanned_at: `2026-12-20T10:00:0${i}+00:00`, source_platform: "linux", networks, ...extra });
const snapshot = (scans: Raw[], warmup: number): Buffer =>
  Buffer.from(JSON.stringify({ kind: "snapshot", bundle_version: 1, meta: { site: { id: "s", name: "Harbour" }, started_at: "2026-12-20T10:00:00+00:00", ended_at: "2026-12-20T10:00:09+00:00", warmup_scans: warmup }, scans }));
const open = async (page: Page, file: Buffer): Promise<void> => {
  await loadPage(page);
  await openBytes(page, "snapshot.json", file, "application/json");
};

/** One value in a scan tells nothing by itself (D89): these scans say what their times are. */
const HEARD: Raw = { last_heard_basis: "heard" };
/** One network in every scan, one in the warm-up scan alone. */
const ONE = snapshot([scan(0, [net(A, "Stays", -50, 1), net(B, "Early", -70, 1)], HEARD), scan(5, [net(A, "Stays", -52, 6)], HEARD), scan(8, [net(A, "Stays", -54, 9)], HEARD)], 1);
/** Every network in a warm-up scan alone, with other scans that hold none. */
const ALL = snapshot([scan(0, [net(A, "First", -50, 1), net(B, "Early", -70, 1)]), scan(5, [])], 1);
/** Every scan is a warm-up scan. */
const ALL_WARM = snapshot([scan(0, [net(A, "First", -50, 1), net(B, "Early", null, 4)])], 3);

const why = (count: number): string => `${count} network(s) seen only in warm-up scans are not listed here: warm-up scans are not counted.`;

test("a network seen only in a warm-up scan: the whole overview, the network in the chart, counted nowhere (D86)", async ({ page }) => {
  await open(page, ONE);
  await expect(page.locator(".snapshot-details")).toContainText("Harbour");
  await expect(page.locator(".scan-list li")).toHaveCount(3);
  await expect(page.locator(".chart-count")).toHaveText("2 networks drawn · 2 scans counted");
  const early = page.locator(`svg.signal-chart .series[data-bssid="${B}"]`);
  await expect(early).toHaveAttribute("aria-label", `Early, ${B}, reported as fresh in 0 of 2 scans, seen, current signal could not be read`);
  await expect(early.locator("circle.point-warmup")).toHaveCount(1);
  await expect(early.locator("circle")).toHaveCount(1);
  await expect(page.locator("svg.signal-chart .net-label")).toHaveText(["Stays", "Early"]);
  await expect(page.locator("table.stats tbody tr")).toHaveCount(1);
  await expect(page.locator("table.stats tbody tr")).toContainText("reported as fresh in 2 of 2 scans");
  await expect(page.locator(".warmup-only")).toHaveText(why(1));
  await expect(page.locator(".notes")).toContainText("excluded from every count and statistic");
  await expect(page.locator(".error")).toHaveCount(0);
  await expect(page.locator("#status")).toHaveText("");
  await early.focus();
  await expect(page.locator("svg.signal-chart .tip")).toHaveAttribute("visibility", "visible");
  // The warm-up scan itself opens as before.
  await page.locator("button.scan-open").first().click();
  await expect(page.locator("table.networks tbody tr")).toHaveCount(2);
});

for (const [name, file, drawn] of [["in scans beside empty ones", ALL, "2 networks drawn · 1 scans counted"], ["in a file of warm-up scans alone", ALL_WARM, "2 networks drawn · 0 scans counted"]] as const)
  test(`every network seen only in warm-up scans, ${name}: the overview with a line instead of the table (D86)`, async ({ page }) => {
    await open(page, file);
    await expect(page.locator(".chart-count")).toHaveText(drawn);
    await expect(page.locator("svg.signal-chart .series")).toHaveCount(2);
    await expect(page.locator("#stats-heading")).toBeVisible();
    await expect(page.locator("table.stats")).toHaveCount(0);
    await expect(page.locator(".warmup-only")).toHaveText(why(2));
    await expect(page.locator(".notes")).toBeVisible();
    await expect(page.locator(".error")).toHaveCount(0);
  });

test("with delivery times it is listed in 0 of N scans (D63, D86)", async ({ page }) => {
  await open(page, snapshot([scan(0, [net(A, "Stays", -50, 1), net(B, "Early", -70, 1), net("00:00:01:00:00:03", "Third", -60, 1)]), scan(5, [net(A, "Stays", -52, 6), net("00:00:01:00:00:03", "Third", -61, 6)])], 1));
  await expect(page.locator(`svg.signal-chart .series[data-bssid="${B}"]`)).toHaveAttribute("aria-label", `Early, ${B}, listed in 0 of 1 scans, seen, current signal could not be read`);
  expect(await visibleText(page)).not.toMatch(/fresh|repeat/i);
});

for (const [name, file, count] of [["one network", ONE, 1], ["every network", ALL, 2], ["every scan", ALL_WARM, 2]] as const)
  for (const masked of [true, false])
    test(`the ${masked ? "masked" : "unmasked"} PDF of such a snapshot is whole: ${name} (D86)`, async ({ page, browserName }, testInfo) => {
      await open(page, file);
      for (const text of await printedTexts(page, browserName, testInfo.outputPath("report.pdf"), masked)) {
        const flat = text.replace(/\s+/g, " ");
        expect(flat).toContain("Signal over the scans");
        expect(flat).toContain(why(count));
        expect(flat).toContain("Snapshot notes");
        expect(flat).toContain("Scan report: Scan");
        expect(flat).toContain(masked ? "network_2" : "Early");
        if (masked) for (const secret of ["Early", "Stays", "First", "Harbour", B, A]) expect(flat).not.toContain(secret);
      }
      await expect(page.locator(".snapshot-details")).toBeVisible();
    });

test("the note on omitted labels promises the table only for networks that have a row (D86)", async ({ page }) => {
  const many = (n: number, from = 0): Raw[] => Array.from({ length: n }, (_, i) => net(`00:00:01:00:01:${(i + from).toString(16).padStart(2, "0")}`, `N${i + from}`, -60, 1));
  const notes = page.locator(".notes");
  await open(page, snapshot([scan(0, many(60)), scan(5, many(60))], 1));
  await expect(notes).toContainText("line label(s) left off the chart to avoid overlap; every network is in the table.");
  await open(page, snapshot([scan(0, many(60)), scan(5, many(1))], 1));
  await expect(notes).toContainText("line label(s) left off the chart to avoid overlap.");
  await expect(notes).not.toContainText("every network is in the table");
});

/** From now on no SVG group can be made: a stand-in for any error while drawing. */
const breakDrawing = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const real = Document.prototype.createElementNS;
    Document.prototype.createElementNS = function (this: Document, ns: string | null, name: string) {
      if (name === "g") throw new Error("stand-in");
      return real.call(this, ns, name);
    } as typeof real;
  });
async function saysSo(page: Page): Promise<void> {
  const box = page.getByRole("alert");
  await expect(box).toHaveText("Could not open the fileThe file was read, but this viewer could not draw it. The fault is in the viewer, not in your file.");
  await expect(box).toBeFocused();
  await expect(page.locator(".results")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Choose a file" })).toBeVisible();
}

const LATER: Array<[string, (page: Page) => Promise<unknown>]> = [
  ["another order", (page) => page.locator("#sort").selectOption("ssid")],
  ["another band", (page) => page.locator("#band-filter").selectOption("5")],
  ["another window width", (page) => page.setViewportSize({ width: 700, height: 800 })],
  ["the browser's own print command", (page) => page.evaluate(() => window.dispatchEvent(new Event("beforeprint")))],
];
test("an error while a file is first drawn ends in the error box, for a scan and a snapshot (D87)", async ({ page }) => {
  for (const file of ["v3-linux.json", "handoff/linux/contract-snapshot.json"]) {
    await loadPage(page);
    await breakDrawing(page);
    await openFixture(page, file);
    await saysSo(page);
    await expect(page.locator("#status")).toHaveText("");
  }
});
test("so does one around the results: the toolbar of an open file (D87)", async ({ page }) => {
  await loadPage(page);
  await page.evaluate(() => {
    const real = Document.prototype.createElement;
    Document.prototype.createElement = function (this: Document, name: string) {
      if (name === "select") throw new Error("stand-in");
      return real.call(this, name);
    } as typeof real;
  });
  await openFixture(page, "v3-linux.json");
  await saysSo(page);
});
for (const [name, act] of LATER)
  test(`an error while drawing for ${name} does too (D87)`, async ({ page }) => {
    await loadPage(page);
    await openFixture(page, "v3-linux.json");
    await expect(page.getByRole("table")).toBeVisible();
    await breakDrawing(page);
    await act(page);
    await saysSo(page);
  });
test("so does one while a scan of a snapshot is opened (D87)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "handoff/linux/contract-snapshot.json");
  await breakDrawing(page);
  await page.locator("button.scan-open").first().click();
  await saysSo(page);
});
test("Save as PDF opens no dialog for a report that could not be drawn, and the next file opens (D87)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-linux.json");
  await page.evaluate(() => {
    const w = window as unknown as { __prints: number; __real: typeof document.createElementNS };
    w.__prints = 0;
    w.__real = Document.prototype.createElementNS;
    window.print = () => void (w.__prints += 1);
  });
  await breakDrawing(page);
  await page.locator("#print").click();
  await saysSo(page);
  await page.evaluate(() => {
    Document.prototype.createElementNS = (window as unknown as { __real: typeof document.createElementNS }).__real;
  });
  expect(await page.evaluate(() => (window as unknown as { __prints: number }).__prints)).toBe(0);
  // The same file once more, through the button.
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose a file" }).click();
  await (await chooser).setFiles(fixturePath("v3-linux.json"));
  // Back on the screen form: names, not tokens.
  await expect(page.getByRole("table")).toContainText("Fjord-Lane");
  await page.locator("#print").click();
  expect(await page.evaluate(() => (window as unknown as { __prints: number }).__prints)).toBe(1);
});
