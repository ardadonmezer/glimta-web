import { expect, test } from "@playwright/test";
import { loadPage, openBytes, openFixture } from "./helpers";

test("an oversized file is refused with a message before it is parsed", async ({ page }) => {
  await loadPage(page);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose a file" }).click();
  await (await chooser).setFiles({ name: "huge.json", mimeType: "application/json", buffer: Buffer.alloc(25 * 1024 * 1024 + 1, 0x20) });
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("larger than 25 MB");
  await expect(alert).toBeFocused();
});

test("schema versions the viewer does not know give clear messages", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v2-unsupported.json");
  await expect(page.getByRole("alert")).toContainText("schema version 2");
  await expect(page.getByRole("alert")).toContainText("below 3");
  await openFixture(page, "v4-newer.json");
  await expect(page.getByRole("alert")).toContainText("schema version 4");
  await expect(page.getByRole("alert")).toContainText("newer Glimta");
});

test("a malformed file lists what is wrong; a not_available conflict is invalid", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "invalid-shape.json");
  await expect(page.getByRole("alert")).toContainText("does not match");
  // A string in signal_dbm (3.6, D65) and a number in akm_suites (D70, rule 1) are unknown, not among the reasons.
  await expect(page.locator(".problems li")).toHaveCount(4);
  await openFixture(page, "v3-not-available-conflict.json");
  await expect(page.locator(".problems li")).toHaveText(["networks[0].station_count is listed in the record's not_available_fields but carries a value"]);
  await openFixture(page, "not-json.txt");
  await expect(page.getByRole("alert")).toContainText("not a JSON file, and not a zip either");
  await openFixture(page, "not-an-object.json");
  await expect(page.getByRole("alert")).toContainText("one object");
  await openFixture(page, "no-schema-version.json");
  await expect(page.getByRole("alert")).toContainText("no schema_version");
});

test("an Android record shows not collected, not applicable and vendors derived by rule 5.5", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-android.json");
  const rows = page.locator("table.networks tbody tr");
  await expect(rows.filter({ hasText: "00:00:0c:11:22:01" }).locator("td.col-vendor")).toContainText("Cisco Systems, Inc");
  await expect(rows.filter({ hasText: "00:00:0c:11:22:01" }).locator(".chip-qualifier")).toHaveText("from address");
  // Locally administered: borrows the one name of the global sibling with the same (o4, o5, o6 & 0xF0).
  await expect(rows.filter({ hasText: "06:00:0c:11:22:04" }).locator(".chip-qualifier")).toHaveText(["from address", "inferred"]);
  // No registry entry: the dash of "not recorded", the reason in the tooltip.
  const none = rows.filter({ hasText: "fc:ff:ff:00:00:05" }).locator("td.col-vendor");
  await expect(none).toHaveText("\u2014");
  await expect(none).toHaveAttribute("title", /no registry entry/);
  await expect(page.locator("th.col-stations")).toHaveCount(0);
  await expect(page.locator(".details")).toContainText("not applicable");
  const notes = page.locator(".notes");
  await expect(notes).toContainText("Not present in this file: Stations, Util..");
  await expect(notes).toContainText("Not collected on this platform for this scan (field names): last_seen_boottime_s, station_count, channel_utilisation.");
  await expect(notes).toContainText("rule 5.5");
});

test("unrecognised values are shown as unknown, never refused", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-unknown-codes.json");
  await expect(page.locator(".details")).toContainText("Platformunknown");
  const row = page.locator("table.networks tbody tr").first();
  await expect(row.locator("td.col-band")).toHaveText("unknown");
  await expect(row.locator("td.col-mfp")).toHaveText("unknown");
  await expect(page.locator(".notes")).toContainText("shown as \"unknown\": source_platform=ios, source=future, band=60");
});

test("a minimal record says not recorded and unread rather than inventing values", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-minimal.json");
  await expect(page.locator("table.networks th")).toHaveCount(3);
  // ssid: null, not hidden, no ssid_hex: "name not received" (3.3); an absent ssid is the dash.
  await expect(page.locator("table.networks tbody tr").nth(1).locator("td.col-ssid")).toHaveText("name not received");
  await expect(page.locator("table.networks tbody tr").nth(0).locator("td.col-ssid")).toHaveText("\u2014");
  await expect(page.locator(".table-legend")).toHaveText("\u2014 not recorded: the file makes no claim about this value.");
  await expect(page.locator(".notes")).toContainText("Not recorded in this file (field names):");
  await expect(page.locator(".tiles")).toContainText("Strongest signalno signal read");
});

test("the Android edge file: unknown values, absent keys, a hex name, unknown keys (03-edge)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "handoff/android/03-edge-single-scan.json");
  const rows = page.locator("table.networks tbody tr");
  await expect(rows.filter({ hasText: "02:00:00:00:00:01" }).locator("td.col-security")).toHaveText("unknown");
  await expect(rows.filter({ hasText: "02:00:00:00:00:03" }).locator("td.col-ssid")).toContainText("48e46d");
  await expect(rows.filter({ hasText: "02:00:00:00:00:02" }).locator("td.col-channel")).toHaveText("\u2014");
  await expect(page.locator(".notes")).toContainText("future_record_key, future_key");
});

test("control characters in a name are boxed codes, never raw (tokens ssid_display)", async ({ page }) => {
  await loadPage(page);
  await page.locator("#file-input").setInputFiles({
    name: "ctl.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ schema_version: 3, scanned_at: "2026-10-06T00:00:00+00:00", source_platform: "android", networks: [{ bssid: "02:00:00:00:00:01", ssid: " Caf\u202ee\u0007", hidden: false, signal_dbm: -50, freq_mhz: 2412, band: "2.4", width_mhz: 20, center_freq_mhz: 2412 }] })),
  });
  const cell = page.locator("td.col-ssid .net-name");
  await expect(cell.locator(".ctl-code")).toHaveText(["U+202E", "U+0007"]);
  await expect(cell.locator(".edge-space")).toHaveCount(1);
  expect(await cell.textContent()).not.toMatch(/[\u202e\u0007]/);
  await expect(page.locator("svg.spectrum .net-label")).toHaveText("\u2420Caf<U+202E>e<U+0007>");
  await expect(page.locator(".notes")).toContainText("control characters");
});

const manyErrors = (count: number): Buffer => Buffer.from(JSON.stringify({ schema_version: 3, scanned_at: "2026-12-20T10:00:00+00:00", source_platform: "linux", networks: Array.from({ length: count }, () => ({})) }));

for (const [count, shown, last] of [
  [50, 50, "networks[49] missing bssid"],
  [51, 51, "1 more problem(s) not shown."],
  [5000, 51, "4950 more problem(s) not shown."],
] as const)
  test(`a scan with ${count} problems: at most 50 are listed, then how many more (D81)`, async ({ page }) => {
    await loadPage(page);
    await openBytes(page, "broken.json", manyErrors(count), "application/json");
    const items = page.locator(".error .problems li");
    await expect(items).toHaveCount(shown);
    await expect(items.last()).toHaveText(last);
  });

test("a file far over the limits is refused with one plain sentence (D80)", async ({ page }) => {
  await loadPage(page);
  await openBytes(page, "broken.json", manyErrors(300_000), "application/json");
  await expect(page.locator(".error")).toContainText("This scan lists 300000 networks. This viewer opens scans with up to 5000.");
});

test("the skipped scans of a snapshot share the 50 lines (D81)", async ({ page }) => {
  await loadPage(page);
  const broken = JSON.parse(manyErrors(30).toString()) as unknown;
  const good = { schema_version: 3, scanned_at: "2026-12-20T10:00:00+00:00", source_platform: "linux", networks: [] };
  const meta = { site: { id: "s", name: "S" }, started_at: "2026-12-20T10:00:00+00:00", ended_at: "2026-12-20T10:05:00+00:00", warmup_scans: 0 };
  await openBytes(page, "snapshot.json", Buffer.from(JSON.stringify({ kind: "snapshot", bundle_version: 1, meta, scans: [broken, broken, broken, good] })), "application/json");
  await expect(page.locator(".scan-invalid")).toHaveCount(3);
  await expect(page.locator(".scan-invalid .problems li", { hasText: "missing bssid" })).toHaveCount(50);
  await expect(page.locator(".scan-invalid").nth(1).locator(".problems li").last()).toHaveText("10 more problem(s) not shown.");
  await expect(page.locator(".scan-invalid").nth(2).locator(".problems li")).toHaveText(["30 more problem(s) not shown."]);
});

for (const [rows, boxed] of [[1000, true], [1001, false]] as const)
  test(`a table of ${rows} networks: control characters ${boxed ? "in boxes" : "as text, and a name of more than 32 characters cut there, the whole in its tooltip"} (D80)`, async ({ page }) => {
    const long = `${"a".repeat(31)}\u0001tail`;
    const networks = Array.from({ length: rows }, (_, i) => ({ bssid: `00:00:01:00:${(i >> 8).toString(16).padStart(2, "0")}:${(i & 255).toString(16).padStart(2, "0")}`, ssid: i === 0 ? long : i === 1 ? "b".repeat(32) : i === 2 ? "c".repeat(33) : `n${i}`, signal_dbm: i < 3 ? -30 - i : -80 }));
    await loadPage(page);
    await openBytes(page, "long.json", Buffer.from(JSON.stringify({ schema_version: 3, scanned_at: "2026-12-20T10:00:00+00:00", source_platform: "linux", networks })), "application/json");
    const rowsShown = page.locator("table.networks tbody tr");
    await expect(rowsShown).toHaveCount(rows);
    const name = rowsShown.first().locator(".net-name");
    await expect(name).toHaveText(boxed ? `${"a".repeat(31)}U+0001tail` : `${"a".repeat(31)}<U+0001>…`);
    await expect(name.locator(".ctl-code")).toHaveCount(boxed ? 1 : 0);
    if (!boxed) await expect(name).toHaveAttribute("title", `${"a".repeat(31)}<U+0001>tail`);
    await expect(rowsShown.nth(1).locator(".net-name")).toHaveText("b".repeat(32));
    await expect(rowsShown.nth(2).locator(".net-name")).toHaveText(boxed ? "c".repeat(33) : `${"c".repeat(32)}…`);
  });
