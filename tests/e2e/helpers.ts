import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Page, Request } from "@playwright/test";

export const ROOT = resolve(import.meta.dirname, "..", "..");
export const fixturePath = (name: string): string => resolve(ROOT, "fixtures", name);

/** Where the screenshots and the sample PDF go; CI uploads the directory. */
export const ARTIFACTS = resolve(ROOT, "playwright-artifacts");
mkdirSync(ARTIFACTS, { recursive: true });

/** The origin under test: the local server, or the live site with PW_BASE_URL. */
export const ORIGIN = new URL(process.env.PW_BASE_URL ?? "http://127.0.0.1:4173").origin;

/** Load the page and wait until nothing is in flight. */
export async function loadPage(page: Page): Promise<void> {
  await page.goto("/", { waitUntil: "networkidle" });
}

/** Record every request from now on. */
export function requestLog(page: Page): Request[] {
  const log: Request[] = [];
  page.on("request", (request) => log.push(request));
  return log;
}

/**
 * Open a fixture through the file picker's input. The page listens to the
 * same change event the native dialog fires; viewer.spec.ts also drives the
 * button and the dialog itself once.
 */
export async function openFixture(page: Page, name: string): Promise<void> {
  await page.locator("#file-input").setInputFiles(fixturePath(name));
}

/** Run a poppler tool; undefined when it is not installed (the test then skips, visibly). */
export function poppler(tool: "pdftotext" | "pdftoppm" | "pdfinfo", args: string[]): string | undefined {
  try {
    return execFileSync(tool, args, { encoding: "utf8" });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

/**
 * What a reader of the printed report gets: the print view's text, SVG titles
 * included, its tooltips and accessible names, and in Chromium the PDF's own
 * text when poppler is installed.
 */
export async function printedTexts(page: Page, browserName: string, path: string, masked: boolean): Promise<string[]> {
  await page.getByLabel("Mask names and addresses in the PDF").setChecked(masked);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  const texts = [await visibleText(page)];
  if (browserName === "chromium") {
    await page.pdf({ path, format: "A4", printBackground: true, preferCSSPageSize: true });
    const text = poppler("pdftotext", ["-layout", path, "-"]);
    if (text !== undefined) texts.push(text);
  }
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  return texts;
}

/** The text of the results with every tooltip and accessible name. */
export const visibleText = (page: Page): Promise<string> =>
  page.locator("main").evaluate((el) => [el.textContent, ...[...el.querySelectorAll("[title], [aria-label]")].flatMap((x) => [x.getAttribute("title"), x.getAttribute("aria-label")])].join("\n"));

/** Open bytes through the file picker's input under any name and type: a zip is told by its signature. */
export async function openBytes(page: Page, name: string, buffer: Buffer, mimeType = "application/octet-stream"): Promise<void> {
  await page.locator("#file-input").setInputFiles({ name, mimeType, buffer });
}

/** The vendor prefix (first three octets) of an address. */
export const oui = (bssid: string): string => bssid.split(":").slice(0, 3).join(":");

const V3_LINUX_BSSIDS = ["00:00:01:aa:bb:01", "00:00:01:aa:bb:02", "02:00:01:aa:bb:03", "08:00:30:12:34:56", "00:01:01:00:00:07", "de:ad:be:ef:00:08", "00:1b:c5:00:0a:09", "00:1b:c5:00:0a:0a"];

/** Everything in fixtures/v3-linux.json that names a network, a device, a vendor or the file: none may reach a masked PDF (E3). */
export const LINUX_FIXTURE_SECRETS = [
  "Fjord-Lane-5G",
  "Fjord-Lane-6G",
  "Fjord-Lane",
  "Cafe-Guest",
  "Workshop-Enterprise",
  "Legacy-Printer",
  "Atelier-7",
  ...V3_LINUX_BSSIDS,
  ...V3_LINUX_BSSIDS.map(oui),
  "XEROX",
  "CERN",
  "Converging Systems",
  "Private",
  "wlan0",
  "v3-linux.json",
];

/** Everything the viewer's own origin could keep (D33, G1). */
export async function storage(page: Page) {
  const inPage = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    cookie: document.cookie,
    idb: "databases" in indexedDB ? (await indexedDB.databases()).length : 0,
    caches: "caches" in window ? (await caches.keys()).length : 0,
  }));
  const cookies = await page.context().cookies(ORIGIN);
  return { ...inPage, cookies: cookies.length };
}
export const NOTHING_STORED = { local: 0, session: 0, cookie: "", idb: 0, caches: 0, cookies: 0 };

/** Every write to the browser's storage as it happens, noted outside the page: the list outlives a page loaded anew. */
export async function noteWrites(page: Page): Promise<string[]> {
  const writes: string[] = [];
  await page.exposeFunction("__write", (what: string) => void writes.push(what));
  await page.addInitScript(() => {
    const note = (what: string): void => void (window as unknown as { __write(what: string): void }).__write(what);
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      note(`storage:${k}`);
      return setItem.call(this, k, v);
    };
    const cookie = Object.getOwnPropertyDescriptor(Document.prototype, "cookie")!;
    Object.defineProperty(Document.prototype, "cookie", { get: cookie.get!, set(v: string) { note(`cookie:${v}`); cookie.set!.call(this, v); }, configurable: true });
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name: string, version?: number) {
      note(`indexeddb:${name}`);
      return open.call(this, name, version);
    };
    if ("caches" in window) {
      const cacheOpen = CacheStorage.prototype.open;
      CacheStorage.prototype.open = function (name: string) {
        note(`cache:${name}`);
        return cacheOpen.call(this, name);
      };
    }
  });
  return writes;
}
