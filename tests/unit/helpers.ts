import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readDocument } from "../../src/reader/read";
import type { ScanRecord, SnapshotBundle } from "../../src/reader/types";

export const ROOT = resolve(import.meta.dirname, "..", "..");

export function fixture(name: string): string {
  return readFileSync(resolve(ROOT, "fixtures", name), "utf8");
}

export function source(path: string): string {
  return readFileSync(resolve(ROOT, path), "utf8");
}

/** A fixture that must read as one scan record. */
export function scanFixture(name: string): ScanRecord {
  const doc = readDocument(fixture(name));
  if (doc.kind !== "scan") throw new Error(`${name} is not a scan record`);
  return doc.record;
}

/** A fixture that must read as a snapshot bundle. */
export function bundleFixture(name: string): SnapshotBundle {
  const doc = readDocument(fixture(name));
  if (doc.kind !== "snapshot") throw new Error(`${name} is not a bundle`);
  return doc.bundle;
}
