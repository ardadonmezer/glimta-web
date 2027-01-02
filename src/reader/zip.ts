/**
 * A snapshot split into files (contract section 7a; Phase 2a addendum Z1-Z6;
 * docs/DECISIONS.md, D36): a zip with a root `manifest.json` (the section 7
 * object with `scan_files`, the entry names in the order received, instead of
 * `scans`) and one complete section 3 record per listed entry.
 *
 * Read here without a library: the central directory is parsed by hand and
 * deflate data is inflated with the browser's DecompressionStream
 * ('deflate-raw'). Sizes in the archive are read but never trusted for the
 * limits: every entry is counted on its real output while it inflates, and
 * the read stops as soon as a limit is passed.
 */
import { ScanReadError, type ReadErrorCode } from "./types";

export const ZIP_MAX_ENTRIES = 512;
export const ZIP_MAX_ENTRY_BYTES = 8 * 1024 * 1024;
export const ZIP_MAX_TOTAL_BYTES = 64 * 1024 * 1024;
export const MANIFEST = "manifest.json";

/** Z2: a zip is told by its local-header signature, never by name or MIME type. */
export function isZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

export type ZipReason =
  | "browser"
  | "corrupt"
  | "zip64"
  | "encrypted"
  | "method"
  | "directory"
  | "not_root"
  | "nested"
  | "duplicate"
  | "too_many_entries"
  | "entry_too_large"
  | "total_too_large"
  | "manifest_missing"
  | "manifest_invalid"
  | "unlisted"
  | "missing_entry"
  | "bad_name";

function fail(reason: ZipReason, found?: string, problems?: string[]): never {
  const code: ReadErrorCode = "zip";
  throw new ScanReadError({ code, reason, ...(found === undefined ? {} : { found }), ...(problems ? { problems } : {}) });
}

interface Entry {
  name: string;
  rawName: Uint8Array;
  flags: number;
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;

/** The entry name: UTF-8 when bit 11 is set; otherwise bytes above 0x7f are read as Latin-1 (names are only compared). */
function entryName(bytes: Uint8Array, utf8: boolean): string {
  if (utf8) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      fail("corrupt", "name");
    }
  }
  return String.fromCharCode(...bytes);
}

/**
 * Section 7a entry names (addendum 3, R6): printable ASCII, ending in .json,
 * no "/" or "\\", not starting with ".", at most 100 characters;
 * "manifest.json" is reserved for the manifest. Undefined when the name is valid.
 */
export function entryNameProblem(name: string): string | undefined {
  if (!/^[\x20-\x7e]*$/.test(name)) return "not printable ASCII";
  if (!name.toLowerCase().endsWith(".json")) return "does not end in .json";
  if (name.includes("/") || name.includes("\\")) return "holds / or \\";
  if (name.startsWith(".")) return "starts with .";
  if (name.length > 100) return "longer than 100 characters";
  if (name.toLowerCase() === MANIFEST) return "manifest.json is reserved";
  return undefined;
}

/** The central directory, with every container rule of Z3 applied. */
export function listEntries(bytes: Uint8Array): { entries: Entry[]; cdOffset: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number): number => view.getUint16(o, true);
  const u32 = (o: number): number => view.getUint32(o, true);
  // End of central directory: the last signature within the 64 KiB comment window.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (u32(i) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) fail("corrupt", "end of central directory");
  if (eocd >= 20 && u32(eocd - 20) === SIG_ZIP64_LOCATOR) fail("zip64");
  const disk = u16(eocd + 4);
  const cdDisk = u16(eocd + 6);
  const countDisk = u16(eocd + 8);
  const count = u16(eocd + 10);
  const cdSize = u32(eocd + 12);
  const cdOffset = u32(eocd + 16);
  if (count === 0xffff || countDisk === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) fail("zip64");
  if (disk !== 0 || cdDisk !== 0 || countDisk !== count) fail("corrupt", "multi-disk");
  if (count > ZIP_MAX_ENTRIES) fail("too_many_entries", String(count));
  if (cdOffset + cdSize > eocd) fail("corrupt", "central directory");

  const entries: Entry[] = [];
  const names = new Set<string>();
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > eocd || u32(p) !== SIG_CENTRAL) fail("corrupt", "central directory");
    const flags = u16(p + 8);
    const method = u16(p + 10);
    const crc = u32(p + 16);
    const compressedSize = u32(p + 20);
    const size = u32(p + 24);
    const nameLen = u16(p + 28);
    const extraLen = u16(p + 30);
    const commentLen = u16(p + 32);
    const localOffset = u32(p + 42);
    if (p + 46 + nameLen + extraLen + commentLen > eocd) fail("corrupt", "central directory");
    const rawName = bytes.subarray(p + 46, p + 46 + nameLen);
    const name = entryName(rawName, (flags & 0x0800) !== 0);
    // Extra fields are ignored, except that a ZIP64 one (id 0x0001) means ZIP64.
    for (let e = p + 46 + nameLen; e + 4 <= p + 46 + nameLen + extraLen; ) {
      if (u16(e) === 0x0001) fail("zip64", name);
      e += 4 + u16(e + 2);
    }
    if (compressedSize === 0xffffffff || size === 0xffffffff || localOffset === 0xffffffff) fail("zip64", name);
    if (flags & 0x0001) fail("encrypted", name);
    if (name.endsWith("/") || name.endsWith("\\")) fail("directory", name);
    if (name.includes("/") || name.includes("\\")) fail("not_root", name);
    if (method !== 0 && method !== 8) fail("method", name);
    if (name !== MANIFEST) {
      const why = entryNameProblem(name);
      if (why) throw new ScanReadError({ code: "zip", reason: "bad_name", found: name, problems: [why] });
    }
    if (names.has(name.toLowerCase())) fail("duplicate", name);
    names.add(name.toLowerCase());
    entries.push({ name, rawName, flags, method, crc, compressedSize, size, localOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  // 7b: nothing lies between the directory and its end record.
  if (p !== eocd || cdOffset + cdSize !== eocd) fail("corrupt", "central directory");
  return { entries, cdOffset };
}

let crcTable: Uint32Array | undefined;
function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = crcTable[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Counts real output bytes against both limits while inflating. */
class Budget {
  total = 0;
  take(name: string, entryBytes: number, chunk: number): void {
    this.total += chunk;
    if (entryBytes > ZIP_MAX_ENTRY_BYTES) fail("entry_too_large", name);
    if (this.total > ZIP_MAX_TOTAL_BYTES) fail("total_too_large", name);
  }
}

/** Compressed input is fed in slices this size; deflate expands at most ~1032:1, so one slice yields at most ~4 MiB. */
const SLICE = 4 * 1024;

async function inflate(entry: Entry, data: Uint8Array, budget: Budget): Promise<Uint8Array> {
  if (entry.method === 0) {
    budget.take(entry.name, data.length, data.length);
    return data;
  }
  if (typeof DecompressionStream === "undefined") fail("browser");
  let stream: DecompressionStream;
  try {
    stream = new DecompressionStream("deflate-raw");
  } catch {
    fail("browser");
  }
  // Feed small slices and respect backpressure, so the stream inflates only
  // about as far as the reader has read: a limit stops the work, not just the result.
  const writer = stream.writable.getWriter();
  let stopped = false;
  const feeding = (async () => {
    try {
      for (let off = 0; off < data.length && !stopped; off += SLICE) {
        await writer.ready;
        if (stopped) break;
        await writer.write(data.slice(off, off + SLICE));
      }
      if (!stopped) await writer.close();
    } catch {
      /* the read side reports the error */
    }
  })();
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      budget.take(entry.name, length, value.length);
      chunks.push(value);
    }
  } catch (err) {
    stopped = true;
    void reader.cancel().catch(() => undefined);
    void writer.abort().catch(() => undefined);
    if (err instanceof ScanReadError) throw err;
    fail("corrupt", entry.name);
  }
  await feeding;
  const out = new Uint8Array(length);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

const SIG_DESCRIPTOR = 0x08074b50;

/**
 * Where each entry's data lies (D82). The bytes of every entry - local header,
 * name, extra field, data, data descriptor - end before the central directory
 * and overlap no other entry's, so no byte is unpacked twice. Each local header
 * says the same as the directory (7b, D91).
 */
function dataRanges(bytes: Uint8Array, entries: Entry[], cdOffset: number): Array<{ start: number; end: number }> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ranges = entries.map((entry) => {
    const at = entry.localOffset;
    if (at + 30 > bytes.length || view.getUint32(at, true) !== SIG_LOCAL) fail("corrupt", entry.name);
    if (view.getUint16(at + 6, true) & 0x0001) fail("encrypted", entry.name);
    const start = at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
    const end = start + entry.compressedSize;
    if (end > cdOffset) fail("corrupt", entry.name);
    const sums = [entry.crc, entry.compressedSize, entry.size];
    const same = (from: number, zeroToo = false): boolean => sums.every((sum, i) => view.getUint32(from + 4 * i, true) === sum || (zeroToo && view.getUint32(from + 4 * i, true) === 0));
    const described = (view.getUint16(at + 6, true) & 0x0008) !== 0;
    const nameAt = bytes.subarray(at + 30, at + 30 + view.getUint16(at + 26, true));
    const sameName = nameAt.length === entry.rawName.length && nameAt.every((b, i) => b === entry.rawName[i]);
    if (!sameName || view.getUint16(at + 8, true) !== entry.method || !same(at + 14, described)) fail("corrupt", entry.name);
    if (!described) return { name: entry.name, at, start, end, stop: end };
    // The descriptor follows the data, with or without its signature.
    for (const head of [4, 0]) if (end + head + 12 <= cdOffset && (head === 0 || view.getUint32(end, true) === SIG_DESCRIPTOR) && same(end + head)) return { name: entry.name, at, start, end, stop: end + head + 12 };
    return fail("corrupt", entry.name);
  });
  const inOrder = [...ranges].sort((a, b) => a.at - b.at);
  for (let i = 1; i < inOrder.length; i++) if (inOrder[i]!.at < inOrder[i - 1]!.stop) fail("corrupt", inOrder[i]!.name);
  return ranges;
}

/** Every entry's bytes, by name: local headers checked, data inflated under the limits, CRC-32 compared. */
export async function readEntries(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const { entries, cdOffset } = listEntries(bytes);
  const budget = new Budget();
  const out = new Map<string, Uint8Array>();
  // Declared sizes are never trusted for the limits, but one that already
  // says too much refuses the file before anything is inflated.
  let declared = 0;
  for (const entry of entries) {
    if (entry.size > ZIP_MAX_ENTRY_BYTES) fail("entry_too_large", entry.name);
    declared += entry.size;
    if (declared > ZIP_MAX_TOTAL_BYTES) fail("total_too_large", entry.name);
  }
  const ranges = dataRanges(bytes, entries, cdOffset);
  for (const [i, entry] of entries.entries()) {
    const { start, end } = ranges[i]!;
    const data = await inflate(entry, bytes.subarray(start, end), budget);
    if (data.length !== entry.size || crc32(data) !== entry.crc) fail("corrupt", entry.name);
    // 7b: another archive is known by its first bytes, whatever the entry is called.
    if (isZip(data) || (data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x05 && data[3] === 0x06)) fail("nested", entry.name);
    out.set(entry.name, data);
  }
  return out;
}
