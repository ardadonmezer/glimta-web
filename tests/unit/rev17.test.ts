/** Contract rev 17 for single scans and snapshots (docs/DECISIONS.md, D88-D95). Every file here is made from the contract's text. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { buildZip, bundleEntries, type ZipEntrySpec as ZipEntry } from "../../scripts/make-zip-fixtures.mjs";
import { createMasker } from "../../src/mask";
import { readDocument, readDocumentBytes, readScanData } from "../../src/reader/read";
import { securityConsistency } from "../../src/reader/security";
import { summarise, timesOf } from "../../src/reader/snapshot";
import { ScanReadError, type ReadError, type SnapshotBundle } from "../../src/reader/types";
import { resolveVendors } from "../../src/vendor/resolve";
import { errorText } from "../../src/ui/errors";
import { noteItems } from "../../src/ui/notes";
import { presenceText, rangeText, snapshotNoteItems } from "../../src/ui/snapshot";
import { ROOT } from "./helpers";

type Raw = Record<string, unknown>;
const mac = (i: number): string => `02:00:00:17:00:${i.toString(16).padStart(2, "0")}`;
const madeUp = (i: number): string => `02:4d:4b:00:00:${i.toString(16).padStart(2, "0")}`;
/** A scan whose networks carry the given times (undefined: no key). */
const timed = (times: unknown[], extra: Raw = {}): Raw => scan(times.map((v, i) => ({ bssid: mac(i), signal_dbm: -50 - i, ...(v === undefined ? {} : { last_seen_boottime_s: v }) })), extra);
const scan = (networks: Raw[], extra: Raw = {}): Raw => ({ schema_version: 3, scanned_at: "2027-01-02T10:00:00+00:00", source_platform: "linux", networks, ...extra });
const bundle = (scans: unknown[], meta: Raw = {}, extra: Raw = {}): Raw => ({ kind: "snapshot", bundle_version: 1, source_platform: "linux", meta: { site: { id: "s", name: "Site" }, started_at: "2027-01-02T10:00:00+00:00", ended_at: "2027-01-02T10:05:00+00:00", warmup_scans: 0, ...meta }, scans, ...extra });
const bytes = (v: unknown): Uint8Array => new TextEncoder().encode(typeof v === "string" ? v : JSON.stringify(v));
const snapshot = (data: Raw): SnapshotBundle => {
  const doc = readDocument(JSON.stringify(data));
  if (doc.kind !== "snapshot") throw new Error("not a snapshot");
  return doc.bundle;
};
async function open(file: Uint8Array): Promise<SnapshotBundle> {
  const doc = await readDocumentBytes(file);
  if (doc.kind !== "snapshot") throw new Error("not a snapshot");
  return doc.bundle;
}
async function refusal(run: () => unknown): Promise<ReadError> {
  try {
    await run();
  } catch (err) {
    if (err instanceof ScanReadError) return err.error;
    throw err;
  }
  throw new Error("not refused");
}
const refused = (file: Uint8Array): Promise<ReadError> => refusal(() => readDocumentBytes(file));

describe("hearing or delivery, scan by scan (6, D89)", () => {
  const near = [1, 1.001];
  const far = [1, 3];
  const verdict = (scans: Raw[], meta: Raw = {}) => timesOf(snapshot(bundle(scans, meta)));
  it("the scan's own key decides before the one in meta, the origin and the values", () => {
    expect(verdict([timed(near, { last_heard_basis: "heard" })], { last_heard_basis: "delivered" })).toBe("heard");
    expect(verdict([timed(far, { last_heard_basis: "delivered", source: "iw" })], { last_heard_basis: "heard" })).toBe("delivered");
  });
  it("meta speaks for the scans without a key, before the origin and the values", () => {
    expect(verdict([timed(far, { source: "iw" })], { last_heard_basis: "delivered" })).toBe("delivered");
    expect(verdict([timed(near), timed(near, { last_heard_basis: "delivered" })], { last_heard_basis: "heard" })).toBe("heard");
  });
  it("another word or type is as good as no key, at either place, and is not reported as unknown", () => {
    for (const word of ["Heard", "", "delivered ", null, true, 1, ["heard"], { a: 1 }]) {
      expect(verdict([timed(near, { last_heard_basis: word })], { last_heard_basis: word }), JSON.stringify(word)).toBe("delivered");
      expect(verdict([timed(far, { last_heard_basis: word })], { last_heard_basis: "delivered" }), JSON.stringify(word)).toBe("delivered");
      const r = readScanData(timed(near, { last_heard_basis: word }));
      expect([r.heardBasis, r.unusable, r.unknownKeys]).toEqual([undefined, [], []]);
    }
  });
  it("the origins that know are heard, in both forms; the others go by the values", () => {
    for (const source of ["iw", "nl80211", "wlanapi", "iw:card 1", "wlanapi:"]) expect(verdict([timed(near, { source })]), source).toBe("heard");
    for (const source of ["mock", "mock:file.json", "wifimanager", "wifimanager:api33", "carrier-pigeon", "IW", null]) {
      expect(verdict([timed(near, { source })]), String(source)).toBe("delivered");
      expect(verdict([timed(far, { source })]), String(source)).toBe("heard");
    }
  });
  it("only judged scans decide; one heard is enough; without a judged scan there is no verdict", () => {
    expect(verdict([timed(near), timed([5]), timed([])])).toBe("delivered");
    expect(verdict([timed(far), timed([5])])).toBe("heard");
    expect(verdict([timed(near), timed(near), timed(far)])).toBe("heard");
    for (const none of [[], [5], [undefined, undefined], [5, null], [5, "5"], [5, 1e10]]) expect(verdict([timed(none), timed(none)]), JSON.stringify(none)).toBeUndefined();
  });
  it("a warm-up scan is judged and stays out of M; an unreadable one is not judged; an unjudged one counts in M", () => {
    const b = snapshot(bundle([timed(near), timed([9]), { schema_version: 3, last_heard_basis: "heard" }], { warmup_scans: 1 }));
    const s = summarise(b);
    expect([s.times, s.counted]).toEqual(["delivered", 1]);
    expect(presenceText(s.stats[0]!, s)).toBe("listed in 1 of 1 scans");
  });
  it("no verdict: listed in N of M, values over every listed scan, a note of its own, and never fresh or repeated", () => {
    const b = snapshot(bundle([timed([5]), timed([5]), timed([])]));
    const s = summarise(b);
    expect(s.times).toBeUndefined();
    expect(presenceText(s.stats[0]!, s)).toBe("listed in 2 of 3 scans");
    expect(s.stats[0]).toMatchObject({ values: [-50, -50], undecided: 0 });
    expect(rangeText(s.stats[0]!, s)).toBe("-50 dBm / -50 dBm / -50 dBm");
    const [note] = snapshotNoteItems(b, s);
    expect(note).toMatch(/^This file does not tell whether its times say when each network was heard or when the scan list was delivered\./);
    expect(note).not.toContain("fresh");
    expect(s.series.flatMap((x) => x.samples.map((y) => y.freshness))).toEqual(["listed", "listed"]);
  });
  it("a mix is heard, and its rule holds for every scan of the snapshot", () => {
    const s = summarise(snapshot(bundle([timed([1], { last_heard_basis: "heard" }), timed([1], { last_heard_basis: "delivered" }), timed([2], { last_heard_basis: "delivered" })])));
    expect(s.series[0]!.samples.map((x) => x.freshness)).toEqual(["fresh", "repeat", "fresh"]);
  });
  it("after an unreadable scan only a time that moved forward is fresh", () => {
    const heard = { last_heard_basis: "heard" };
    const s = summarise(snapshot(bundle([timed([1, 1], heard), {}, timed([2, 1, 7], heard)])));
    expect(s.series.map((x) => x.samples.at(-1)!.freshness)).toEqual(["fresh", "undecided", "undecided"]);
  });
});

describe("what a scan may hold (3.1, 3.2, 3.6, D90)", () => {
  const one = (net: Raw, extra: Raw = {}) => readScanData(scan([{ bssid: mac(1), ...net }], extra));
  it("5.0 is the whole number 5", async () => {
    const text = '{"schema_version":3.0,"scanned_at":"x","source_platform":"linux","networks":[{"bssid":"02:00:00:17:00:01","channel":44.0,"generation":6.0,"mlo_link_id":1e0}]}';
    const doc = await readDocumentBytes(bytes(text));
    const n = doc.kind === "scan" ? doc.record.networks[0]! : undefined;
    expect([n?.channel, n?.generation, n?.mloLinkId]).toEqual([44, 6, 1].map((value) => ({ kind: "value", value })));
    const b = JSON.stringify(bundle([scan([]), scan([])])).replace('"bundle_version":1', '"bundle_version":1.0').replace('"warmup_scans":0', '"warmup_scans":1.0');
    expect((await open(bytes(b))).warmupScans).toBe(1);
  });
  it("generation 4 to 7; anything else is unknown and named in the notes", () => {
    for (const n of [4, 7]) expect(one({ generation: n }).networks[0]!.generation).toEqual({ kind: "value", value: n });
    for (const n of [3, 8, 5.5, "6", true]) {
      const r = one({ generation: n });
      expect(r.networks[0]!.generation, String(n)).toEqual({ kind: "unusable" });
      expect(noteItems(r).join(" ")).toContain('shown as "unknown" (field names): generation.');
    }
  });
  it("two equal addresses: both are kept, the first counts", () => {
    const r = readScanData(scan([{ bssid: mac(10), signal_dbm: -40 }, { bssid: mac(10).toUpperCase(), signal_dbm: -80 }], { last_heard_basis: "heard" }));
    expect(r.networks).toHaveLength(2);
    const s = summarise(snapshot(bundle([scan([{ bssid: mac(10), signal_dbm: -40 }, { bssid: mac(10).toUpperCase(), signal_dbm: -80 }], { last_heard_basis: "heard" })])));
    expect(s.stats.map((x) => x.values)).toEqual([[-40]]);
  });
  it("hidden of the wrong type is not hidden and is unknown; associated null is an absent key", () => {
    const r = one({ hidden: "true", associated: null });
    expect([r.networks[0]!.hidden, r.networks[0]!.hiddenRecorded, r.networks[0]!.associated]).toEqual([false, false, { kind: "not_recorded" }]);
    expect(r.unusable.concat(r.networks[0]!.unusable)).toEqual(["hidden"]);
  });
  it("vendor absent with the basis oui: looked up, network by network", () => {
    const r = readScanData(scan([{ bssid: "00:00:01:00:00:01", vendor_basis: "oui" }, { bssid: "00:00:01:00:00:02", vendor: "Written", vendor_basis: "oui" }]));
    expect([...resolveVendors(r).values()].map((v) => v.kind)).toEqual(["derived", "file"]);
  });
  it("any time offset is read, and interface may be missing", () => {
    const b = snapshot(bundle([scan([], { scanned_at: "2027-01-02T13:00:00+03:00" })], { started_at: "2027-01-02T13:00:00+03:00" }));
    expect(b.scans[0]!.ok && b.scans[0]!.record.interface).toEqual({ kind: "not_recorded" });
  });
});

describe("encoding and depth (3, 7b, D90)", () => {
  const BOM = [0xef, 0xbb, 0xbf];
  const text = JSON.stringify(scan([{ bssid: mac(1), ssid: "caf\u00e9" }]));
  const utf16 = (s: string): Uint8Array => new Uint8Array([0xff, 0xfe, ...Buffer.from(s, "utf16le")]);
  const latin1 = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, "latin1"));
  it("a single file with a byte order mark, in UTF-16 or with a byte that is not UTF-8 is no JSON", async () => {
    expect((await readDocumentBytes(bytes(text))).kind).toBe("scan");
    for (const bad of [new Uint8Array([...BOM, ...bytes(text)]), utf16(text), latin1(text)]) expect(await refused(bad)).toEqual({ code: "not_json" });
    expect(await refused(new Uint8Array([...BOM, ...bytes(bundle([scan([])]))]))).toEqual({ code: "not_json" });
  });
  it("a bare NaN or infinity is no JSON", async () => {
    for (const word of ["NaN", "Infinity", "-Infinity"]) expect(await refused(bytes(text.replace('"linux"', `"linux","age_s":${word}`)))).toEqual({ code: "not_json" });
  });
  it("in a package such a manifest refuses it, such a scan is skipped", async () => {
    const entries = () => bundleEntries(bundle([scan([]), scan([])]));
    for (const spoil of [(d: string) => Buffer.from([...BOM, ...Buffer.from(d)]), (d: string) => Buffer.from(utf16(d)), (d: string) => Buffer.concat([Buffer.from(d), Buffer.from([0xff])])]) {
      const manifest = entries();
      manifest[0]!.data = spoil(String(manifest[0]!.data));
      expect(await refused(new Uint8Array(buildZip(manifest)))).toMatchObject({ code: "zip", reason: "manifest_invalid" });
      const second = entries();
      second[2] = { ...second[2]!, name: "b.json", data: spoil(String(second[2]!.data)) };
      second[1]!.name = "a.json";
      second[0]!.data = JSON.stringify({ ...bundle([]), scans: undefined, scan_files: ["a.json", "b.json"] });
      expect((await open(new Uint8Array(buildZip(second)))).scans.map((s) => s.ok)).toEqual([true, false]);
    }
  });
  /** A value `n` levels deep. */
  const deep = (n: number): unknown => JSON.parse("[".repeat(n) + "]".repeat(n));
  it("64 levels open, 65 do not: a single scan, a scan of a snapshot, a manifest", async () => {
    // The record itself is the first level.
    expect(readScanData(scan([], { later: deep(63) })).unknownKeys).toEqual(["later"]);
    const error = await refusal(() => readScanData(scan([], { later: deep(64) })));
    expect(error).toEqual({ code: "too_deep" });
    expect(errorText(error)).toBe("The record is nested deeper than 64 levels, which no Glimta record is.");
    expect(snapshot(bundle([scan([], { later: deep(63) }), scan([], { later: deep(64) })])).scans.map((s) => s.ok)).toEqual([true, false]);
    expect(snapshot(bundle([scan([])], {}, { later: deep(63) })).scans).toHaveLength(1);
    expect((await refusal(() => snapshot(bundle([scan([])], {}, { later: deep(64) })))).problems).toEqual(["nested deeper than 64 levels"]);
    expect(await refused(new Uint8Array(buildZip(bundleEntries(bundle([scan([])], {}, { later: deep(64) })))))).toMatchObject({ reason: "manifest_invalid", problems: ["nested deeper than 64 levels"] });
  });
  it("a value nested a hundred thousand levels deep is refused, not a crash, wherever it stands", async () => {
    const pit = "[".repeat(100_000) + "]".repeat(100_000);
    const put = (data: Raw): Uint8Array => bytes(JSON.stringify(data).replace('"PIT"', pit));
    for (const file of [scan([], { scanned_at: "PIT" }), { ...bundle([scan([])]), kind: "PIT" }, { ...bundle([scan([])]), bundle_version: "PIT" }, bundle([scan([])], { site: "PIT" })]) expect((await refused(put(file as Raw))).code).toMatch(/^(too_deep|not_json|bundle_)/);
  });
});

describe("kind and bundle_version (7b, D90)", () => {
  it("a version that is no whole number from 1 is invalid; a higher one is newer", async () => {
    for (const version of [0, -1, 1.5, "1", null, true, [1]]) {
      const error = await refusal(() => snapshot({ ...bundle([scan([])]), bundle_version: version }));
      expect(error.code).toBe("bundle_version");
      expect(errorText(error), String(version)).toContain("which is not a valid version number");
    }
    expect(errorText(await refusal(() => snapshot({ ...bundle([scan([])]), bundle_version: 2 })))).toContain("made by a newer Glimta");
  });
  it("a file without a kind says so; another kind is one this version does not know", async () => {
    const { kind: _kind, ...rest } = bundle([scan([])]);
    expect(await refusal(() => snapshot(rest))).toEqual({ code: "not_package" });
    expect(await refusal(() => snapshot({ ...rest, kind: "walktest-draft" }))).toEqual({ code: "bundle_kind", found: '"walktest-draft"' });
    for (const kind of ["walktest", "collection"]) expect(await refusal(() => snapshot({ ...rest, kind }))).toEqual({ code: "other_kind", reason: kind });
  });
});

/** The entries of a snapshot package with a `files` list that is right. */
const sha = (data: string | Buffer | Uint8Array): string => createHash("sha256").update(data).digest("hex");
function listedEntries(data: Raw = bundle([scan([{ bssid: mac(1) }]), scan([])]), change: (manifest: Raw, files: Raw[]) => void = () => undefined, more: ZipEntry[] = []): ZipEntry[] {
  const entries = [...bundleEntries(data).map((e, i) => (i ? { ...e, name: `scan-${i}.json` } : e)), ...more];
  const manifest = JSON.parse(String(entries[0]!.data)) as Raw;
  manifest["scan_files"] = entries.slice(1, entries.length - more.length).map((e) => e.name);
  const files: Raw[] = entries.slice(1).map((e) => ({ name: e.name, size: Buffer.byteLength(e.data), sha256: sha(e.data) }));
  manifest["files"] = files;
  change(manifest, files);
  entries[0]!.data = JSON.stringify(manifest);
  return entries;
}
const listedZip = (...args: Parameters<typeof listedEntries>): Uint8Array => new Uint8Array(buildZip(listedEntries(...args)));

describe("files (7b, D92)", () => {
  it("a right list opens, and files, producer, masked and last_heard_basis are known fields", async () => {
    const b = await open(listedZip(undefined, (m) => Object.assign(m, { producer: "glimta/0.3.0", masked: true, meta: { ...(m["meta"] as Raw), last_heard_basis: "heard" } })));
    expect([b.scans.length, b.unknownKeys, b.heardBasis]).toEqual([2, [], "heard"]);
    expect((await open(listedZip(undefined, (m) => delete m["files"]))).scans).toHaveLength(2);
  });
  it("a size or digest that differs refuses the package and names the file", async () => {
    const cases: Array<(f: Raw[]) => void> = [(f) => (f[1]!["size"] = Number(f[1]!["size"]) + 1), (f) => (f[1]!["sha256"] = "0".repeat(64)), (f) => (f[1]!["sha256"] = f[0]!["sha256"])];
    for (const spoil of cases) {
      const error = await refused(listedZip(undefined, (_, f) => spoil(f)));
      expect(error).toEqual({ code: "files", reason: "mismatch", found: "scan-2.json" });
      expect(errorText(error)).toContain("scan-2.json differs from what the file says about it");
    }
  });
  const malformed: Array<[string, (m: Raw, f: Raw[]) => void]> = [
    ["null", (m) => (m["files"] = null)],
    ["an object", (m) => (m["files"] = {})],
    ["an empty list", (m) => (m["files"] = [])],
    ["an entry that is null", (_, f) => (f[0] = null as unknown as Raw)],
    ["a file left out", (_, f) => f.pop()],
    ["a file that is not there", (_, f) => f.push({ name: "gone.json", size: 1, sha256: "0".repeat(64) })],
    ["a name twice", (_, f) => f.push({ ...f[0]! })],
    ["a name twice, in another case", (_, f) => f.push({ ...f[0]!, name: "SCAN-1.json" })],
    ["a name in another case", (_, f) => (f[0]!["name"] = "SCAN-1.json")],
    ["the manifest", (_, f) => f.push({ name: "manifest.json", size: 1, sha256: "0".repeat(64) })],
    ["a name that is a number", (_, f) => (f[0]!["name"] = 1)],
    ["a digest in upper case", (_, f) => (f[0]!["sha256"] = "AB".repeat(32))],
    ["a short digest", (_, f) => (f[0]!["sha256"] = String(f[0]!["sha256"]).slice(1))],
    ["a digest with a line end", (_, f) => (f[0]!["sha256"] = `${String(f[0]!["sha256"])}\n`)],
    ["no digest", (_, f) => delete f[0]!["sha256"]],
    ["a size as text", (_, f) => (f[0]!["size"] = String(f[0]!["size"]))],
    ["a negative size", (_, f) => (f[0]!["size"] = -1)],
    ["a fractional size", (_, f) => (f[0]!["size"] = Number(f[0]!["size"]) + 0.5)],
  ];
  for (const [name, spoil] of malformed) it(`${name}: refused as malformed`, async () => expect(await refused(listedZip(undefined, spoil))).toMatchObject({ code: "files", reason: "invalid" }));
  it("an unknown key in an entry is ignored, and a size written as 5.0 is the number 5", async () => {
    expect((await open(listedZip(undefined, (_, f) => (f[0]!["later"] = 1)))).scans).toHaveLength(2);
    const entries = listedEntries();
    entries[0]!.data = String(entries[0]!.data).replace(/"size":(\d+)/g, '"size":$1.0');
    expect((await open(new Uint8Array(buildZip(entries)))).scans).toHaveLength(2);
  });
  it("a file only files names is ignored, but its size and digest are checked; one named nowhere refuses", async () => {
    const extra: ZipEntry[] = [{ name: "extra.json", data: "not even JSON" }];
    expect((await open(listedZip(undefined, undefined, extra))).scans).toHaveLength(2);
    expect(await refused(listedZip(undefined, (_, f) => (f[2]!["sha256"] = "0".repeat(64)), extra))).toMatchObject({ reason: "mismatch", found: "extra.json" });
    expect(await refused(listedZip(undefined, (_, f) => f.pop(), extra))).toMatchObject({ code: "zip", reason: "unlisted", found: "extra.json" });
  });
  it("without SHA-256 in the browser the package is refused, not opened unchecked", async () => {
    const file = listedZip();
    vi.stubGlobal("crypto", {});
    try {
      expect(await refused(file)).toEqual({ code: "files", reason: "browser" });
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it("the single JSON form has no other files: an empty list is fine, one that names a file is not", async () => {
    expect(snapshot({ ...bundle([scan([])]), files: [] }).scans).toHaveLength(1);
    for (const files of [null, [{ name: "scan-1.json", size: 1, sha256: "0".repeat(64) }]]) expect(await refusal(() => snapshot({ ...bundle([scan([])]), files }))).toMatchObject({ code: "files", reason: "invalid" });
  });
  it("the kind is looked at before the list", async () => {
    expect((await refused(listedZip(undefined, (m) => Object.assign(m, { kind: "collection", files: 5 })))).code).toBe("other_kind");
  });
  it("producer decides nothing, whatever it holds", () => {
    for (const producer of ["glimta/9", "x".repeat(300), null, 5, { a: 1 }]) expect(snapshotNoteItems(snapshot(bundle([scan([])], {}, { producer })), summarise(snapshot(bundle([scan([])])))).join(" ")).not.toContain("producer");
  });
});

describe("the zip container (7a, 7b, D91)", () => {
  const plain = (options = {}): Uint8Array => new Uint8Array(buildZip(bundleEntries(bundle([scan([{ bssid: mac(1) }])]), options)));
  const view = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const corrupt = { code: "zip", reason: "corrupt" };
  /** The last entry's local header, from the directory. */
  const local = (b: Uint8Array): number => {
    const v = view(b);
    const cd = v.getUint32(b.length - 6, true);
    return v.getUint32(cd + 46 + v.getUint16(cd + 28, true) + 42, true);
  };
  it("a local header that disagrees in name, method, checksum or a size is refused", async () => {
    await open(plain());
    for (const [at, what] of [[30, "name"], [8, "method"], [14, "crc"], [18, "compressed size"], [22, "size"], [26, "name length"]] as const) {
      const b = plain();
      const o = local(b) + at;
      b[o] = b[o]! ^ 1;
      expect(await refused(b), what).toMatchObject(corrupt);
    }
    // Zeros are a disagreement without bit 3.
    for (const at of [14, 18, 22]) {
      const b = plain();
      view(b).setUint32(local(b) + at, 0, true);
      expect(await refused(b)).toMatchObject(corrupt);
    }
  });
  it("dates, flags and extra fields are not compared", async () => {
    const b = plain({ extra: [0x55, 0x54, 1, 0, 0] });
    const v = view(b);
    v.setUint16(local(b) + 10, 1234, true);
    v.setUint16(local(b) + 6, 0x0800, true);
    b[local(b) + 30 + v.getUint16(local(b) + 26, true) + 4] = 9;
    expect((await open(b)).scans).toHaveLength(1);
  });
  /** Where the last entry's data descriptor starts: 16 bytes before the directory. */
  const descriptor = (b: Uint8Array): number => view(b).getUint32(b.length - 6, true) - 16;
  it("with bit 3 zeros or the right values stand in the local header; the descriptor is compared", async () => {
    await open(plain({ descriptor: true }));
    const filled = plain({ descriptor: true });
    for (let i = 0; i < 12; i++) filled[local(filled) + 14 + i] = filled[descriptor(filled) + 4 + i]!;
    await open(filled);
    const wrong = plain({ descriptor: true });
    view(wrong).setUint32(local(wrong) + 22, 7, true);
    expect(await refused(wrong)).toMatchObject(corrupt);
    for (const at of [4, 8, 12]) {
      const b = plain({ descriptor: true });
      const o = descriptor(b) + at;
      b[o] = b[o]! ^ 1;
      expect(await refused(b), `descriptor ${at}`).toMatchObject(corrupt);
    }
  });
  /** `b` with `cut` bytes at `at` replaced by `put`, before the directory; the end record follows. */
  const splice = (b: Uint8Array, at: number, cut: number, put: number[]): Uint8Array => {
    const out = new Uint8Array([...b.subarray(0, at), ...put, ...b.subarray(at + cut)]);
    view(out).setUint32(out.length - 6, view(b).getUint32(b.length - 6, true) + put.length - cut, true);
    return out;
  };
  it("a descriptor without its signature is read too; a missing one is refused", async () => {
    const b = plain({ descriptor: true });
    expect((await open(splice(b, descriptor(b), 4, []))).scans).toHaveLength(1);
    expect(await refused(splice(b, descriptor(b), 16, []))).toMatchObject(corrupt);
  });
  it("bytes between the directory and its end record, and a zip in parts, are refused", async () => {
    const b = plain();
    const eocd = b.length - 22;
    expect(await refused(new Uint8Array([...b.subarray(0, eocd), 0, ...b.subarray(eocd)]))).toMatchObject(corrupt);
    // The directory's stated size covers the extra byte: it still is no entry.
    const grown = new Uint8Array([...b.subarray(0, eocd), 0, ...b.subarray(eocd)]);
    view(grown).setUint32(eocd + 1 + 12, view(grown).getUint32(eocd + 1 + 12, true) + 1, true);
    expect(await refused(grown)).toMatchObject(corrupt);
    for (const at of [4, 6]) {
      const parts = plain();
      view(parts).setUint16(eocd + at, 1, true);
      expect(await refused(parts)).toMatchObject(corrupt);
    }
  });
  it("another archive is known by its first bytes, an empty one too, not by its name", async () => {
    for (const head of [[3, 4], [5, 6]]) {
      const entries = bundleEntries(bundle([scan([])]));
      entries[1]!.data = Buffer.from([0x50, 0x4b, ...head, 0, 0]);
      expect(await refused(new Uint8Array(buildZip(entries)))).toMatchObject({ code: "zip", reason: "nested" });
    }
    const named = bundleEntries(bundle([scan([])]));
    named[1]!.name = "inner.zip";
    expect(await refused(new Uint8Array(buildZip(named)))).toMatchObject({ code: "zip", reason: "bad_name" });
  });
});

describe("masked packages (7b, D93, D94)", () => {
  const nets = (...list: Raw[]): Raw => scan(list);
  const state = (value: unknown, ...scans: unknown[]) => snapshot(bundle(scans, {}, { masked: value })).masked;
  it("called masked only for true with every address of the made-up form, in any letter case", () => {
    const good = nets({ bssid: madeUp(1), mld_address: madeUp(2).toUpperCase() }, { bssid: madeUp(3).toUpperCase() }, { bssid: madeUp(4), mld_address: null });
    expect(state(true, good)).toBe("yes");
    expect(state(true, nets())).toBe("yes");
    for (const value of [false, "true", 1, null, [], {}]) expect(state(value, good), JSON.stringify(value)).toBeUndefined();
    expect(snapshot(bundle([good])).masked).toBeUndefined();
  });
  it("one other address makes it doubtful: a bssid, an MLD address, and a value that is no address", () => {
    const good = nets({ bssid: madeUp(1) });
    for (const other of [{ bssid: mac(1) }, { bssid: "02:4d:4c:00:00:01" }, { bssid: madeUp(1), mld_address: mac(1) }, { bssid: madeUp(1), mld_address: "aa-bb" }, { bssid: madeUp(1), mld_address: 5 }, { bssid: madeUp(1), mld_address: "", not_applicable_fields: ["mld_address"] }])
      expect(state(true, good, nets(other)), JSON.stringify(other)).toBe("doubtful");
  });
  it("skipped scans are not looked at; masked inside meta or a scan is no claim", () => {
    expect(state(true, nets({ bssid: madeUp(1) }), { ...nets({ bssid: mac(1) }), schema_version: 4 })).toBe("yes");
    const b = snapshot(bundle([scan([{ bssid: madeUp(1) }], { masked: true })], { masked: true }));
    expect(b.masked).toBeUndefined();
    expect(b.scans[0]!.ok && b.scans[0]!.record.unknownKeys).toEqual(["masked"]);
  });

  const named = (bssid: number, ssid: string | null, extra: Raw = {}): Raw => ({ bssid: madeUp(bssid), ssid, hidden: false, ...extra });
  const tokens = (b: SnapshotBundle, keep: boolean): string[][] => {
    const m = createMasker(keep);
    m.seedBundle(b);
    return [[b.site, b.area].flatMap((p) => (p ? [m.area(p.name)] : [])), ...b.scans.map((s) => (s.ok ? s.record.networks.map((n) => m.network(n)!) : []))];
  };
  it("the report keeps the file's own numbers; every other name gets one no kept name uses, also from a later scan", () => {
    const b = snapshot(bundle([nets(named(1, "network_3"), named(2, null, { hidden: true }), named(3, "Quay"), named(4, "network_1")), nets(named(5, null), named(6, "network_4"), named(3, "Quay"))], { site: { id: "s", name: "site_1" }, area: { id: "a", name: "area_1" } }));
    expect(tokens(b, true)).toEqual([["site_1", "area_1"], ["network_3", "network_2", "network_5", "network_1"], ["network_6", "network_4", "network_5"]]);
  });
  it("only the exact form is kept", () => {
    const odd = ["network_0", "network_01", "Network_2", "network_2 ", "network_9007199254740993", "network_", "network_2\n", "ap_2"];
    const b = snapshot(bundle([nets(...odd.map((ssid, i) => named(i + 1, ssid)), named(20, "network_2"))], { site: { id: "s", name: "site_01" }, area: { id: "a", name: "area_1" } }));
    expect(tokens(b, true)).toEqual([["area_2", "area_1"], ["network_1", "network_3", "network_4", "network_5", "network_6", "network_7", "network_8", "network_9", "network_2"]]);
  });
  it("a hidden network's name is not kept, and a place called network_1 is a name like any other", () => {
    const b = snapshot(bundle([nets(named(1, "network_7", { hidden: true }))], { site: { id: "s", name: "network_1" } }));
    expect(tokens(b, true)).toEqual([["area_1"], ["network_1"]]);
  });
  it("without the package's word such names are masked like any others", () => {
    const b = snapshot(bundle([nets(named(1, "network_3"), named(2, "network_1"))], { site: { id: "s", name: "site_4" } }));
    expect(tokens(b, false)).toEqual([["area_1"], ["network_1", "network_2"]]);
  });
});

describe("security without a label to compare (5.3c, D95)", () => {
  it("names the whole group and is told apart from no own network", () => {
    const own = (extra: Raw): Raw => ({ bssid: mac(1), ssid: "own", hidden: false, associated: true, ...extra });
    const r = readScanData(scan([own({ security: 5 }), { ...own({}), bssid: mac(2), associated: false }]));
    expect(securityConsistency(r)).toMatchObject({ result: "unknown", reason: "no_label", group: { length: 2 } });
    expect(securityConsistency(readScanData(scan([own({ associated: false })])))).toEqual({ result: "unknown", reason: "no_own_network" });
  });
});

describe("the example packages of rev 17", () => {
  const example = (name: string): Promise<SnapshotBundle> => open(new Uint8Array(readFileSync(resolve(ROOT, "fixtures/handoff/linux/rev17", name))));
  it("the snapshot opens as a zip and as one file, with the same networks and figures", async () => {
    const [zip, single] = [await example("2-snapshot.zip"), await example("3-snapshot-single.json")];
    for (const b of [zip, single]) {
      const s = summarise(b);
      expect([b.scans.length, b.warmupScans, s.invalid, s.times, b.masked, b.unknownKeys]).toEqual([11, 1, 0, "heard", undefined, []]);
    }
    const figures = (b: SnapshotBundle) => summarise(b).stats.map((st) => [st.bssid, st.freshScans, st.min, st.mean, st.max]);
    expect(figures(single)).toEqual(figures(zip));
  });
  it("the masked one is called masked and its report keeps its names", async () => {
    const b = await example("5-snapshot-masked.zip");
    expect(b.masked).toBe("yes");
    const m = createMasker(true);
    m.seedBundle(b);
    expect([m.area(b.site.name), m.area(b.area!.name)]).toEqual(["site_1", "area_1"]);
    for (const s of b.scans) if (s.ok) for (const n of s.record.networks) if (n.ssid.kind === "value") expect(m.network(n)).toBe(n.ssid.value);
  });
  it("the walk test is refused by its name (D97)", async () => {
    const error = await refusal(() => example("4-walktest.zip"));
    expect(error).toEqual({ code: "other_kind", reason: "walktest" });
    expect(errorText(error)).toContain("This file holds a walk test.");
  });
});
