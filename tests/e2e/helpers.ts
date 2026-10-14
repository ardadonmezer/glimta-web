import { resolve } from "node:path";
import type { Page, Request } from "@playwright/test";

export const ROOT = resolve(import.meta.dirname, "..", "..");
export const fixturePath = (name: string): string => resolve(ROOT, "fixtures", name);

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
