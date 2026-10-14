import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const ROOT = resolve(import.meta.dirname, "..", "..");

export function fixture(name: string): string {
  return readFileSync(resolve(ROOT, "fixtures", name), "utf8");
}

export function source(path: string): string {
  return readFileSync(resolve(ROOT, path), "utf8");
}
