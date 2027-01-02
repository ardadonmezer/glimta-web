/** Contract rev 17 on the page and in the PDF: single scans and snapshots (docs/DECISIONS.md, D88-D95). */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { ARTIFACTS, fixturePath, loadPage, openBytes, openFixture, poppler, printedTexts } from "./helpers";

const MASKED = "handoff/linux/rev17/5-snapshot-masked.zip";
const SURE = "Names and addresses in this file were replaced before it was saved.";
const DOUBT = "This file says that its names and addresses were replaced, but it holds an address of another kind. Its names and addresses may be real.";
type Raw = Record<string, unknown>;
const single = (): Raw & { scans: Array<{ networks: Raw[] }> } => JSON.parse(readFileSync(fixturePath("handoff/linux/rev17/3-snapshot-single.json"), "utf8"));
const openJson = async (page: Page, data: unknown): Promise<void> => {
  await openBytes(page, "file.json", Buffer.from(JSON.stringify(data)), "application/json");
  await expect(page.locator(".results, .error")).toBeVisible();
};

test("a masked package says so first on every view and in both PDFs, and promises nothing more (D93)", async ({ page, browserName }, info) => {
  await loadPage(page);
  await openFixture(page, MASKED);
  const banner = page.locator(".results > :not(.print-only)").first();
  await expect(banner).toHaveText(SURE);
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
  if (browserName === "chromium") await page.screenshot({ path: resolve(ARTIFACTS, "rev17-masked-1440.png"), fullPage: true });
  await page.locator("button.scan-open").nth(2).click();
  await expect(page.locator("#scan-heading")).toBeVisible();
  await expect(banner).toHaveText(SURE);
  for (const masked of [true, false]) for (const text of await printedTexts(page, browserName, info.outputPath(`${masked}.pdf`), masked)) expect(text.replace(/\s+/g, " ")).toContain(SURE);
});

test("the masked PDF of a masked package shows the numbers the page shows (D94)", async ({ page, browserName }) => {
  await loadPage(page);
  await openFixture(page, MASKED);
  const names = () => page.locator("table.stats tbody tr").evaluateAll((rows) => rows.map((r) => /(network_\d+)/.exec(r.querySelector(".col-network")?.textContent ?? "")?.[1]));
  const shown = await names();
  expect(shown.filter(Boolean).length).toBeGreaterThan(1);
  await expect(page.locator(".snapshot-details")).toContainText("site_1");
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  const printed = await names();
  // A network without a name has none on the page; in the report it gets a number no name uses.
  const own = new Set(shown.filter(Boolean));
  shown.forEach((name, i) => (name ? expect(printed[i]).toBe(name) : expect(own.has(printed[i])).toBe(false)));
  await expect(page.locator(".snapshot-details")).toContainText("site_1");
  await expect(page.locator(".snapshot-details")).toContainText("area_1");
  if (browserName === "chromium") {
    await page.emulateMedia({ media: "print" });
    const path = resolve(ARTIFACTS, "rev17-masked.pdf");
    await page.pdf({ path, format: "A4", printBackground: true, preferCSSPageSize: true });
    poppler("pdftoppm", ["-r", "80", "-png", path, resolve(ARTIFACTS, "rev17-masked-page")]);
  }
});

test("a file that says masked but holds another address is not called masked (D93)", async ({ page, browserName }, info) => {
  await loadPage(page);
  await openJson(page, { ...single(), masked: true });
  await expect(page.locator(".masked-file")).toHaveText(DOUBT);
  await expect(page.locator(".results")).not.toContainText(SURE);
  for (const text of await printedTexts(page, browserName, info.outputPath("doubt.pdf"), true)) expect(text.replace(/\s+/g, " ")).toContain(DOUBT);
});

test("without the claim nothing is said, whatever masked holds", async ({ page }) => {
  await loadPage(page);
  for (const extra of [{}, { masked: false }, { masked: "true" }]) {
    await openJson(page, { ...single(), ...extra });
    await expect(page.locator("#stats-heading")).toBeVisible();
    await expect(page.locator(".masked-file")).toHaveCount(0);
    await expect(page.locator(".notes")).not.toContainText("does not know");
    await page.getByRole("button", { name: "Open another file" }).click();
  }
});

test("a changed file in a package: the page says which one differs (D92)", async ({ page }) => {
  await loadPage(page);
  // One digit of the first digest in the manifest, which this zip holds deflated: rebuilt here with the other files as they are.
  const { buildZip } = await import("../../scripts/make-zip-fixtures.mjs");
  const data = JSON.stringify({ schema_version: 3, scanned_at: "2027-01-02T10:00:00+00:00", source_platform: "linux", networks: [] });
  const { scans: _scans, ...rest } = single();
  const manifest = JSON.stringify({ ...rest, scan_files: ["a.json"], files: [{ name: "a.json", size: data.length, sha256: "0".repeat(64) }] });
  await openBytes(page, "changed.zip", buildZip([{ name: "manifest.json", data: manifest }, { name: "a.json", data }]));
  await expect(page.getByRole("alert")).toContainText("a.json differs from what the file says about it (its size or its checksum). The file is damaged or was changed, and is not opened.");
});

test("times that cannot be judged: listed in N of M, and the page never says fresh (D89)", async ({ page }) => {
  await loadPage(page);
  const file = single();
  for (const scan of file.scans as Array<Raw & { networks: Raw[] }>) {
    delete scan["last_heard_basis"];
    scan["source"] = "wifimanager:api36";
    scan.networks = scan.networks.slice(0, 1);
  }
  delete (file["meta"] as Raw)["last_heard_basis"];
  await openJson(page, file);
  await expect(page.locator("table.stats .col-presence").last()).toHaveText(/^listed in \d+ of 10 scans$/);
  await expect(page.locator(".notes")).toContainText("This file does not tell whether its times say when each network was heard");
  await expect(page.locator(".results")).not.toContainText(/fresh/i);
  // 5.3c: nothing to compare is said (D95).
  const scan = file.scans[1]!;
  Object.assign(scan.networks[0]!, { ssid: "Orchard", hidden: false, associated: true });
  delete scan.networks[0]!["security"];
  await page.getByRole("button", { name: "Open another file" }).click();
  await openJson(page, scan);
  await expect(page.locator(".conn-security")).toContainText("could not be compared");
  await expect(page.locator(".conn-security")).toContainText("1 of 1 BSS not recorded");
});
