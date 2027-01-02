/**
 * A masked report says nothing about the names and addresses behind its tokens
 * (docs/DECISIONS.md, D78, D79): two files that differ in those alone give the
 * same report - text, attributes, colours, order and drawing.
 */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { sessionZip } from "../session-files";
import { fixturePath, loadPage, openBytes, poppler } from "./helpers";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Letters and digits in reverse: one to one, same length and kind, another alphabetical order. Written escapes stay. */
const turn = (text: string): string =>
  text.replace(/\\x[0-9a-f]{2}|[a-z0-9]/gi, (c) => {
    if (c.length > 1) return c;
    if (/\d/.test(c)) return String(9 - Number(c));
    const a = /[a-z]/.test(c) ? 97 : 65;
    return String.fromCharCode(a + 25 - (c.charCodeAt(0) - a));
  });
const turnHexDigits = (text: string): string => text.replace(/[0-9a-f]/gi, (d) => (15 - parseInt(d, 16)).toString(16));
/** Another address, with another vendor prefix; the two flag bits of the first octet keep their meaning. */
const turnAddress = (address: string): string => {
  const first = (parseInt(address.slice(0, 2), 16) ^ 0xfc).toString(16).padStart(2, "0");
  return first + turnHexDigits(address.slice(2));
};
/** The bytes of a name: letters and digits as in `turn`, any other byte as it is. */
const turnBytes = (hex: string): string => Buffer.from(Buffer.from(hex, "hex").map((b) => (b < 0x80 ? turn(String.fromCharCode(b)).charCodeAt(0) : b))).toString("hex");

/** The same file with every network name, BSSID, MLD address, card, site and area name replaced. */
function other(value: Json, key = "", parent = ""): Json {
  if (Array.isArray(value)) return value.map((v) => other(v, key, parent));
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, other(v, k, key)]));
  if (typeof value !== "string") return value;
  if (key === "bssid" || key === "mld_address") return turnAddress(value);
  if (key === "ssid" || key === "interface") return turn(value);
  if (key === "ssid_hex") return turnBytes(value);
  if (key === "source" && value.includes(":")) return value.replace(/:(.*)$/s, (_, rest: string) => `:${turn(rest)}`);
  if (key === "name" && (parent === "site" || parent === "area")) return turn(value);
  return value;
}

/** Bells on the same place, stems, ties in signal and channel, hidden and unnamed networks, names of bytes, a repeated name, a multi-link device. */
function crowded(shift = 0): Json {
  const net = (i: number, extra: { [key: string]: Json }): Json => ({ bssid: `${["00:00:01", "08:00:30", "02:00:01", "de:ad:be"][i % 4]}:0a:${(i * 37 % 256).toString(16).padStart(2, "0")}:${i.toString(16).padStart(2, "0")}`, ...extra });
  const bell = { channel: 42, band: "5", freq_mhz: 5210, width_mhz: 80, center_freq_mhz: 5210, center_source: "vht" };
  return {
    schema_version: 3,
    scanned_at: `2026-12-20T10:0${shift}:00+00:00`,
    source_platform: "linux",
    interface: "wlan7",
    source: "nl80211:wlan7",
    networks: [
      ...["Quay", "Alder", "Moss", "Birch", "Yarrow"].map((ssid, i) => net(i, { ssid, signal_dbm: -50, security: "WPA2", ...bell })),
      ...["Fern", "Zinnia", "Clover"].map((ssid, i) => net(i + 5, { ssid, signal_dbm: -61, channel: 6, band: "2.4", freq_mhz: 2437, width_mhz: 20, center_freq_mhz: 2437, center_source: "ht" })),
      ...["Reed", "Heath", "Reed"].map((ssid, i) => net(i + 8, { ssid, signal_dbm: -70 - shift, channel: 11, band: "2.4", freq_mhz: 2462, associated: i === 1 })),
      net(11, { ssid: null, hidden: true, signal_dbm: -61, channel: 6, band: "2.4", freq_mhz: 2437, width_mhz: 20, center_freq_mhz: 2437, center_source: "ht" }),
      net(12, { ssid: null, hidden: false, channel: 1, band: "2.4", freq_mhz: 2412 }),
      net(13, { ssid: null, ssid_hex: "48e46d", signal_dbm: -55, channel: 37, band: "6", freq_mhz: 6135, width_mhz: 160, center_freq_mhz: 6185, center_source: "he", mld_address: "02:00:01:0a:00:99", mlo_link_id: 1 }),
      net(14, { ssid: "Sedge", signal_dbm: -55, channel: 37, band: "6", freq_mhz: 6135, width_mhz: 160, center_freq_mhz: 6185, center_source: "he", mld_address: "de:ad:be:0a:00:98", mlo_link_id: 0 }),
    ],
  };
}
const snapshot = (scans: Json[]): Json => ({ kind: "snapshot", bundle_version: 1, source_platform: "linux", meta: { site: { id: "s", name: "Harbour" }, area: { id: "a", name: "Attic" }, started_at: "2026-12-20T10:00:00+00:00", ended_at: "2026-12-20T10:05:00+00:00", warmup_scans: 1 }, scans });
/** A session is a zip; its scans stand here, to be packed when the file is opened. */
const session = (turns: Json[]): Json => ({ session: turns });
/** Many networks with the same signal, so that who is in colour is a tie; one of the last is connected. */
const tied = (shift: number): Json => ({
  schema_version: 3,
  scanned_at: `2026-12-20T10:${String(shift * 5).padStart(2, "0")}:00+00:00`,
  source_platform: "linux",
  interface: "wlan7",
  networks: Array.from({ length: 14 }, (_, i) => ({ bssid: `00:00:01:0b:${(i * 91 % 256).toString(16).padStart(2, "0")}:${i.toString(16).padStart(2, "0")}`, ssid: `${["Willow", "Aspen", "Osier", "Broom"][i % 4]}-${(i * 5) % 14}`, signal_dbm: -60, band: "2.4", channel: 6, associated: i === 12 })),
});
const fixture = (name: string): Json => JSON.parse(readFileSync(fixturePath(name), "utf8")) as Json;

const DOCUMENTS: Array<[string, () => Json]> = [
  ["a crowded scan", () => crowded()],
  ["a crowded snapshot", () => snapshot([crowded(), crowded(1), crowded(2)])],
  ["v3-linux.json", () => fixture("v3-linux.json")],
  // Names that look like a masked package's own, in a file whose addresses do not bear the claim out (D93, D94).
  ["a snapshot that wrongly calls itself masked", () => JSON.parse(JSON.stringify({ ...(snapshot([crowded(), crowded(1)]) as { [key: string]: Json }), masked: true }).replaceAll('"Quay"', '"network_9"').replaceAll('"Moss"', '"network_2"').replace('"Attic"', '"area_7"')) as Json],
  ["a session of crowded scans", () => session([{ scan: crowded() }, { skip: "scan_failed", at: null }, { scan: crowded(5) }, { scan: crowded(9) }])],
  ["a session with ties among the strongest", () => session([{ scan: tied(0) }, { scan: tied(1) }, { unread: "unknown" }, { scan: tied(3) }])],
  ["contract-snapshot.json", () => fixture("handoff/linux/contract-snapshot.json")],
];

const open = async (page: Page, doc: Json, name: string): Promise<void> => {
  await loadPage(page);
  const turns = (doc as { session?: Parameters<typeof sessionZip>[0]["turns"] }).session;
  if (turns) await openBytes(page, name.replace(".json", ".zip"), sessionZip({ turns, startMs: Date.UTC(2026, 11, 20, 10) }));
  else await openBytes(page, name, Buffer.from(JSON.stringify(doc)), "application/json");
  await expect(page.locator(".results")).toBeVisible();
};

/** The print view for each table order: its whole markup, and the page footer's rule. */
async function reports(page: Page, masked: boolean): Promise<string[]> {
  await page.getByLabel("Mask names and addresses in the PDF").setChecked(masked);
  return page.evaluate(() => {
    const out: string[] = [];
    const sort = document.querySelector<HTMLSelectElement>("#sort")!;
    for (const option of [...sort.options].map((o) => o.value)) {
      sort.value = option;
      sort.dispatchEvent(new Event("change"));
      window.dispatchEvent(new Event("beforeprint"));
      const rules = [...document.styleSheets].flatMap((s) => [...s.cssRules]).filter((r) => r.cssText.startsWith("@page")).map((r) => r.cssText);
      // The scroll hint of the screen's table is set by an observer after the print view is built.
      const markup = document.querySelector(".results")!.outerHTML.replaceAll("table-wrap scrolls", "table-wrap");
      out.push([option, markup, document.querySelector(".print-footer")!.textContent, ...rules].join("\n"));
      window.dispatchEvent(new Event("afterprint"));
    }
    return out;
  });
}

for (const [name, make] of DOCUMENTS)
  test(`${name}: other names and addresses give the same masked report, in every table order (D78)`, async ({ page }) => {
    const first = make();
    const second = other(first);
    expect(JSON.stringify(other(second)), "the replacement is one to one").toBe(JSON.stringify(first));
    await open(page, first, "one.json");
    const a = await reports(page, true);
    const plain = await reports(page, false);
    await open(page, second, "another-name.json");
    const b = await reports(page, true);
    expect(a.length).toBe(4);
    for (const [i, report] of a.entries()) {
      expect(report).toContain("ap_1");
      expect(report).toContain("hsl(");
      expect(b[i]).toBe(report);
    }
    // The replacement does show where nothing is masked.
    expect(await reports(page, false)).not.toEqual(plain);
  });

for (const [name, doc] of [["scan", crowded()], ["snapshot", snapshot([crowded(), crowded(1), crowded(2)])], ["session", session([{ scan: crowded() }, { skip: "unknown", at: null }, { scan: crowded(5) }])]] as const)
  test(`the masked PDFs of the two files are the same, in text and on every page: a ${name} (D78)`, async ({ page, browserName }, testInfo) => {
    test.skip(browserName !== "chromium", "page.pdf is Chromium only; the print view above is checked on every engine");
    const pdf = async (file: Json, label: string, masked: boolean) => {
      await open(page, file, `${label}.json`);
      await page.getByLabel("Mask names and addresses in the PDF").setChecked(masked);
      await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
      await page.emulateMedia({ media: "print" });
      const path = testInfo.outputPath(`${label}.pdf`);
      await page.pdf({ path, format: "A4", printBackground: true, preferCSSPageSize: true });
      await page.emulateMedia({ media: "screen" });
      await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
      const text = poppler("pdftotext", ["-layout", path, "-"]);
      test.skip(text === undefined, "poppler-utils is not installed; the PDFs were not compared");
      const count = Number(/^Pages:\s+(\d+)$/m.exec(poppler("pdfinfo", [path])!)![1]);
      const pages: Buffer[] = [];
      for (let p = 1; p <= count; p++) {
        const out = testInfo.outputPath(`${label}-${p}`);
        poppler("pdftoppm", ["-r", "110", "-f", String(p), "-l", String(p), "-singlefile", "-png", path, out]);
        pages.push(readFileSync(`${out}.png`));
      }
      return { text: text!, pages };
    };
    const a = await pdf(doc, `${name}-one`, true);
    const b = await pdf(other(doc), `${name}-two`, true);
    expect(a.text).toContain("network_1");
    expect(b.text).toBe(a.text);
    expect(b.pages.length).toBe(a.pages.length);
    for (const [i, image] of a.pages.entries()) expect(b.pages[i]!.equals(image), `${name}, page ${i + 1}`).toBe(true);
    // Without masking the pages do differ.
    const plain = await pdf(doc, `${name}-plain`, false);
    expect(plain.text).toContain("Quay");
  });

test("a masked colour is the token's, an unmasked one the address's, on screen and in the PDF (D26, D78)", async ({ page }) => {
  await open(page, fixture("v3-linux.json"), "one.json");
  const dots = () => page.locator("table.networks tbody tr").evaluateAll((rows) => rows.map((r) => [(r as HTMLElement).dataset["bssid"], r.querySelector("svg [fill^=hsl], svg [stroke^=hsl]")?.outerHTML.match(/hsl\((\d+)/)?.[1]] as [string, string]));
  const hues = async (masked: boolean) => {
    await page.getByLabel("Mask names and addresses in the PDF").setChecked(masked);
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    const found = await dots();
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    return found;
  };
  const screen = await dots();
  expect(screen.length).toBeGreaterThan(3);
  expect(screen.every(([, hue]) => hue !== undefined)).toBe(true);
  expect(await hues(false)).toEqual(screen);
  const masked = await hues(true);
  expect(masked.map(([bssid]) => bssid).every((x) => /^ap_\d+$/.test(x))).toBe(true);
  expect(masked.map(([, hue]) => hue)).not.toEqual(screen.map(([, hue]) => hue));
});

test("text the viewer does not know is counted, not printed, in a masked report (D79)", async ({ page }) => {
  const words = ["Lantern", "Pebble", "Thistle", "Bramble", "Cobalt", "Velvet", "Marble", "Copper", "Walnut", "Saffron"];
  const [platform, topKey, listed, netKey, netListed, security, suite, origin, stamp, center] = words as [string, string, string, string, string, string, string, string, string, string];
  const scan: Json = {
    schema_version: 3,
    scanned_at: `2026-12-20T10:00:00+00:00 ${stamp}`,
    source_platform: platform,
    source: `${origin}:x`,
    [topKey]: 1,
    not_available_fields: [listed, "wps"],
    networks: [{ bssid: "00:00:01:00:00:01", ssid: "Quay", signal_dbm: -50, channel: 6, band: "2.4", freq_mhz: 2437, width_mhz: 20, center_freq_mhz: 2437, center_source: center, security, akm_suites: [suite], [netKey]: 1, not_applicable_fields: [netListed, "ft"] }],
  };
  const results = page.locator(".results");
  const everything = () => page.evaluate(() => document.documentElement.outerHTML + [...document.styleSheets].flatMap((s) => [...s.cssRules]).map((r) => r.cssText).join(""));
  const inSnapshot: Json = { ...(snapshot([scan, scan]) as { [key: string]: Json }), [`${topKey}2`]: 1, source_platform: platform };
  for (const [doc, isSnapshot] of [[scan, false], [inSnapshot, true]] as Array<[Json, boolean]>) {
    await open(page, doc, "one.json");
    if (isSnapshot) {
      await page.locator("button.scan-open").last().click();
      await page.getByRole("button", { name: "Back to the snapshot overview" }).click();
    }
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    const markup = await everything();
    for (const word of words) expect(markup, word).not.toContain(word);
    // Known names are given, the others counted: one in each list, five codes, two fields.
    await expect(results).toContainText("wps, 1 this viewer does not know");
    await expect(results).toContainText("ft, 1 this viewer does not know");
    await expect(results).toContainText('5 value(s) this viewer does not recognise are shown as "unknown".');
    await expect(results).toContainText("2 field(s) this viewer does not know were ignored.");
    if (isSnapshot) await expect(page.locator(".notes").first()).toContainText("1 field(s) this viewer does not know were ignored.");
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    // Unmasked, the same names are given.
    await page.getByLabel("Mask names and addresses in the PDF").uncheck();
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    for (const word of [topKey, listed, netKey, security]) expect(await everything(), word).toContain(word);
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  }
});

for (const [stamp, shown] of [
  ["2026-12-20T10:00:00+00:00", "2026-12-20T10:00:00+00:00"],
  ["2026-12-20T10:00:00.123456Z", "2026-12-20T10:00:00.123456Z"],
  ["2026-02-30T10:00:00Z", "unknown"],
  ["20 December, Quay", "unknown"],
] as const)
  test(`a masked report gives scanned_at "${stamp}" as ${shown}`, async ({ page }) => {
    await open(page, { schema_version: 3, scanned_at: stamp, source_platform: "linux", networks: [] }, "one.json");
    await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(page.locator(".details")).toContainText(shown);
    await expect(page.locator(".print-title-date")).toHaveText(`Scan date ${shown === "unknown" ? shown : shown.slice(0, 10)}`);
    if (shown === "unknown") expect(await page.locator("main").innerHTML()).not.toContain(stamp);
  });
