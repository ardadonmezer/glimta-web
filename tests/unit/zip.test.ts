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
    zip.writeUInt32LE(1024, zip.readUInt32LE(cd + 42) + 22); // the local header tells the same lie (D91)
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
    patched.writeUInt32LE(bomb.length, local + 18); // the local header tells the same lie (D91)
    patched.writeUInt32LE(1024, local + 22);
    const eocd = patched.length - 22;
    patched.writeUInt32LE(patched.readUInt32LE(eocd + 16) + shift, eocd + 16);
    const t0 = Date.now();
    expect(await refusal(new Uint8Array(patched))).toMatchObject({ code: "zip", reason: "entry_too_large" });
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

/** Offsets of a zip built by buildZip: the central directory, and each entry's record in it. */
function directory(bytes: Uint8Array): { view: DataView; cdOffset: number; records: number[] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  const cdOffset = view.getUint32(eocd + 16, true);
  const records: number[] = [];
  for (let p = cdOffset, i = 0; i < view.getUint16(eocd + 10, true); i++) {
    records.push(p);
    p += 46 + view.getUint16(p + 28, true) + view.getUint16(p + 30, true) + view.getUint16(p + 32, true);
  }
  return { view, cdOffset, records };
}

describe("entries lie apart (D82)", () => {
  const copy = (name: string): Uint8Array => new Uint8Array(zips[name]!).slice();
  /** Runs `read` and says whether anything was inflated on the way. */
  async function inflated(read: () => Promise<unknown>): Promise<{ count: number; error: ReadError | undefined }> {
    const Real = globalThis.DecompressionStream;
    let count = 0;
    globalThis.DecompressionStream = class extends Real {
      constructor(format: ConstructorParameters<typeof Real>[0]) {
        super(format);
        count += 1;
      }
    };
    try {
      await read();
      return { count, error: undefined };
    } catch (err) {
      if (err instanceof ScanReadError) return { count, error: err.error };
      throw err;
    } finally {
      globalThis.DecompressionStream = Real;
    }
  }

  it("an untouched zip opens and is inflated", async () => {
    const { count, error } = await inflated(() => readDocumentBytes(copy("valid-deflate.zip")));
    expect(error).toBeUndefined();
    expect(count).toBeGreaterThan(1);
  });
  it("two entries on the same bytes: refused before anything is inflated", async () => {
    const bytes = copy("valid-deflate.zip");
    const { view, records } = directory(bytes);
    // The third entry points at the second one's local header, sizes and checksum included.
    for (const at of [16, 20, 24, 42]) view.setUint32(records[2]! + at, view.getUint32(records[1]! + at, true), true);
    expect(await inflated(() => readDocumentBytes(bytes))).toMatchObject({ count: 0, error: { code: "zip", reason: "corrupt" } });
  });
  it("an entry that reaches one byte into the next is refused; one that ends right before it is not", async () => {
    const bytes = copy("valid-stored.zip");
    const { view, records } = directory(bytes);
    const size = view.getUint32(records[0]! + 20, true);
    expect((await readDocumentBytes(bytes)).kind).toBe("snapshot");
    view.setUint32(records[0]! + 20, size + 1, true);
    expect(await inflated(() => readDocumentBytes(bytes))).toMatchObject({ count: 0, error: { code: "zip", reason: "corrupt" } });
  });
  it("an entry that reaches one byte into the central directory is refused", async () => {
    const bytes = copy("valid-stored.zip");
    const { view, records } = directory(bytes);
    const last = records.at(-1)!;
    view.setUint32(last + 20, view.getUint32(last + 20, true) + 1, true);
    expect(await inflated(() => readDocumentBytes(bytes))).toMatchObject({ count: 0, error: { code: "zip", reason: "corrupt" } });
  });
  it("a local header inside the central directory is refused", async () => {
    const bytes = copy("valid-deflate.zip");
    const { view, cdOffset, records } = directory(bytes);
    view.setUint32(records[1]! + 42, cdOffset, true);
    expect(await refusal(bytes)).toMatchObject({ code: "zip", reason: "corrupt" });
  });
});
