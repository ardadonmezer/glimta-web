/** Section 7a zips (Phase 2a addendum Z1-Z7; D36). Fixtures are built by scripts/make-zip-fixtures.mjs. */
import { describe, expect, it } from "vitest";
import { zipFixtures } from "../../scripts/make-zip-fixtures.mjs";
import { readDocumentBytes } from "../../src/reader/read";
import { summarise } from "../../src/reader/snapshot";
import { ScanReadError, type ReadError, type SnapshotBundle } from "../../src/reader/types";
import { isZip } from "../../src/reader/zip";
import { fixture } from "./helpers";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./helpers";

const zips = zipFixtures();

async function open(name: string): Promise<SnapshotBundle> {
  const doc = await readDocumentBytes(new Uint8Array(zips[name]!));
  if (doc.kind !== "snapshot") throw new Error("not a snapshot");
  return doc.bundle;
}
async function refusal(bytes: Uint8Array): Promise<ReadError> {
  try {
    await readDocumentBytes(bytes);
  } catch (err) {
    if (err instanceof ScanReadError) return err.error;
    throw err;
  }
  throw new Error("not refused");
}
const refused = (name: string) => refusal(new Uint8Array(zips[name]!));

describe("detection (Z2)", () => {
  it("is by the signature, not the name", async () => {
    expect(isZip(new Uint8Array(zips["valid-deflate.zip"]!))).toBe(true);
    expect(isZip(new TextEncoder().encode(fixture("handoff/linux/contract-snapshot.json")))).toBe(false);
    expect((await readDocumentBytes(new TextEncoder().encode(fixture("handoff/linux/linux-scan.json")))).kind).toBe("scan");
  });
});

describe("valid zips open as the snapshot they carry (Z1, Z3)", () => {
  for (const name of ["valid-deflate.zip", "valid-stored.zip", "valid-descriptor-utf8.zip", "valid-extra-field.zip"]) {
    it(name, async () => {
      const b = await open(name);
      expect(b.site.name).toBe("Default");
      expect(b.area?.name).toBe("Area 1");
      expect(b.warmupScans).toBe(1);
      expect(b.scans.map((s) => s.ok)).toEqual([true, true, true, true, true]);
      expect(summarise(b).counted).toBe(4);
    });
  }
  it("one scan; no area", async () => {
    expect((await open("valid-one-scan.zip")).scans).toHaveLength(1);
    expect((await open("valid-no-area.zip")).area).toBeUndefined();
  });
  it("one invalid scan is skipped and counted; all invalid is refused (Z5)", async () => {
    const b = await open("one-invalid-scan.zip");
    expect(summarise(b).invalid).toBe(1);
    expect(b.scans.filter((s) => s.ok)).toHaveLength(2);
    expect((await refused("all-invalid.zip")).code).toBe("bundle_no_valid_scan");
  });
});

describe("refusals (Z3-Z5)", () => {
  const cases: Array<[string, Partial<ReadError>]> = [
    ["no-manifest.zip", { code: "zip", reason: "manifest_missing" }],
    ["bad-manifest.zip", { code: "zip", reason: "manifest_invalid" }],
    ["manifest-no-site.zip", { code: "zip", reason: "manifest_invalid" }],
    ["unlisted-entry.zip", { code: "zip", reason: "unlisted", found: "notes.txt" }],
    ["missing-entry.zip", { code: "zip", reason: "missing_entry" }],
    ["directory-entry.zip", { code: "zip", reason: "directory", found: "scans/" }],
    ["not-root.zip", { code: "zip", reason: "not_root" }],
    ["nested-zip.zip", { code: "zip", reason: "nested" }],
    ["encrypted.zip", { code: "zip", reason: "encrypted" }],
    ["zip64.zip", { code: "zip", reason: "zip64" }],
    ["too-many-entries.zip", { code: "zip", reason: "too_many_entries", found: "513" }],
    ["entry-too-large.zip", { code: "zip", reason: "entry_too_large" }],
    ["total-too-large.zip", { code: "zip", reason: "total_too_large" }],
    ["newer-bundle-version.zip", { code: "bundle_version", version: 2 }],
  ];
  for (const [name, expected] of cases) it(name, async () => expect(await refused(name)).toMatchObject(expected));

  it("the limits are on inflated output: the oversized fixtures are small on disk", () => {
    expect(zips["entry-too-large.zip"]!.length).toBeLessThan(64 * 1024);
    expect(zips["total-too-large.zip"]!.length).toBeLessThan(256 * 1024);
  });

  it("the Android single-scans zip has no manifest: refused under 7a", async () => {
    const bytes = new Uint8Array(readFileSync(resolve(ROOT, "fixtures/handoff/android/glimta-scans-20261114T210005Z.zip")));
    expect(await refusal(bytes)).toMatchObject({ code: "zip", reason: "manifest_missing" });
  });
});
