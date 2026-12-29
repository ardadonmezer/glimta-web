/**
 * A file of the visitor's own device is read only while the page holds nothing
 * but this site's code (docs/DECISIONS.md, D2, D83): no read of any kind while a
 * Dropbox or Google script is in the page, and never a file lost in silence.
 */
import { expect, test, type Page } from "@playwright/test";
import { NOTHING_STORED, fixturePath, loadPage, noteWrites, openFixture, storage } from "./helpers";

const DROPINS = "https://www.dropbox.com/static/api/2/dropins.js";
const REOPEN = "The page was refreshed to keep your file private; please open it again.";
const status = (page: Page) => page.locator("#status");
const cloudScripts = (page: Page) => page.locator("script#dropboxjs, script#gapi, script#gis");

interface Read {
  name: string;
  cloud: boolean;
}

/** Every way to read a file, noted outside the page, with whether a cloud script was in it at that moment. */
async function noteReads(page: Page): Promise<Read[]> {
  const reads: Read[] = [];
  await page.exposeFunction("__read", (read: Read) => void reads.push(read));
  await page.addInitScript(() => {
    const note = (what: unknown): void => {
      if (what instanceof File) void (window as unknown as { __read(r: Read): void }).__read({ name: what.name, cloud: document.querySelector("script#dropboxjs, script#gapi, script#gis") !== null });
    };
    for (const name of ["arrayBuffer", "text", "stream", "slice", "bytes"]) {
      const proto = Blob.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
      const real = proto[name];
      if (!real) continue;
      proto[name] = function (this: Blob, ...args: unknown[]) {
        note(this);
        return real.apply(this, args);
      };
    }
    for (const name of ["readAsArrayBuffer", "readAsText", "readAsDataURL", "readAsBinaryString"]) {
      const proto = FileReader.prototype as unknown as Record<string, (blob: Blob) => void>;
      const real = proto[name]!;
      proto[name] = function (this: FileReader, blob: Blob) {
        note(blob);
        real.call(this, blob);
      };
    }
  });
  return reads;
}

/** The Dropbox script's stand-in, by what its Chooser does. */
const dropbox = (page: Page, choose: string) => page.route("https://www.dropbox.com/**", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: `window.Dropbox = { choose(o) { ${choose} } };` }));
const FAILING = `o.success([{ name: "cloud.json", bytes: 200, link: "https://uc1234.dl.dropboxusercontent.com/cd/0/get/cloud.json" }]);`;

const SCAN = JSON.stringify({ schema_version: 3, scanned_at: "2026-12-20T10:00:00+00:00", source_platform: "linux", networks: [{ bssid: "00:00:01:00:00:01", ssid: "Own-Device" }] });
const drop = (page: Page): Promise<void> =>
  page.evaluate((text) => {
    const data = new DataTransfer();
    data.items.add(new File([text], "dropped.json", { type: "application/json" }));
    document.querySelector(".open")!.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: data }));
  }, SCAN);

/** A page in which the Dropbox script stays after a failed download. */
async function afterCloudError(page: Page): Promise<void> {
  await dropbox(page, FAILING);
  await page.route("https://*.dropboxusercontent.com/**", (route) => route.fulfill({ status: 500, body: "" }));
  await loadPage(page);
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect(status(page)).toHaveText(/^The file could not be downloaded from Dropbox/);
  await expect(cloudScripts(page)).toHaveCount(1);
}
/** The clean page that asks for the file again; a file opened in it is read. */
async function asksAgain(page: Page, reads: Read[]): Promise<void> {
  await expect(status(page)).toHaveText(REOPEN);
  await expect(cloudScripts(page)).toHaveCount(0);
  expect(await page.evaluate(() => "Dropbox" in window || "gapi" in window || "google" in window)).toBe(false);
  await expect(page.locator('[data-source="local"]')).toBeFocused();
  expect(new URL(page.url()).search).not.toContain("notice");
  expect(reads).toEqual([]);
  await openFixture(page, "v3-linux.json");
  await expect(page.getByRole("table")).toBeVisible();
  expect(reads.length).toBeGreaterThan(0);
  expect(reads.every((r) => !r.cloud)).toBe(true);
}

test("after a cloud error the message stays; choosing a file then gives a clean page before any dialog opens", async ({ page }) => {
  const reads = await noteReads(page);
  await afterCloudError(page);
  await page.waitForTimeout(300);
  await expect(status(page)).toHaveText(/^The file could not be downloaded from Dropbox/);
  let dialogs = 0;
  page.on("filechooser", () => (dialogs += 1));
  await page.locator('[data-source="local"]').click();
  await expect(status(page)).toHaveText(REOPEN);
  expect(dialogs).toBe(0);
  await asksAgain(page, reads);
});

test("a dropped file is not read either: a clean page asks for it again, and nothing is stored on the way", async ({ page }) => {
  const reads = await noteReads(page);
  const writes = await noteWrites(page);
  await afterCloudError(page);
  await drop(page);
  await asksAgain(page, reads);
  expect(writes).toEqual([]);
  expect(await storage(page)).toEqual(NOTHING_STORED);
});

test("nor is one that a file dialog hands over late", async ({ page }) => {
  const reads = await noteReads(page);
  await afterCloudError(page);
  await page.locator("#file-input").setInputFiles(fixturePath("v3-linux.json"));
  await asksAgain(page, reads);
});

test("nor one dropped while the Dropbox script is still on its way, or while its window is open", async ({ page }) => {
  const reads = await noteReads(page);
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  let asked = 0;
  await page.route("https://www.dropbox.com/**", async (route) => {
    asked += 1;
    if (asked === 1) await held;
    await route.fulfill({ status: 200, contentType: "text/javascript", body: "window.Dropbox = { choose() { document.documentElement.dataset.chooser = 'open'; } };" }).catch(() => undefined);
  });
  await loadPage(page);
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect.poll(() => asked).toBe(1);
  await drop(page);
  await expect(status(page)).toHaveText(REOPEN);
  release();
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect(page.locator("html[data-chooser=open]")).toHaveCount(1);
  await drop(page);
  await asksAgain(page, reads);
});

test("Google's scripts count from the first click on", async ({ page }) => {
  const reads = await noteReads(page);
  await page.route("https://apis.google.com/**", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: "window.gapi = { load(n, o) { window.google = window.google || {}; window.google.picker = {}; o.callback(); } };" }));
  await page.route("https://accounts.google.com/**", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: "window.google = window.google || {}; window.google.accounts = { oauth2: {} };" }));
  await loadPage(page);
  await page.getByRole("button", { name: "Open from Google Drive" }).click();
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await expect(cloudScripts(page)).toHaveCount(2);
  await drop(page);
  await asksAgain(page, reads);
});

test("a cancelled pick gives a clean page that says so in the same card; a local file then opens at once", async ({ page }) => {
  const reads = await noteReads(page);
  const writes = await noteWrites(page);
  await dropbox(page, "o.cancel();");
  await loadPage(page);
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect(page.locator('.source[data-card="dropbox"] #status')).toHaveText("Cancelled.");
  await expect(cloudScripts(page)).toHaveCount(0);
  expect(await page.evaluate(() => "Dropbox" in window)).toBe(false);
  await expect(page.locator('[data-source="dropbox"]')).toBeFocused();
  expect(new URL(page.url()).search).toBe("");
  expect(writes).toEqual([]);
  expect(await storage(page)).toEqual(NOTHING_STORED);
  let loads = 0;
  page.on("load", () => (loads += 1));
  await drop(page);
  await expect(page.getByRole("table")).toContainText("Own-Device");
  expect(loads).toBe(0);
  expect(reads.length).toBeGreaterThan(0);
  expect(reads.every((r) => !r.cloud)).toBe(true);
});

test("a script that did not load leaves nothing behind: the local file opens without a new page", async ({ page }) => {
  await page.route(DROPINS, (route) => route.abort());
  await loadPage(page);
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect(status(page)).toHaveText("The Dropbox script could not be loaded.");
  let loads = 0;
  page.on("load", () => (loads += 1));
  await drop(page);
  await expect(page.getByRole("table")).toContainText("Own-Device");
  expect(loads).toBe(0);
});

test("an address with another notice shows none, and the notice leaves the address", async ({ page }) => {
  await page.goto("/?notice=%3Cb%3Ehello&gdrive", { waitUntil: "networkidle" });
  await expect(status(page)).toHaveText("");
  await expect(page.locator("body")).not.toContainText("hello");
  expect(new URL(page.url()).searchParams.has("notice")).toBe(false);
  expect(new URL(page.url()).searchParams.has("gdrive")).toBe(true);
});
