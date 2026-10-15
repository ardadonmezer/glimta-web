import { expect, test } from "@playwright/test";
import { loadPage, openFixture } from "./helpers";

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
  await expect(page.locator(".problems li")).toHaveCount(6);
  await openFixture(page, "v3-not-available-conflict.json");
  await expect(page.locator(".problems li")).toHaveText(["networks[0].station_count is listed in not_available_fields but carries a value"]);
  await openFixture(page, "not-json.txt");
  await expect(page.getByRole("alert")).toContainText("not a JSON file");
  await openFixture(page, "not-an-object.json");
  await expect(page.getByRole("alert")).toContainText("one object");
  await openFixture(page, "no-schema-version.json");
  await expect(page.getByRole("alert")).toContainText("no schema_version");
});

test("an Android record shows not available, not applicable, viewer-looked-up vendors and a local address", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-android.json");
  const rows = page.locator("table.networks tbody tr");
  await expect(rows.filter({ hasText: "00:00:0c:11:22:01" })).toContainText("Cisco Systems, Inc *");
  await expect(rows.filter({ hasText: "06:00:0c:11:22:04" })).toContainText("not a vendor address");
  await expect(rows.filter({ hasText: "fc:ff:ff:00:00:05" }).locator("td").nth(2)).toHaveText("unknown");
  // A column no row can fill is left out and named in the notes (D19).
  await expect(page.locator("th.col-stations")).toHaveCount(0);
  await expect(page.locator("th.col-utilisation")).toHaveCount(0);
  await expect(page.locator(".details")).toContainText("not applicable");
  const notes = page.locator(".notes");
  await expect(notes).toContainText("Not present in this file: Stations, Util..");
  await expect(notes).toContainText("This platform cannot collect: last_seen_boottime_s, station_count, channel_utilisation.");
  await expect(notes).toContainText("Not applicable to this record: interface, mld_address, mlo_link_id.");
  await expect(notes).toContainText("looked up by this viewer");
});

test("unrecognised codes are shown as unknown source, never refused", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-unknown-codes.json");
  await expect(page.locator(".details")).toContainText("unknown platform (ios)");
  const row = page.locator("table.networks tbody tr").first();
  await expect(row.locator("td.col-band")).toHaveText("unknown source");
  await expect(row.locator("td.col-mfp")).toHaveText("unknown source");
  await expect(page.locator(".notes")).toContainText("source_platform=ios, band=60, channel_source=satellite, center_source=crystal-ball, generation_basis.ie=tea-leaves, generation_basis.ignored=moon-phase, vendor_basis=guess, mfp=maybe");
});

test("a minimal record says not recorded rather than inventing values", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "v3-minimal.json");
  // Only the columns some row can fill are shown; the second network's null SSID is "unknown", never a name.
  await expect(page.locator("table.networks th")).toHaveCount(3);
  await expect(page.locator("table.networks tbody tr").nth(1).locator("td.col-ssid")).toHaveText("unknown");
  await expect(page.locator(".notes")).toContainText("Not present in this file: Band, Ch., Width, Signal, Security, MFP, Wi-Fi, Stations, Util., Features.");
  await expect(page.locator(".notes")).toContainText("Never recorded in this file (field names):");
  // Two networks, no signal in either: the strongest is unknown, not a number.
  await expect(page.locator(".tiles")).toContainText("Strongest signalunknown");
});
