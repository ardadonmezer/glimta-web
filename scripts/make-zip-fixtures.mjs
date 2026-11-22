// Builds the zip test fixtures (Phase 2a addendum Z7) from the synthetic
// handoff bundles in fixtures/handoff/linux/: each bundle's `scans` become
// entries, the rest becomes manifest.json with `scan_files` (contract 7a).
// The tests build them in memory; `node scripts/make-zip-fixtures.mjs <dir>`
// writes them out for a look. Deterministic: fixed timestamps, zlib level 9.
import { deflateRawSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const bundle = (name) => JSON.parse(readFileSync(resolve(ROOT, "fixtures/handoff/linux", name), "utf8"));

let crcTable;
function crc32(data) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (const b of data) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * A zip from entries [{ name, data, method?, descriptor?, utf8?, extra?, encrypted?, zip64? }].
 * method: 8 (deflate, default) or 0 (stored). descriptor: bit 3, sizes after the data.
 * utf8: bit 11. extra: bytes added to the local and central headers. zip64: a ZIP64 extra field.
 */
export function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data);
    const method = e.method ?? 8;
    const body = method === 8 ? deflateRawSync(data, { level: 9 }) : data;
    const crc = crc32(data);
    const flags = (e.encrypted ? 0x0001 : 0) | (e.descriptor ? 0x0008 : 0) | (e.utf8 ? 0x0800 : 0);
    const name = Buffer.from(e.name, e.utf8 ? "utf8" : "latin1");
    let extra = e.extra ? Buffer.from(e.extra) : Buffer.alloc(0);
    if (e.zip64) {
      const z = Buffer.alloc(20);
      z.writeUInt16LE(0x0001, 0);
      z.writeUInt16LE(16, 2);
      z.writeBigUInt64LE(BigInt(data.length), 4);
      z.writeBigUInt64LE(BigInt(body.length), 12);
      extra = Buffer.concat([extra, z]);
    }
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10); // 00:00
    local.writeUInt16LE(0x21, 12); // 1980-01-01
    local.writeUInt32LE(e.descriptor ? 0 : crc, 14);
    local.writeUInt32LE(e.descriptor ? 0 : body.length, 18);
    local.writeUInt32LE(e.descriptor ? 0 : data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(extra.length, 28);
    const parts = [local, name, extra, body];
    if (e.descriptor) {
      const d = Buffer.alloc(16);
      d.writeUInt32LE(0x08074b50, 0);
      d.writeUInt32LE(crc, 4);
      d.writeUInt32LE(body.length, 8);
      d.writeUInt32LE(data.length, 12);
      parts.push(d);
    }
    const localBytes = Buffer.concat(parts);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(extra.length, 30);
    central.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([central, name, extra]));
    locals.push(localBytes);
    offset += localBytes.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

const json = (v) => JSON.stringify(v, null, 2) + "\n";
const stamp = (iso) => iso.replace(/[-:]/g, "").replace("+0000", "Z");

/** A section 7 bundle as 7a entries: manifest.json first, then one entry per scan. */
export function bundleEntries(b, options = {}) {
  const { scans, ...rest } = b;
  const names = scans.map((s, i) => `scan-${String(i + 1).padStart(2, "0")}-${stamp(s.scanned_at ?? "unknown")}.json`);
  return [
    { name: "manifest.json", data: json({ ...rest, scan_files: names }), ...options },
    ...scans.map((s, i) => ({ name: names[i], data: json(s), ...options })),
  ];
}

/** The 9-byte extra field a phone writes (extended timestamp, 0x5455). */
const PHONE_EXTRA = Buffer.from([0x55, 0x54, 0x05, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00]);
const MiB = 1024 * 1024;

/** Every fixture: name -> bytes. Built on demand; the big ones are kilobytes on disk. */
export function zipFixtures() {
  const snapshot = bundle("contract-snapshot.json");
  const entries = (opts) => bundleEntries(snapshot, opts);
  const out = {};
  out["valid-deflate.zip"] = buildZip(entries());
  out["valid-stored.zip"] = buildZip(entries({ method: 0 }));
  out["valid-descriptor-utf8.zip"] = buildZip(entries({ descriptor: true, utf8: true }));
  out["valid-extra-field.zip"] = buildZip(entries({ descriptor: true, utf8: true, extra: PHONE_EXTRA }));
  out["valid-one-scan.zip"] = buildZip(bundleEntries(bundle("contract-snapshot-one-scan.json")));
  out["valid-no-area.zip"] = buildZip(bundleEntries(bundle("contract-snapshot-no-area.json")));
  out["one-invalid-scan.zip"] = buildZip(bundleEntries(bundle("edge-snapshot-bad-scan.json")));
  {
    const e = entries();
    for (const x of e.slice(1)) x.data = json({ schema_version: 3 });
    out["all-invalid.zip"] = buildZip(e);
  }
  out["no-manifest.zip"] = buildZip(entries().slice(1));
  {
    const e = entries();
    e[0].data = "{ not json";
    out["bad-manifest.zip"] = buildZip(e);
  }
  {
    const e = entries();
    const m = JSON.parse(e[0].data);
    delete m.meta.site;
    e[0].data = json(m);
    out["manifest-no-site.zip"] = buildZip(e);
  }
  out["unlisted-entry.zip"] = buildZip([...entries(), { name: "notes.json", data: "{}" }]);
  out["missing-entry.zip"] = buildZip(entries().slice(0, -1));
  out["directory-entry.zip"] = buildZip([{ name: "scans/", data: "", method: 0 }, ...entries()]);
  // R6: entry names - printable ASCII, .json, no separators, no leading dot, <= 100, unique ignoring case.
  const renamed = (name) => {
    const e = entries();
    const m = JSON.parse(e[0].data);
    m.scan_files[0] = name;
    e[0].data = json(m);
    e[1] = { ...e[1], name };
    return buildZip(e);
  };
  out["name-not-json.zip"] = renamed("scan-01.txt");
  out["name-leading-dot.zip"] = renamed(".scan-01.json");
  out["name-too-long.zip"] = renamed("s".repeat(96) + ".json");
  out["name-not-ascii.zip"] = (() => {
    const e = entries();
    const m = JSON.parse(e[0].data);
    m.scan_files[0] = "skann-\u00e5.json";
    e[0].data = json(m);
    e[1] = { ...e[1], name: "skann-\u00e5.json", utf8: true };
    return buildZip(e);
  })();
  out["name-case-duplicate.zip"] = (() => {
    const e = entries();
    const m = JSON.parse(e[0].data);
    m.scan_files[1] = m.scan_files[0].toUpperCase().replace(".JSON", ".json");
    e[0].data = json(m);
    e[2] = { ...e[2], name: m.scan_files[1] };
    return buildZip(e);
  })();
  out["name-manifest-listed.zip"] = (() => {
    const e = entries();
    const m = JSON.parse(e[0].data);
    m.scan_files.push("MANIFEST.json");
    e[0].data = json(m);
    return buildZip([...e, { name: "MANIFEST.json", data: e[1].data }]);
  })();
  {
    const e = entries();
    const m = JSON.parse(e[0].data);
    m.scans = [];
    e[0].data = json(m);
    out["manifest-with-scans.zip"] = buildZip(e);
  }
  out["not-root.zip"] = buildZip(entries().map((e, i) => (i === 1 ? { ...e, name: `scans/${e.name}` } : e)));
  out["nested-zip.zip"] = (() => {
    const e = entries();
    const inner = buildZip(entries());
    e[1] = { ...e[1], data: inner };
    return buildZip(e);
  })();
  out["encrypted.zip"] = buildZip(entries().map((e, i) => (i === 1 ? { ...e, encrypted: true } : e)));
  out["zip64.zip"] = buildZip(entries().map((e, i) => (i === 1 ? { ...e, zip64: true } : e)));
  {
    const e = entries();
    const scan = JSON.parse(e[1].data);
    const many = [];
    for (let i = 0; i < 512; i++) many.push({ name: `scan-${String(i + 1).padStart(3, "0")}.json`, data: json(scan) });
    const m = JSON.parse(e[0].data);
    m.scan_files = many.map((x) => x.name);
    m.meta.warmup_scans = 0;
    out["too-many-entries.zip"] = buildZip([{ name: "manifest.json", data: json(m) }, ...many]);
  }
  {
    // One entry of just over 8 MiB: a scan record padded with whitespace (valid JSON, highly compressible).
    const e = entries();
    e[1].data = Buffer.concat([Buffer.from(e[1].data.trimEnd()), Buffer.alloc(8 * MiB + 1, 0x20), Buffer.from("\n")]);
    out["entry-too-large.zip"] = buildZip(e);
  }
  {
    // Nine entries of 7.5 MiB each: every one within its own limit, together past 64 MiB.
    const scan = JSON.parse(entries()[1].data);
    const big = Buffer.concat([Buffer.from(JSON.stringify(scan)), Buffer.alloc(7.5 * MiB, 0x20)]);
    const files = Array.from({ length: 9 }, (_, i) => ({ name: `scan-${i + 1}.json`, data: big }));
    const m = JSON.parse(entries()[0].data);
    m.scan_files = files.map((f) => f.name);
    m.meta.warmup_scans = 0;
    out["total-too-large.zip"] = buildZip([{ name: "manifest.json", data: json(m) }, ...files]);
  }
  {
    const e = entries();
    const m = JSON.parse(e[0].data);
    m.bundle_version = 2;
    e[0].data = json(m);
    out["newer-bundle-version.zip"] = buildZip(e);
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = resolve(process.argv[2] ?? "zip-fixtures");
  mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of Object.entries(zipFixtures())) {
    writeFileSync(resolve(dir, name), bytes);
    console.log(`${name}\t${bytes.length} bytes`);
  }
}
