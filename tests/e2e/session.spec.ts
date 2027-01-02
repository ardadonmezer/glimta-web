/** The session page (contract rev 17, 7b; docs/DECISIONS.md, D97-D100). Files are made from the contract's text. */
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { buildZip } from "../../scripts/make-zip-fixtures.mjs";
import { START, longest, mac, manyNetworks, scanOf, sessionZip, stamp, type Raw, type SessionSpec } from "../session-files";
import { ARTIFACTS, NOTHING_STORED, loadPage, openBytes, openFixture, poppler, printedTexts, storage, visibleText } from "./helpers";

const EXAMPLE = "handoff/linux/rev17/1-session.zip";
const open = async (page: Page, spec: SessionSpec, change?: (m: Raw) => void): Promise<void> => {
  await openBytes(page, "glimta-session.zip", sessionZip(spec, change));
  await expect(page.locator(".session-details, .error")).toBeVisible();
};
const axe = async (page: Page) => (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations;
const tile = (page: Page, label: string) => page.locator(".session-tiles .tile", { has: page.locator(".tile-label", { hasText: new RegExp(`^${label}$`) }) });
const net = (signal: number | null, i = 1, extra: Raw = {}): Raw => ({ bssid: mac(i), ssid: `Sample-${i}`, signal_dbm: signal, band: "5", channel: 36, ...extra });
const gaps = (i: number) => (i === 7 || i === 8 ? { skip: "scan_in_progress" } : i === 19 ? { unread: "record_invalid" } : undefined);
const MANY: SessionSpec = { turns: manyNetworks(36, 40, { connected: 25, gaps }), intervalS: 900 };
/** The x positions of a group's lines, one list per line. */
const runs = (page: Page, i: number) => page.locator(`.net-group[data-bssid="${mac(i)}"] polyline`).evaluateAll((els) => els.map((el) => el.getAttribute("points")!.split(" ").length));

test("the example: four boxes, the chart with its gap, the table, the turns, and nothing of a place or a warm-up", async ({ page, browserName }) => {
  await loadPage(page);
  await openFixture(page, EXAMPLE);
  await expect(page.locator(".session-tiles .tile")).toHaveCount(4);
  await expect(tile(page, "Time")).toContainText("10:00:00 – 10:30:00");
  await expect(tile(page, "Time")).toContainText("30 min · 2026-01-10 · GMT+1");
  await expect(tile(page, "Interval")).toContainText("every 5 min");
  await expect(tile(page, "Interval")).toContainText("7 turns planned");
  await expect(tile(page, "Scans")).toContainText("6 opened");
  await expect(tile(page, "Scans")).toContainText("1 skipped · 0 unreadable");
  await expect(tile(page, "End")).toContainText("Completed");
  await expect(page.locator(".session-file")).toHaveText("1-session.zip · Platform: linux");
  expect(await visibleText(page)).not.toMatch(/warm-?up|\bsite\b|\barea\b|snapshot/i);
  await expect(page.locator(".gap-line")).toHaveCount(1);
  await expect(page.locator(".gap-label")).toHaveText("skipped");
  await expect(page.locator(".tick-ch").first()).toHaveText("10:00");
  await expect(page.locator("svg.session-chart")).toContainText("Time (GMT+1)");
  expect(await page.locator(".net-group").first().locator("polyline").count()).toBe(2);
  await expect(page.locator(".chart-note")).toHaveCount(0);
  const turns = page.locator(".scan-list > li");
  await expect(turns).toHaveCount(7);
  await expect(turns.nth(3)).toContainText("Turn 4");
  await expect(turns.nth(3)).toContainText("Another scan was running.");
  await expect(turns.nth(4)).toContainText("scan 4");
  expect(await axe(page)).toEqual([]);
  if (browserName === "chromium") await page.screenshot({ path: resolve(ARTIFACTS, "session-1440.png"), fullPage: true });
});

test("a scan opens with previous, next and back, under the record's numbers", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, EXAMPLE);
  await page.locator('button.scan-open[data-scan="2"]').click();
  await expect(page.locator("#scan-heading")).toHaveText("Turn 3, scan 3 of 6");
  await expect(page.locator("#scan-heading")).toBeFocused();
  await expect(page.getByRole("navigation", { name: "Session navigation" })).toBeVisible();
  await page.getByRole("button", { name: "Next scan" }).click();
  await expect(page.locator("#scan-heading")).toHaveText("Turn 5, scan 4 of 6");
  await page.getByRole("button", { name: "Previous scan" }).click();
  await expect(page.locator("#scan-heading")).toHaveText("Turn 3, scan 3 of 6");
  expect(await axe(page)).toEqual([]);
  await page.getByRole("button", { name: "Back to the session overview" }).click();
  await expect(page.locator("#session-heading")).toBeFocused();
  await expect(page.locator('button.scan-open[data-scan="2"]')).toContainText("in the PDF");
});

test("how a session ended, in plain words; an unknown word is said to be unknown and not shown", async ({ page }) => {
  const turns: SessionSpec["turns"] = [[net(-50)], [net(-51)]];
  const cases: Array<[Raw, string, string]> = [
    [{ state: "stopped" }, "Stopped by the user", ""],
    [{ state: "aborted", end_code: "disk_full" }, "Stopped by an error", "the disk was full"],
    [{ state: "aborted", end_code: "gremlins" }, "Stopped by an error", "the reason is not known"],
    [{ state: "interrupted", ended_at: null }, "Interrupted", "the program ended during the session"],
    [{ state: "gremlins" }, "Unknown", ""],
    [{ state: "gremlins", end_code: "write_denied" }, "Unknown", "no permission to write the scan"],
  ];
  for (const [meta, value, detail] of cases) {
    await loadPage(page);
    await open(page, { turns, meta });
    await expect(tile(page, "End").locator(".tile-value")).toHaveText(value);
    if (detail) await expect(tile(page, "End").locator(".tile-detail")).toHaveText(detail);
    else await expect(tile(page, "End").locator(".tile-detail")).toHaveCount(0);
    await expect(tile(page, "Time")).toContainText(meta["ended_at"] === null ? "10:00:00 – end not known" : "10:00:00 – 10:05:00");
    expect(await visibleText(page)).not.toContain("gremlins");
  }
});

test("many networks: eight in colour and the connected one, the rest grey behind; lines stop at gaps and absences", async ({ page, browserName }) => {
  await loadPage(page);
  await open(page, MANY);
  await expect(page.locator(".chart-note")).toHaveText("In colour: the 8 networks with the strongest mean signal, and the connected network. In grey: the other 31.");
  await expect(page.locator(".net-group:not(.muted)")).toHaveCount(9);
  await expect(page.locator(".net-group.muted")).toHaveCount(31);
  await expect(page.locator(`.net-group[data-bssid="${mac(25)}"]`)).not.toHaveClass(/muted/);
  expect(await page.locator(".net-group").evaluateAll((els) => els.findIndex((e) => !e.classList.contains("muted")))).toBe(31);
  // The eight of the chart are the first eight of the table.
  const top = await page.locator("table.stats tbody tr").evaluateAll((rows) => rows.slice(0, 8).map((r) => r.getAttribute("data-bssid")));
  for (const bssid of top) await expect(page.locator(`.net-group[data-bssid="${bssid}"]`)).not.toHaveClass(/muted/);
  await expect(page.locator(".gap-line")).toHaveCount(3);
  await expect(page.locator(".gap-label")).toHaveText(["skipped", "unreadable"]);
  // No line goes over a dotted one.
  const crossed = await page.locator("svg.session-chart").evaluate((svg) => {
    const at = [...svg.querySelectorAll(".gap-line")].map((l) => Number(l.getAttribute("x1")));
    return [...svg.querySelectorAll("polyline")].filter((p) => {
      const xs = p.getAttribute("points")!.split(" ").map((q) => Number(q.split(",")[0]));
      return at.some((g) => xs[0]! < g && g < xs[xs.length - 1]!);
    }).length;
  });
  expect(crossed).toBe(0);
  expect(await axe(page)).toEqual([]);
  if (browserName === "chromium") await page.screenshot({ path: resolve(ARTIFACTS, "session-many-1440.png"), fullPage: true });
});

test("a network absent from a scan leaves a gap, and a single sample between two gaps stays visible", async ({ page }) => {
  await loadPage(page);
  // Turn by turn: there, there, absent, there, without a signal, there, there.
  await open(page, { turns: [[net(-50)], [net(-50)], [], [net(-50)], [net(null)], [net(-50)], [net(-50)]] });
  expect(await runs(page, 1)).toEqual([2, 2]);
  await expect(page.locator(`.net-group[data-bssid="${mac(1)}"] circle`)).toHaveCount(5);
  // With no room for dots the lone sample alone keeps one, in colour and in grey.
  await loadPage(page);
  await open(page, { turns: Array.from({ length: 300 }, (_, i) => (i === 149 || i === 151 ? [] : Array.from({ length: 10 }, (_, n) => net(-40 - n, n)))), intervalS: 60 });
  await expect(page.locator(".net-group.muted")).toHaveCount(2);
  for (const i of [0, 9]) {
    expect(await runs(page, i)).toEqual([149, 148]);
    await expect(page.locator(`.net-group[data-bssid="${mac(i)}"] circle`)).toHaveCount(1);
  }
  await expect(page.locator(".legend").first()).toContainText("single dot: a scan with no neighbour to join");
});

test("a row picks its network out on the chart until it is chosen again: mouse, keyboard, grey ones too", async ({ page }) => {
  await loadPage(page);
  await open(page, MANY);
  const row = (i: number) => page.locator(`table.stats tr[data-bssid="${mac(i)}"]`);
  const group = (i: number) => page.locator(`.net-group[data-bssid="${mac(i)}"]`);
  await row(38).locator(".col-presence").click();
  await expect(group(38)).toHaveClass(/picked/);
  await expect(row(38).getByRole("button")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".chart-picked")).toHaveText(`Picked out on the chart: Sample-39 (${mac(38)})`);
  await page.mouse.move(0, 0);
  await expect(group(38)).toHaveClass(/picked/);
  expect(await page.locator(".net-group").evaluateAll((els) => els.findIndex((e) => e.classList.contains("picked")))).toBe(39);
  expect(await axe(page)).toEqual([]);
  // The keyboard: the button in the row, with Enter and with Space.
  await row(3).getByRole("button").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".net-group.picked")).toHaveCount(1);
  await expect(group(3)).toHaveClass(/picked/);
  // It outlives a new layout and a visit to a scan.
  await page.setViewportSize({ width: 1000, height: 800 });
  await expect(group(3)).toHaveClass(/picked/);
  await page.locator("button.scan-open").first().click();
  await page.getByRole("button", { name: "Back to the session overview" }).click();
  await expect(group(3)).toHaveClass(/picked/);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator(".picked, .picked-row, .pick")).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await row(3).getByRole("button").focus();
  await page.keyboard.press("Space");
  await expect(page.locator(".net-group.picked")).toHaveCount(0);
  await expect(page.locator(".chart-picked")).toBeEmpty();
  expect(await page.locator(".net-group").evaluateAll((els) => els.findIndex((e) => !e.classList.contains("muted")))).toBe(31);
});

test("the list starts with 12 turns; the button shows all of them and they stay", async ({ page }) => {
  await loadPage(page);
  await open(page, MANY);
  const turns = page.locator(".scan-list > li");
  await expect(turns).toHaveCount(12);
  await page.getByRole("button", { name: "Show all 36 turns" }).click();
  await expect(turns).toHaveCount(36);
  await expect(page.locator("#scans-heading")).toBeFocused();
  await expect(page.locator("#show-all-turns")).toHaveCount(0);
  await expect(turns.nth(19)).toContainText("The scan was not valid when this file was written.");
  await page.locator("button.scan-open").last().click();
  await page.getByRole("button", { name: "Back to the session overview" }).click();
  await expect(turns).toHaveCount(36);
});

test("times that run backwards: the chart goes by scan number and says so", async ({ page, browserName }, info) => {
  await loadPage(page);
  const scan = (minute: number) => ({ scan: scanOf(START + minute * 60_000, [net(-50)]) });
  await open(page, { turns: [scan(0), { skip: "scan_failed" }, scan(20), scan(5)] });
  const said = "The times of the scans run backwards or cannot be used, so the chart goes by scan number.";
  await expect(page.locator(".chart-fallback")).toHaveText(said);
  await expect(page.locator(".tick-ch")).toHaveText(["1", "2", "3"]);
  await expect(page.locator(".gap-line")).toHaveCount(1);
  for (const text of await printedTexts(page, browserName, info.outputPath("back.pdf"), true)) expect(text.replace(/\s+/g, " ")).toContain(said);
});

test("a session over more than one day shows the dates, on the axis, in the box and in the list", async ({ page }) => {
  await loadPage(page);
  await open(page, { turns: manyNetworks(30, 2), intervalS: 3600 });
  await expect(tile(page, "Time")).toContainText("2027-01-02 – 2027-01-03");
  await expect(page.locator(".tick-date")).toHaveText(["2027-01-02", "2027-01-03"]);
  await expect(page.locator(".scan-list > li").first()).toContainText("2027-01-02 10:00:00");
});

test("the PDFs: overview, then the chosen scan; masked times as written, no name, address or file name", async ({ page, browserName }, info) => {
  await loadPage(page);
  // Opened by a viewer in Berlin: a masked report keeps the file's +00:00.
  await open(page, MANY);
  await page.locator('button.scan-open[data-scan="3"]').click();
  for (const text of await printedTexts(page, browserName, info.outputPath("masked.pdf"), true)) {
    const flat = text.replace(/\s+/g, " ");
    for (const word of ["Glimta session report", "every 15 min", "Time (+00:00)", "Scan report: Turn 4, scan 4 of 34", "network_1"]) expect(flat).toContain(word);
    expect(flat).toMatch(/09:00:00 – 17:45:00/);
    expect(flat).not.toMatch(/Sample-|02:00:00:7b|glimta-session\.zip|GMT\+1|18:45/);
  }
  for (const text of await printedTexts(page, browserName, info.outputPath("plain.pdf"), false)) {
    const flat = text.replace(/\s+/g, " ");
    for (const word of ["Sample-1", "glimta-session.zip", "Time (GMT+1)"]) expect(flat).toContain(word);
    expect(flat).toMatch(/10:00:00 – 18:45:00/);
  }
  if (browserName === "chromium") poppler("pdftoppm", ["-r", "80", "-png", info.outputPath("masked.pdf"), resolve(ARTIFACTS, "session-masked-page")]);
});

test("a masked session says so and its report keeps its names", async ({ page }) => {
  const made = (n: number) => ({ bssid: `02:4d:4b:00:00:0${n}`, ssid: `network_${n + 2}`, signal_dbm: -50 - n });
  await loadPage(page);
  await open(page, { turns: [[made(1), made(2)], [made(1), made(2)]], top: { masked: true } });
  await expect(page.locator(".masked-file")).toHaveText("Names and addresses in this file were replaced before it was saved.");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(page.locator("table.stats .col-network").nth(1)).toContainText("network_3");
  await expect(page.locator("table.stats .col-network").nth(2)).toContainText("network_4");
});

test("the longest session a writer makes: readable at both widths, and nothing wider than the page", async ({ page, browserName }) => {
  const file = sessionZip(longest());
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await loadPage(page);
    const start = Date.now();
    await openBytes(page, "longest.zip", file);
    // The time is measured and printed; the bound here only has to hold on a busy machine too.
    await expect(page.locator("svg.session-chart")).toBeVisible({ timeout: 20_000 });
    console.log(`longest session, ${browserName}, ${width} px: ${Date.now() - start} ms`);
    await expect(tile(page, "Scans")).toContainText("399 opened");
    // Lines alone: no dot where every sample has a neighbour.
    await expect(page.locator("svg.session-chart circle")).toHaveCount(0);
    await expect(page.locator(".net-group:not(.muted)")).toHaveCount(9);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if (width === 390) await expect(page.locator(".chart-names li")).toHaveCount(9);
    if (browserName === "chromium") await page.screenshot({ path: resolve(ARTIFACTS, `session-longest-${width}.png`) });
  }
});

test("on a phone: two boxes a row, the names under the chart, a tap picks a network", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loadPage(page);
  await open(page, MANY);
  const tops = await page.locator(".session-tiles .tile").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect([tops[0] === tops[1], tops[2] === tops[3], tops[1]! < tops[2]!]).toEqual([true, true, true]);
  await expect(page.locator("svg.session-chart .net-label")).toHaveCount(0);
  await page.locator(`tr[data-bssid="${mac(30)}"] button`).click();
  await expect(page.locator(".net-group.picked")).toHaveCount(1);
  expect(await axe(page)).toEqual([]);
  if (browserName === "chromium") await page.screenshot({ path: resolve(ARTIFACTS, "session-many-390.png"), fullPage: true });
});

test("outside words in a session are text and run nothing, and nothing is stored", async ({ page }) => {
  const evil = '<img src=x onerror="window.__pwned=1">';
  await loadPage(page);
  await open(page, { turns: [[net(-50, 1, { ssid: evil })], { skip: evil, at: evil }, { unread: evil }, [net(-50, 1, { ssid: evil })]], meta: { state: evil, end_code: evil, started_at: evil, ended_at: evil }, top: { producer: evil, [evil]: 1, source_platform: evil } });
  await expect(tile(page, "Time")).toContainText("start not known – end not known");
  await expect(page.locator("table.stats")).toContainText(evil);
  await expect(page.locator(".session-details")).not.toContainText("onerror");
  expect(await page.locator('main img[src="x"], main script, [onerror]').count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as { __pwned?: unknown }).__pwned)).toBeUndefined();
  expect(await storage(page)).toEqual(NOTHING_STORED);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  expect(await visibleText(page)).not.toContain("onerror");
});

test("refusals: a walk test and a collection by name, a session as JSON, a session that does not add up", async ({ page }) => {
  const alert = page.getByRole("alert");
  await loadPage(page);
  await openFixture(page, "handoff/linux/rev17/4-walktest.zip");
  await expect(alert).toContainText("This file holds a walk test. This viewer cannot open walk tests yet; it opens single scans, snapshots and sessions.");
  await openBytes(page, "c.zip", buildZip([{ name: "manifest.json", data: JSON.stringify({ kind: "collection", bundle_version: 1, items: [] }) }]));
  await expect(alert).toContainText("This file holds a collection: several records in one file.");
  await openBytes(page, "s.json", Buffer.from(JSON.stringify({ kind: "session", bundle_version: 1, scans: [] })));
  await expect(alert).toContainText("a session exists only as a .zip");
  await openBytes(page, "s.zip", sessionZip({ turns: [[net(-50)]], meta: { recorded_scans: 2 } }));
  await expect(alert).toContainText("meta.recorded_scans is 2, but there are 1 scan_files and 0 unread_scans");
  expect(await axe(page)).toEqual([]);
});

test("a session from Dropbox opens, and the cards and the box name sessions", async ({ page }) => {
  await page.route("https://www.dropbox.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/javascript", body: `window.Dropbox = { choose(o) { o.success([{ name: "session.zip", bytes: 7000, link: "https://uc1234.dl.dropboxusercontent.com/cd/0/get/s.zip" }]); } };` }),
  );
  await page.route("https://*.dropboxusercontent.com/**", (route) => route.fulfill({ status: 200, contentType: "application/octet-stream", body: sessionZip({ turns: [[net(-50)], [net(-51)]] }) }));
  await loadPage(page);
  await expect(page.locator(".drop-hint")).toContainText("Drop a Glimta scan, snapshot or session here");
  for (const card of ["local", "dropbox", "gdrive"]) await expect(page.locator(`[data-card="${card}"]`)).toContainText("scan, snapshot or session");
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect(page.locator("#session-heading")).toBeVisible();
  await expect(page.locator(".session-file")).toContainText("session.zip");
});

test("a start that the file writes with another offset is shown in the viewer's zone", async ({ page }) => {
  await loadPage(page);
  await open(page, { turns: [[net(-50)], [net(-51)]], meta: { started_at: stamp(START).replace("09:00:00+00:00", "14:30:00+05:30") } });
  await expect(tile(page, "Time")).toContainText("10:00:00 – 10:05:00");
});
