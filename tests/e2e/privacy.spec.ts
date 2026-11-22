import { expect, test, type Page } from "@playwright/test";
import { zipFixtures } from "../../scripts/make-zip-fixtures.mjs";
import { loadPage, openBytes, openFixture } from "./helpers";

/** Everything the viewer's own origin could keep (D33, G1). */
async function storage(page: Page) {
  const inPage = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    cookie: document.cookie,
    idb: "databases" in indexedDB ? (await indexedDB.databases()).length : 0,
    caches: "caches" in window ? (await caches.keys()).length : 0,
  }));
  const cookies = await page.context().cookies("http://127.0.0.1:4173");
  return { ...inPage, cookies: cookies.length };
}
const EMPTY = { local: 0, session: 0, cookie: "", idb: 0, caches: 0, cookies: 0 };

test("the viewer stores nothing: after load, a file, a zip, the demo, the PDF and the Dropbox click", async ({ page }) => {
  await page.route("https://www.dropbox.com/**", (route) => route.fulfill({ status: 200, contentType: "text/javascript", body: "window.Dropbox = { choose(o) { o.cancel(); } };" }));
  await loadPage(page);
  expect(await storage(page), "after load").toEqual(EMPTY);

  await openFixture(page, "v3-linux.json");
  await expect(page.getByRole("table")).toBeVisible();
  expect(await storage(page), "after a file").toEqual(EMPTY);

  await openBytes(page, "snapshot.zip", zipFixtures()["valid-deflate.zip"]!);
  await expect(page.locator(".snapshot-details")).toBeVisible();
  expect(await storage(page), "after a zip").toEqual(EMPTY);

  await page.goto("/?demo", { waitUntil: "networkidle" });
  await expect(page.locator(".snapshot-details")).toBeVisible();
  expect(await storage(page), "after the demo").toEqual(EMPTY);

  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  await page.pdf({ format: "A4" });
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  expect(await storage(page), "after the PDF").toEqual(EMPTY);

  await loadPage(page);
  await page.getByRole("button", { name: "Open from Dropbox" }).click();
  await expect(page.locator("#status")).toHaveText("Cancelled.");
  expect(await storage(page), "after Open from Dropbox").toEqual(EMPTY);
});
