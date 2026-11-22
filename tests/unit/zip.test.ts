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
    ["unlisted-entry.zip", { code: "zip", reason: "unlisted", found: "notes.json" }],
    ["name-not-json.zip", { code: "zip", reason: "bad_name", found: "scan-01.txt" }],
    ["name-leading-dot.zip", { code: "zip", reason: "bad_name", found: ".scan-01.json" }],
    ["name-too-long.zip", { code: "zip", reason: "bad_name" }],
    ["name-not-ascii.zip", { code: "zip", reason: "bad_name" }],
    ["name-case-duplicate.zip", { code: "zip", reason: "duplicate" }],
    ["name-manifest-listed.zip", { code: "zip", reason: "bad_name", found: "MANIFEST.json" }],
    ["manifest-with-scans.zip", { code: "zip", reason: "manifest_invalid" }],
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

describe("manifest vs bundle (addendum 3, R4)", () => {
  const snapshot = JSON.parse(fixture("handoff/linux/contract-snapshot.json")) as Record<string, unknown>;
  const asText = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
  it("scans -> a section 7 bundle", async () => {
    expect((await readDocumentBytes(asText(snapshot))).kind).toBe("snapshot");
  });
  it("scan_files on its own (a manifest outside its zip) -> refused with its own message", async () => {
    const { scans: _s, ...rest } = snapshot;
    expect(await refusal(asText({ ...rest, scan_files: ["scan-01.json"] }))).toEqual({ code: "manifest_alone" });
  });
  it("both -> invalid", async () => {
    expect((await refusal(asText({ ...snapshot, scan_files: ["scan-01.json"] }))).code).toBe("bundle_invalid");
  });
  it("neither -> invalid", async () => {
    const { scans: _s, ...rest } = snapshot;
    expect(await refusal(asText(rest))).toMatchObject({ code: "bundle_invalid", problems: ["missing scans"] });
  });
});

describe("limits are enforced on real output, not on the declared sizes", () => {
  it("an entry that lies about its size (declares 1 KiB, inflates to 9 MiB) is stopped while inflating", async () => {
    const { buildZip, bundleEntries } = await import("../../scripts/make-zip-fixtures.mjs");
    const entries = bundleEntries(JSON.parse(fixture("handoff/linux/contract-snapshot-one-scan.json")));
    entries[1]!.data = Buffer.concat([Buffer.from("{}"), Buffer.alloc(9 * 1024 * 1024, 0x20)]);
    const zip = buildZip(entries);
    // Rewrite the central directory's uncompressed size of entry 1 to 1024.
    const cd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    zip.writeUInt32LE(1024, cd + 24);
    const t0 = Date.now();
    expect(await refusal(new Uint8Array(zip))).toMatchObject({ code: "zip", reason: "entry_too_large" });
    expect(Date.now() - t0).toBeLessThan(5000);
  });

  it("a 1 GiB bomb in a few MB is stopped at 8 MiB without inflating it all", async () => {
    const { buildZip, bundleEntries } = await import("../../scripts/make-zip-fixtures.mjs");
    const { deflateRawSync } = await import("node:zlib");
    const entries = bundleEntries(JSON.parse(fixture("handoff/linux/contract-snapshot-one-scan.json")));
    const zip = buildZip(entries);
    // Splice a 1 GiB deflate stream in place of entry 1's data, keeping the declared sizes small.
    const bomb = deflateRawSync(Buffer.alloc(256 * 1024 * 1024), { level: 9 });
    expect(bomb.length).toBeLessThan(25 * 1024 * 1024);
    const local = zip.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), 4);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const cd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    const oldLen = zip.readUInt32LE(cd + 20);
    const patched = Buffer.concat([zip.subarray(0, start), bomb, zip.subarray(start + oldLen)]);
    const shift = bomb.length - oldLen;
    const cd2 = cd + shift;
    patched.writeUInt32LE(bomb.length, cd2 + 20);
    patched.writeUInt32LE(1024, cd2 + 24);
    const eocd = patched.length - 22;
    patched.writeUInt32LE(patched.readUInt32LE(eocd + 16) + shift, eocd + 16);
    const t0 = Date.now();
    expect(await refusal(new Uint8Array(patched))).toMatchObject({ code: "zip", reason: "entry_too_large" });
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});
