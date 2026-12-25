import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { rev16Fixtures } from "../../scripts/make-rev16-fixtures.mjs";
import { buildZip, bundleEntries } from "../../scripts/make-zip-fixtures.mjs";
import { ARTIFACTS, loadPage, openBytes, openFixture, poppler } from "./helpers";

/** Contract rev 16 on the page and in the PDF (docs/DECISIONS.md, D62-D68). */

const beforePrint = (page: Page): Promise<unknown> => page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
const afterPrint = (page: Page): Promise<unknown> => page.evaluate(() => window.dispatchEvent(new Event("afterprint")));

/** The PDF's text; undefined where it cannot be made (not Chromium, or no poppler). */
async function pdfText(page: Page, browserName: string, path: string): Promise<string | undefined> {
  if (browserName !== "chromium") return undefined;
  await page.emulateMedia({ media: "print" });
  await page.pdf({ path, format: "A4", printBackground: true, preferCSSPageSize: true });
  await page.emulateMedia({ media: "screen" });
  return poppler("pdftotext", ["-layout", path, "-"]);
}

/** Every text node and attribute of the page, the SVG titles, classes and accessible names included. */
const everything = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const out: string[] = [document.title];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n instanceof Element) out.push(...[...n.attributes].map((a) => a.value));
      else out.push(n.textContent ?? "");
    }
    return out.join("\n");
  });

const delivery = "rev16/android-delivery-snapshot.json";
for (const kind of ["json", "zip"] as const)
  test(`delivery times (${kind}): listed in N of M, and no word of fresh or repeat on the page, in the markup or in the PDF (6)`, async ({ page, browserName }, testInfo) => {
    await loadPage(page);
    if (kind === "json") await openFixture(page, delivery);
    else await openBytes(page, "snapshot.zip", buildZip(bundleEntries(rev16Fixtures()["android-delivery-snapshot.json"], { descriptor: true, utf8: true })));
    const row = (last: string) => page.locator(`table.stats tr[data-bssid="02:00:00:16:00:${last}"]`);
    await expect(row("01").locator(".col-presence")).toHaveText("listed in 4 of 4 scans");
    await expect(row("05").locator(".col-presence")).toHaveText("listed in 3 of 4 scans");
    await expect(row("01").locator("td.num.mono")).toHaveText(["-54 dBm", "-52.5 dBm", "-51 dBm"]);
    await expect(page.locator(".notes")).toContainText("This file records when the scan list was delivered, not when each network was heard.");
    await expect(page.locator(".signal-chart .point").first()).toBeAttached();
    await expect(page.locator(".swatch-ring")).toHaveCount(0);
    const word = /fresh|repeat/i;
    expect(await everything(page)).not.toMatch(word);
    await page.locator(".signal-chart .net-group").first().focus();
    expect(await everything(page)).not.toMatch(word);
    await page.locator('button.scan-open[data-scan="1"]').click();
    await expect(page.locator("#scan-heading")).toBeVisible();
    expect(await everything(page)).not.toMatch(word);
    await page.getByRole("button", { name: "Back to the snapshot overview" }).click();
    for (const masked of [true, false]) {
      await page.getByLabel("Mask names and addresses in the PDF").setChecked(masked);
      await beforePrint(page);
      expect(await everything(page)).not.toMatch(word);
      const text = await pdfText(page, browserName, testInfo.outputPath(`delivery-${masked}.pdf`));
      if (text !== undefined) {
        expect(text).toContain("listed in 4 of 4");
        expect(text).not.toMatch(word);
      }
      await afterPrint(page);
    }
  });

test("values that differ inside a scan: reported as fresh, with the ring for a repeat (6)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "rev16/android-heard-snapshot.json");
  await expect(page.locator("table.stats tbody .col-presence").first()).toHaveText("reported as fresh in 4 of 4 scans");
  await expect(page.locator(".swatch-ring")).toHaveCount(1);
  await openFixture(page, "rev16/windows-snapshot.json");
  await expect(page.locator('table.stats tr[data-bssid="02:00:00:16:00:14"] .col-presence')).toHaveText("reported as fresh in 2 of 3 scans");
  await expect(page.locator(".signal-chart .point-repeat")).toHaveCount(1);
});

test("the built-in demo keeps real hearing times: reported as fresh", async ({ page }) => {
  await page.goto("/?demo", { waitUntil: "networkidle" });
  await expect(page.locator("table.stats tbody .col-presence").first()).toContainText("reported as fresh in");
});

test("a Windows scan: two links, the source as written; an incomplete list is not recorded, never No (3.1, 3.2, 4.4)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "rev16/windows-scan.json");
  await expect(page.locator(".connected-card")).toContainText("Connected (2 links)");
  await expect(page.locator(".conn-link")).toHaveCount(2);
  await expect(page.locator(".details")).toContainText("wlanapi:Upstairs desk adapter");
  await openFixture(page, delivery);
  await page.locator('button.scan-open[data-scan="0"]').click();
  await expect(page.locator(".conn-link")).toHaveCount(2);
  await expect(page.locator(".connected-card")).not.toContainText("may not be recorded");
  const row = page.locator('table.networks tr[data-bssid="02:00:00:16:00:04"]');
  await expect(row).toContainText("not recorded: ");
  await expect(row).not.toContainText(/\bno\b|\bnone\b/i);
});

test("a missing associated key: the known links, no total, one line; with no true at all, not a word (3.2)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "rev16/associated-missing.json");
  await expect(page.locator(".conn-link")).toHaveCount(2);
  await expect(page.locator(".conn-network")).toHaveText("ConnectedOrchardOther links may not be recorded.");
  await openFixture(page, "rev16/unknown-origin.json");
  await expect(page.locator("table.networks tbody tr")).toHaveCount(1);
  const silent = async (): Promise<void> => {
    await expect(page.locator(".connected-card")).toHaveCount(0);
    expect(await page.locator("main").innerText()).not.toMatch(/connect|links/i);
  };
  await silent();
  await beforePrint(page);
  await silent();
});

test("the interface name is a card token in the masked PDF, in the interface and in the source (3.1)", async ({ page, browserName }, testInfo) => {
  await loadPage(page);
  for (const [file, label, origin] of [
    ["windows-snapshot.json", "Upstairs desk adapter", "wlanapi"],
    ["windows-scan.json", "Upstairs desk adapter", "wlanapi"],
    ["linux-card-snapshot.json", "card 1", "nl80211"],
  ] as const) {
    await openFixture(page, `rev16/${file}`);
    await expect(page.locator(file.includes("snapshot") ? ".snapshot-details" : ".details").first()).toBeVisible();
    if (file.includes("snapshot")) {
      await page.locator('button.scan-open[data-scan="1"]').click();
      await expect(page.locator(".details").first()).toContainText(`${origin}:${label}`);
      await page.getByRole("button", { name: "Back to the snapshot overview" }).click();
    }
    await beforePrint(page);
    const markup = await everything(page);
    expect(markup, file).not.toContain(label);
    expect(markup, file).toContain("card_1");
    const text = await pdfText(page, browserName, testInfo.outputPath(`${file}.pdf`));
    if (text !== undefined) {
      expect(text, file).not.toContain(label);
      expect(text, file).toContain("card_1");
      expect(text, file).toContain(origin);
    }
    await afterPrint(page);
  }
});

test("an unknown origin is shown as unknown with its detail; the masked report repeats neither (3.1)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "rev16/unknown-origin.json");
  await expect(page.locator(".details")).toContainText("unknown:loft 3");
  await beforePrint(page);
  expect(await everything(page)).not.toMatch(/loft|pigeon/);
  await expect(page.locator(".details")).toContainText("unknown");
});

test("numbers out of range are unknown in the table and on no chart; the file opens (3.6)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "rev16/numbers-out-of-range.json");
  await expect(page.locator("table.networks tbody tr")).toHaveCount(5);
  await expect(page.locator('tr[data-bssid="02:00:00:16:00:07"] td.col-channel')).toContainText("unknown");
  await expect(page.locator('tr[data-bssid="02:00:00:16:00:06"] td.col-signal')).toContainText("unknown");
  await expect(page.locator("svg.spectrum .net-group")).toHaveCount(1);
  await expect(page.locator(".notes")).toContainText("signal_dbm");
});

test("the five invisible characters are nowhere raw: page, title, tooltips, error text, PDF (3.3)", async ({ page, browserName }, testInfo) => {
  const raw = /[\u061c\u200e\u200f\u2028\u2029]/;
  await loadPage(page);
  // data-bssid is an address, never a name; everything else is searched.
  await openFixture(page, "rev16/names-invisible.json");
  await expect(page.locator(".snapshot-details")).toContainText("U+061C");
  expect(await everything(page)).not.toMatch(raw);
  await page.getByLabel("Mask names and addresses in the PDF").uncheck();
  await beforePrint(page);
  expect(await everything(page)).not.toMatch(raw);
  const text = await pdfText(page, browserName, testInfo.outputPath("names.pdf"));
  if (text !== undefined) {
    expect(text).toContain("U+200F");
    expect(text).not.toMatch(raw);
  }
  await afterPrint(page);
  await page.locator('button.scan-open[data-scan="0"]').click();
  await expect(page.locator(".details").first()).toContainText("U+2028");
  expect(await everything(page)).not.toMatch(raw);
  await openBytes(page, "bad\u200f\u2028.json", Buffer.from('{"schema_version":3,"scanned_at":"x","source_platform":"linux","networks":[{"bssid":"a\u200e\u2029","bad\u200e":1}],"x\u061c":1}'), "application/json");
  await expect(page.getByRole("alert")).toContainText("a<U+200E><U+2029>");
  expect(await everything(page)).not.toMatch(raw);
});

test("observation fields leave no trace on the page (3.7)", async ({ page }) => {
  await loadPage(page);
  await openFixture(page, "rev16/observation-fields.json");
  await expect(page.locator("table.networks tbody tr")).toHaveCount(2);
  expect(await everything(page)).not.toMatch(/element_ids|elements_source|beacon_interval|capability|country|221\.00|4401/);
});

test("the rev 16 views are captured for review", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "one engine's pictures are enough");
  await loadPage(page);
  for (const name of ["android-delivery", "windows"]) {
    await openFixture(page, `rev16/${name}-snapshot.json`);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.locator("table.stats")).toBeVisible();
      await page.waitForTimeout(300);
      await page.screenshot({ path: resolve(ARTIFACTS, `rev16-${name}-snapshot-${width}.png`), fullPage: true });
      await page.locator('button.scan-open[data-scan="1"]').click();
      await page.waitForTimeout(300);
      await page.screenshot({ path: resolve(ARTIFACTS, `rev16-${name}-scan-${width}.png`), fullPage: true });
      await page.getByRole("button", { name: "Back to the snapshot overview" }).click();
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await beforePrint(page);
    const path = resolve(ARTIFACTS, `rev16-${name}-masked.pdf`);
    await pdfText(page, browserName, path);
    poppler("pdftoppm", ["-r", "80", "-png", path, resolve(ARTIFACTS, `rev16-${name}-page`)]);
    await afterPrint(page);
  }
});
