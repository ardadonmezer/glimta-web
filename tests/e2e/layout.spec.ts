/** The UI corrections (docs/DECISIONS.md, D54-D59). Every record built here is synthetic. */
import { expect, test, type Locator, type Page } from "@playwright/test";
import { loadPage, openBytes, openFixture } from "./helpers";

type Net = Record<string, unknown>;

/** A record of locally administered addresses; each network overrides the defaults. */
function record(networks: Net[]): Buffer {
  const base = { ssid: "Orchard", hidden: false, channel: 100, freq_mhz: 5500, center_freq_mhz: 5500, width_mhz: 20, signal_dbm: -60, encrypted: true };
  return Buffer.from(JSON.stringify({ schema_version: 3, scanned_at: "2026-11-21T09:30:12+00:00", source_platform: "linux", networks: networks.map((n, i) => ({ ...base, bssid: `02:00:00:5a:01:${String(i + 1).padStart(2, "0")}`, ...n })) }));
}
const N24 = { band: "2.4", channel: 6, freq_mhz: 2437, center_freq_mhz: 2437 };
const N5 = { band: "5" };
const N6 = { band: "6", channel: 33, freq_mhz: 6115, center_freq_mhz: 6115 };

async function openRecord(page: Page, networks: Net[]): Promise<void> {
  await loadPage(page);
  await openBytes(page, "layout.json", record(networks), "application/json");
  await expect(page.locator("#overview-heading")).toBeVisible();
}

const box = (l: Locator) => l.evaluate((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; });
/** Every box from one moment: a redraw between two measurements would leave a detached element, which measures 0. */
const boxes = (l: Locator) => l.evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; }));
const spreadOf = (values: number[]): number => Math.max(...values) - Math.min(...values);
const colour = (l: Locator) => l.evaluate((el) => getComputedStyle(el).color);

async function expectSameEdges(page: Page, reference: string, others: string): Promise<void> {
  const ref = await box(page.locator(reference).first());
  const list = await boxes(page.locator(others));
  expect(list.length).toBeGreaterThan(0);
  for (const b of list) {
    expect(Math.abs(b.left - ref.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.right - ref.right)).toBeLessThanOrEqual(1);
  }
}

for (const width of [390, 800, 1200, 1440, 1920]) {
  test(`at ${width} px the chart cards share the other cards' edges, the page never scrolls sideways (D54)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const noSideways = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await loadPage(page);
    await noSideways();
    const open = await box(page.locator(".open"));
    await openFixture(page, "v3-synthetic-showcase.json");
    await expect(page.locator("svg.spectrum")).toHaveCount(3);
    await expectSameEdges(page, ".details", ".chart-card, .table-card, .connected-card");
    const card = await box(page.locator(".details"));
    expect(Math.abs(open.width - card.width)).toBeLessThanOrEqual(1);
    expect(Math.abs((await box(page.locator(".legend"))).left - card.left)).toBeLessThanOrEqual(1);
    // The drawing fills its card: one unit per pixel, no scaling.
    for (const chart of await page.locator(".chart-box").all()) {
      const m = await chart.evaluate((el) => { const svg = el.querySelector("svg")!; return { room: el.clientWidth, drawn: svg.getBoundingClientRect().width, unit: Number(svg.getAttribute("viewBox")!.split(" ")[2]) }; });
      expect(Math.abs(m.room - m.drawn)).toBeLessThanOrEqual(1.5);
      expect(Math.abs(m.unit - m.drawn)).toBeLessThanOrEqual(0.5);
    }
    await noSideways();
    await page.goto("/?demo", { waitUntil: "networkidle" });
    await expect(page.locator("svg.signal-chart")).toBeVisible();
    await expectSameEdges(page, ".scans-card", ".chart-card, .table-card");
    expect(Math.abs((await box(page.locator(".legend"))).left - (await box(page.locator(".scans-card"))).left)).toBeLessThanOrEqual(1);
    await noSideways();
  });
}

test("the Glimta bar: no label, the logo first at the card's padding and centred, then the sentence, then the button (D55)", async ({ page }) => {
  await loadPage(page);
  const bar = page.locator(".glimta-bar");
  await expect(bar).not.toContainText(/from the makers/i);
  await expect(bar).toContainText("Glimta scans your WiFi on Linux, Windows and Android and writes the files this viewer opens.");
  const [b, logo, text, button] = [await box(bar), await box(bar.locator(".glimta-bar-logo img")), await box(bar.locator(".glimta-bar-text")), await box(bar.locator(".glimta-bar-button"))];
  const padding = await bar.evaluate((el) => parseFloat(getComputedStyle(el).paddingLeft) + 1);
  expect(Math.abs(logo.left - b.left - padding)).toBeLessThanOrEqual(1);
  expect(Math.abs((logo.top + logo.bottom) / 2 - (b.top + b.bottom) / 2)).toBeLessThanOrEqual(1);
  expect(text.left).toBeGreaterThan(logo.right);
  expect(button.left).toBeGreaterThanOrEqual(text.right);
  await expect(bar.locator(".glimta-bar-button")).toHaveAttribute("href", "https://glimta.app");
});

const CARDS = [
  ["This device", "A scan, snapshot or session saved on this computer or phone.", "Choose a file"],
  ["Dropbox", "A scan, snapshot or session you saved to your Dropbox.", "Open from Dropbox"],
  ["Google Drive", "A scan, snapshot or session you saved to your Google Drive.", "Open from Google Drive"],
  ["Demo", "A sample snapshot, no file needed.", "Try a demo"],
];

for (const [width, columns] of [[1440, 4], [1000, 4], [800, 2], [390, 1]] as const) {
  test(`the open screen at ${width} px: four equal cards, ${columns} in a row, buttons at the bottom (D56)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await loadPage(page);
    const cards = page.locator(".open .source");
    await expect(cards).toHaveCount(4);
    for (const [i, [title, text, button]] of CARDS.entries()) {
      await expect(cards.nth(i).locator("h2")).toHaveText(title!);
      await expect(cards.nth(i).locator("p.small")).toHaveText(text!);
      await expect(cards.nth(i).getByRole("button")).toHaveText(button!);
      await expect(cards.nth(i).locator("svg.icon")).toHaveCount(1);
    }
    await expect(page.locator(".open button.primary")).toHaveText(["Choose a file"]);
    const list = await boxes(cards);
    expect(spreadOf(list.map((b) => b.width))).toBeLessThanOrEqual(1);
    if (columns > 1) expect(spreadOf(list.map((b) => b.height))).toBeLessThanOrEqual(1);
    expect(new Set(list.map((b) => Math.round(b.left))).size).toBe(columns);
    const buttons = await boxes(cards.getByRole("button"));
    expect(spreadOf(buttons.map((b, i) => list[i]!.bottom - b.bottom))).toBeLessThanOrEqual(1);
  });
}

test("the open screen says the limit once and names no platform; the old texts are gone, the click-gating is on the Licenses page (D56)", async ({ page }) => {
  await loadPage(page);
  const open = page.locator(".open");
  await expect(open.locator(".drop-hint")).toHaveText("Drop a Glimta scan, snapshot or session here (.json or .zip, up to 25 MB), or choose:");
  await expect(open.locator(".cloud-note")).toHaveText("Dropbox and Google Drive open in their own window, where you sign in and pick a file.");
  for (const gone of [/Glimta for Android/, /loaded only when you click/, /Files up to/, /served by this site/]) await expect(open).not.toContainText(gone);
  expect((await open.innerText()).match(/25 MB/g)).toHaveLength(1);
  await page.goto("/licenses");
  await expect(page.locator("body")).toContainText("The Dropbox Chooser script is loaded from dropbox.com only when you click");
  await expect(page.locator("body")).toContainText("only when you click \"Open from Google Drive\"");
});

test("a status, an error and the second step stay inside their card, and the row stays equal (D56)", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.route("https://www.dropbox.com/**", (route) => route.abort());
  await page.route("https://apis.google.com/**", (route) => route.fulfill({ contentType: "text/javascript", body: "window.gapi = { load(n, o) { window.google = window.google || {}; window.google.picker = {}; o.callback(); } };" }));
  await page.route("https://accounts.google.com/**", (route) => route.fulfill({ contentType: "text/javascript", body: "window.google = window.google || {}; window.google.accounts = { oauth2: { initTokenClient(c) { return { requestAccessToken() { c.error_callback({ type: 'popup_failed_to_open' }); } }; } } };" }));
  await loadPage(page);
  const check = async (card: string, text: RegExp) => {
    await expect(page.locator(`[data-card="${card}"] #status`)).toHaveText(text);
    const list = await boxes(page.locator(".open .source"));
    expect(spreadOf(list.map((b) => b.height))).toBeLessThanOrEqual(1);
    expect(spreadOf(list.map((b) => b.top))).toBeLessThanOrEqual(1);
    expect(await page.locator(".open .source").evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1).length)).toBe(0);
  };
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await check("dropbox", /could not be loaded/);
  await page.getByRole("button", { name: "Open from Google Drive" }).click();
  await check("gdrive", /Google is ready/);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await check("gdrive", /was blocked/);
});

test("row 1: five equal centred tiles with their small lines; no security tile (D57)", async ({ page }) => {
  await openFixtureAt(page, 1440, "v3-synthetic-showcase.json");
  const tiles = page.locator(".tiles .tile");
  await expect(tiles).toHaveText(["Networks8in this scan", "2.4 GHz4networks", "5 GHz3networks", "6 GHz1network", "Strongest signal-52 dBmOrchard · 4 of 4 bars"]);
  const list = await boxes(tiles);
  for (const key of ["width", "height", "top"] as const) expect(spreadOf(list.map((b) => b[key]))).toBeLessThanOrEqual(1);
  expect(await tiles.first().evaluate((el) => getComputedStyle(el).textAlign)).toBe("center");
  await expect(page.locator(".overview")).not.toContainText("Security of your network");

  // The app redraws the results when their width changes: wait for that, not for a fixed time.
  const before = await tiles.first().elementHandle();
  await page.setViewportSize({ width: 390, height: 900 });
  await page.waitForFunction((el) => !el!.isConnected, before);
  await expect(tiles).toHaveCount(5);
  const phone = await boxes(tiles);
  expect(Math.abs(phone[0]!.top - phone[1]!.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(phone[2]!.top - phone[3]!.top)).toBeLessThanOrEqual(1);
  expect(Math.abs(phone[4]!.width - (phone[1]!.right - phone[0]!.left))).toBeLessThanOrEqual(1);
  const parts = await boxes(page.locator(".conn-part"));
  expect(spreadOf(parts.map((b) => b.left))).toBeLessThanOrEqual(1);
});

async function openFixtureAt(page: Page, width: number, name: string): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await loadPage(page);
  await openFixture(page, name);
  await expect(page.locator("#overview-heading")).toBeVisible();
}

test("Connected card: two links, consistent (D57)", async ({ page }) => {
  await openRecord(page, [
    { ...N5, security: "WPA2/WPA3", mfp: "capable", associated: true, signal_dbm: -87 },
    { ...N24, security: "WPA2/WPA3", mfp: "capable", associated: true, signal_dbm: -70 },
  ]);
  const card = page.locator(".connected-card");
  await expect(card.locator(".conn-part")).toHaveText(["Connected (2 links)Orchard", "5 GHz · channel 100-87 dBm", "2.4 GHz · channel 6-70 dBm", "Security · same on all 2 BSSWPA2/WPA3MFP capable"]);
  // Side by side, filling the card.
  const [c, parts] = [await box(card), await boxes(card.locator(".conn-part"))];
  expect(spreadOf(parts.map((b) => b.top))).toBeLessThanOrEqual(1);
  expect(parts[0]!.left - c.left).toBeLessThanOrEqual(2);
  expect(c.right - parts.at(-1)!.right).toBeLessThanOrEqual(2);
});

test("Connected card: one link and one BSS says no 'same on all'; unread values keep the shared words (D57)", async ({ page }) => {
  await openRecord(page, [{ ...N5, security: "WPA3", mfp: "required", associated: true }]);
  await expect(page.locator(".conn-part")).toHaveText(["ConnectedOrchard", "5 GHz · channel 100-60 dBm", "SecurityWPA3MFP required"]);
  await openRecord(page, [
    { ...N5, security: null, mfp: null, associated: true, signal_dbm: null },
    { ...N24, security: null, mfp: null },
  ]);
  // The second BSS has no `associated` key: contract 3.2 (D64).
  await expect(page.locator(".conn-part")).toHaveText(["ConnectedOrchardOther links may not be recorded.", "5 GHz · channel 100unread", "Securityencrypted, type unknownMFP unread"]);
});

test("Connected card: inconsistent security names what differs in words, in the warning colour (D57)", async ({ page }) => {
  await openRecord(page, [
    { ...N5, security: "WPA2/WPA3", mfp: "capable", associated: true },
    { ...N5, security: "WPA2/WPA3", mfp: "capable" },
    { ...N24, security: "WPA2", mfp: "none" },
  ]);
  const security = page.locator(".conn-security");
  await expect(security).toHaveText("SecurityWPA2/WPA32.4 GHz differs: WPA2MFP capable on 5 GHz; none on 2.4 GHz");
  const warn = await security.locator(".warn-text").evaluate((el) => getComputedStyle(el).color);
  expect(warn).toBe("rgb(215, 166, 90)");
  expect(await colour(security.locator(".conn-mfp"))).not.toBe(warn);

  // The connected BSS is itself the differing one, and only one of the two 5 GHz BSSes differs.
  await openRecord(page, [
    { ...N5, security: "WPA2/WPA3", mfp: "capable", associated: true },
    { ...N5, security: "WPA2", mfp: "capable" },
    { ...N24, security: "WPA2", mfp: "capable" },
  ]);
  await expect(security).toHaveText("SecurityWPA2/WPA35 GHz (1 of 2 BSS) differs: WPA2/WPA3 · common label: WPA2MFP capable");
});

test("Connected card: a WPA3 difference on 6 GHz is expected, with no warning colour, whichever band is connected (D57)", async ({ page }) => {
  const nets = (six: boolean): Net[] => [
    { ...N24, security: "WPA2/WPA3", mfp: "capable" },
    { ...N5, security: "WPA2/WPA3", mfp: "capable", associated: !six },
    { ...N6, security: "WPA3", mfp: "required", associated: six },
  ];
  const mfp = "MFP capable on 2.4 GHz, 5 GHz; required on 6 GHz";
  await openRecord(page, nets(false));
  await expect(page.locator(".conn-security")).toHaveText(`SecurityWPA2/WPA36 GHz differs: WPA3 · expected on 6 GHz${mfp}`);
  await expect(page.locator(".connected-card .warn-text")).toHaveCount(0);
  await openRecord(page, nets(true));
  await expect(page.locator(".conn-security")).toHaveText(`SecurityWPA3other bands: WPA2/WPA3 · expected on 6 GHz${mfp}`);
  await expect(page.locator(".connected-card .warn-text")).toHaveCount(0);
});

test("a hidden connected network keeps the card without security; no connection, no card (D57)", async ({ page }) => {
  await openRecord(page, [{ ...N5, ssid: null, hidden: true, security: "WPA2", mfp: "none", associated: true }]);
  await expect(page.locator(".conn-part")).toHaveText(["Connectedhidden", "5 GHz · channel 100-60 dBm"]);
  await openRecord(page, [{ ...N5, security: "WPA2" }]);
  await expect(page.locator(".connected-card")).toHaveCount(0);
  await expect(page.locator(".tiles .tile")).toHaveCount(5);
});

test("the masked report covers the name in the Connected card (D57)", async ({ page }) => {
  await openRecord(page, [{ ...N5, security: "WPA2", associated: true }]);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".conn-name")).toHaveText("network_1");
  await expect(page.locator(".results")).not.toContainText("Orchard");
  expect(await page.locator(".connected-card").evaluate((el) => getComputedStyle(el).breakInside)).toBe("avoid");
  // The page margins follow the colour scheme: light, or a PDF with backgrounds gets dark margins.
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("light");
});

test("the snapshot summary uses the same centred tiles and keeps every fact (D58)", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?demo", { waitUntil: "networkidle" });
  const tiles = page.locator(".snapshot-details .tile");
  await expect(tiles.locator(".tile-label")).toHaveText(["File", "Site", "Area", "Started", "Ended", "Duration", "Scans", "Warm-up scans", "Platform"]);
  for (const t of await tiles.all()) expect(await t.evaluate((el) => getComputedStyle(el).textAlign)).toBe("center");
});

/** All fourteen columns with their widest ordinary values. */
const WIDE: Net[] = [
  { ...N5, ssid: "A-Thirty-Two-Character-Name-0001", signal_dbm: -100, security: "WPA/WPA2-Enterprise", mfp: "required", generation: 7, width_mhz: 160, station_count: 123, channel_utilisation: 255, wps: true, rm_neighbor_report: true, bss_transition: true, ft: true, mld_address: "02:00:00:6b:00:01", mlo_link_id: 1, vendor: "Synthetic Networking Corporation International Limited", vendor_basis: "inferred-from-bssid", associated: true },
  { ...N24, ssid: "Lantern Guest", security: null, mfp: "no_rsn", generation: 4, station_count: null, channel_utilisation: null, wps: false, vendor: null },
  { ...N6, security: "WPA/WPA2/WPA3", mfp: "capable", generation: null, width_mhz: null, wps: false, mld_address: "02:00:00:6b:00:01" },
];

for (const width of [1200, 1440, 1920]) {
  test(`at ${width} px every column of the networks table fits its card (D59)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const fits = async (what: string, columns?: number) => {
      const wrap = page.locator(".table-card .table-wrap");
      await expect(wrap).toBeVisible();
      if (columns) await expect(page.locator("table.networks th")).toHaveCount(columns);
      const m = await wrap.evaluate((el) => ({ over: el.scrollWidth - el.clientWidth, table: el.querySelector("table")!.getBoundingClientRect().right, card: el.closest(".card")!.getBoundingClientRect().right }));
      expect(m.over, what).toBeLessThanOrEqual(0);
      expect(m.table, what).toBeLessThanOrEqual(m.card);
      const cells = await page.locator("table.networks td, table.networks th").evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent));
      expect(cells, what).toEqual([]);
      const lines = await page.locator("table.networks td.col-bssid").evaluateAll((els) => els.map((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getClientRects().length; }));
      expect(new Set(lines), what).toEqual(new Set([1]));
      const sizes = await page.locator("table.networks td").evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(0.82 * 14 - 0.01);
    };
    await openRecord(page, WIDE);
    await fits("all fourteen columns", 14);
    for (const name of ["v3-linux.json", "v3-android.json", "v3-synthetic-showcase.json"]) {
      await openFixture(page, name);
      await expect(page.locator(".details")).toContainText(name);
      await fits(name);
    }
  });
}

test("the vendor marks sit under the vendor name (D59)", async ({ page }) => {
  await openFixtureAt(page, 1440, "v3-android.json");
  const cell = page.locator('tr[data-bssid="06:00:0c:11:22:04"] td.col-vendor');
  expect((await box(cell.locator(".vendor-marks"))).top).toBeGreaterThanOrEqual((await box(cell.locator(".ellipsis"))).bottom - 1);
});
