import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { headersFor, parseHeaders } from "../../scripts/headers.mjs";
import { ROOT, loadPage, requestLog } from "./helpers";

test("the footer's Licenses link opens the third-party notices on this origin (D48)", async ({ page, context }) => {
  await loadPage(page);
  const link = page.locator(".footer-meta a", { hasText: "Licenses" });
  await expect(link).toHaveCount(1);
  await expect(link).toHaveAttribute("href", "/licenses");
  // A new tab, so a file that is open in the viewer is not lost.
  await expect(link).toHaveAttribute("target", "_blank");
  const [popup] = await Promise.all([context.waitForEvent("page"), link.click()]);
  await popup.waitForLoadState();
  expect(new URL(popup.url()).pathname).toBe("/licenses");
  await expect(popup.getByRole("heading", { level: 1, name: "Licenses" })).toBeVisible();
  for (const name of ["Vendor names", "Fonts: DejaVu", "Logo: Figtree", "Build tool: Vite"]) {
    await expect(popup.getByRole("heading", { level: 2, name })).toBeVisible();
  }
  await expect(popup.getByRole("link", { name: "Back to the viewer" })).toHaveAttribute("href", "/");
});

test("the licenses page carries the same security headers as the viewer, runs no script and fetches only from its own origin (D48)", async ({ page, request }) => {
  const rules = parseHeaders(readFileSync(`${ROOT}/public/_headers`, "utf8"));
  const res = await request.get("/licenses");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/html");
  const home = await request.get("/");
  for (const name of Object.keys(headersFor(rules, "/licenses"))) {
    expect(res.headers()[name.toLowerCase()], name).toBe(home.headers()[name.toLowerCase()]);
  }
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Content-Security-Policy/i.test(m.text())) violations.push(m.text());
  });
  const requests = requestLog(page);
  await page.goto("/licenses", { waitUntil: "networkidle" });
  expect(await page.locator("script").count()).toBe(0);
  expect(new Set(requests.map((r) => new URL(r.url()).origin))).toEqual(new Set([new URL(page.url()).origin]));
  expect(violations).toEqual([]);
});

test("/licenses.html redirects to /licenses, as Cloudflare's default HTML handling does (D48)", async ({ request }) => {
  const res = await request.get("/licenses.html", { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(res.headers()["location"]).toBe("/licenses");
});
