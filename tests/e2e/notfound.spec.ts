import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { headersFor, parseHeaders } from "../../scripts/headers.mjs";
import { ROOT } from "./helpers";

test("an unknown path gets the designed 404 page, status 404, with the same security headers (L4)", async ({ page, request }) => {
  const rules = parseHeaders(readFileSync(`${ROOT}/public/_headers`, "utf8"));
  const missing = await request.get("/no/such/page");
  expect(missing.status()).toBe(404);
  const home = await request.get("/");
  for (const name of Object.keys(headersFor(rules, "/no/such/page"))) {
    expect(missing.headers()[name.toLowerCase()], name).toBe(home.headers()[name.toLowerCase()]);
  }
  const violations: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Content-Security-Policy/i.test(m.text())) violations.push(m.text());
  });
  await page.goto("/no/such/page");
  await expect(page.locator("img[alt='Glimta']")).toBeVisible();
  await expect(page.getByText("There is nothing at this address.")).toBeVisible();
  const back = page.getByRole("link", { name: "Open the Glimta Web viewer" });
  await expect(back).toHaveAttribute("href", "/");
  await back.click();
  await expect(page.getByRole("button", { name: "Choose a file" })).toBeVisible();
  expect(violations).toEqual([]);
});
