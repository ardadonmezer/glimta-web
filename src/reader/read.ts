/**
 * Reading a Glimta file: size gate, JSON, then either one scan record
 * (contract section 3) or a snapshot bundle (section 7). For a scan record:
 * version gate, upgrade chain, shape check, then the typed record with the
 * no-value rules of section 4 applied field by field (docs/DECISIONS.md,
 * D23, D27, D70, D72). The contract is schema/shared-export-schema-v1-draft.md.
 *
 * Errors carry codes, not sentences; the wording lives in the locale file.
 */
import {
  AKM_SUITES,
  BANDS,
  CENTER_SOURCES,
  CHANNEL_SOURCES,
  CIPHER_SUITES,
  GENERATION_IE,
  GENERATION_IGNORED,
  GROUP_CIPHERS,
  MFP,
  PLATFORMS,
  SECURITY_LABELS,
  VENDOR_BASIS,
  coded,
  sourceOf,
  type Coded,
} from "./enums";
import { MANIFEST, entryNameProblem, isZip, readEntries } from "./zip";
import { NUMERIC_FIELDS, OBSERVATION_FIELDS, isUnusable } from "./ranges";
import { BSSID_RE } from "../vendor/mac";
import { ScanReadError, type BundleScan, type Field, type NetworkRecord, type ReadError, type ScanDocument, type ScanRecord, type SnapshotBundle } from "./types";

/** The schema version this reader is written against. */
export const CURRENT_SCHEMA = 3;
/** The oldest version with a known shape. 1 and 2 were never released. */
export const MIN_SUPPORTED_SCHEMA = 3;
/** The snapshot bundle version this reader knows (section 7). */
export const BUNDLE_VERSION = 1;
/** 25 MB. A scan file is kilobytes; anything near this is not one. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

type Raw = Record<string, unknown>;

/**
 * The upgrade chain. Each step takes (version, record) and returns
 * (version + 1, record), inventing nothing: a field the older version did not
 * carry becomes absent, never a default. Empty while MIN == CURRENT.
 */
const UPGRADERS: Array<(version: number, record: Raw) => [number, Raw]> = [];

const isInt = (v: unknown): v is number => Number.isInteger(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isStrList = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
const isObj = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
/** Whole bytes in hex, in either case (3.3, D72). */
const isHex = (v: unknown): v is string => isStr(v) && /^(?:[0-9a-f]{2})+$/i.test(v);
/** Six pairs of hex digits with colons, in either case (D70, D72). */
const isAddress = (v: unknown): v is string => isStr(v) && BSSID_RE.test(v);
const BASIS_PARTS = ["ie", "ignored"] as const;
/** Whether a part of generation_basis holds something that is neither a code nor null. */
const basisPartWrong = (basis: Raw, part: string): boolean => Object.hasOwn(basis, part) && basis[part] !== null && !isStr(basis[part]);
/** An object with nothing wrong in it, or at least one code to read: its parts are read one by one. */
const isBasis = (v: unknown): boolean => isObj(v) && (BASIS_PARTS.some((p) => isStr(v[p])) || !BASIS_PARTS.some((p) => basisPartWrong(v, p)));

// Type predicates per key, for values other than null. Only a required field
// of the wrong type refuses the file; an optional one is unknown (D70), as an
// unusable number is (3.6, ranges.ts).
const TOP_REQUIRED: Record<string, (v: unknown) => boolean> = {
  scanned_at: isStr,
  source_platform: isStr,
  networks: Array.isArray,
};
const TOP_OPTIONAL: Record<string, (v: unknown) => boolean> = {
  interface: isStr,
  source: isStr,
  not_available_fields: isStrList,
  not_applicable_fields: isStrList,
};
const NET_OPTIONAL: Record<string, (v: unknown) => boolean> = {
  ssid: isStr,
  ssid_hex: isHex,
  hidden: isBool,
  band: isStr,
  channel_source: isStr,
  center_source: isStr,
  encrypted: isBool,
  security: isStr,
  generation_basis: isBasis,
  associated: isBool,
  vendor: isStr,
  vendor_basis: isStr,
  mfp: isStr,
  group_cipher: isStr,
  pairwise_ciphers: isStrList,
  akm_suites: isStrList,
  wps: isBool,
  rm_neighbor_report: isBool,
  bss_transition: isBool,
  ft: isBool,
  mld_address: isAddress,
  not_applicable_fields: isStrList,
};
/** D70: of the wrong type, these read as if the key were absent - no claim, never false. */
const ABSENT_IF_WRONG: readonly string[] = ["encrypted", "associated", "wps", "ft", "bss_transition", "rm_neighbor_report"];
const LISTS = ["not_available_fields", "not_applicable_fields"] as const;
const TOP_KNOWN = new Set(["schema_version", ...Object.keys(TOP_REQUIRED), ...Object.keys(TOP_OPTIONAL)]);
const NET_KNOWN = new Set(["bssid", ...Object.keys(NET_OPTIONAL), ...Object.keys(NUMERIC_FIELDS), ...OBSERVATION_FIELDS]);
/** Section 4.3: the fields whose not_applicable claim needs the record's own evidence. */
const MLD_FIELDS = ["mld_address", "mlo_link_id"];

const show = (v: unknown): string => {
  const text = JSON.stringify(v) ?? String(v);
  return text.length > 60 ? text.slice(0, 57) + "..." : text;
};

/** Throw `too_large` for a file over the limit; the check runs before reading. */
export function checkSize(bytes: number): void {
  if (bytes > MAX_FILE_BYTES) throw new ScanReadError({ code: "too_large" });
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ScanReadError({ code: "not_json" });
  }
}

/** The version gate and the (empty) upgrade chain, in memory. */
function upgrade(data: unknown): { record: Raw; original: number } {
  if (!isObj(data)) throw new ScanReadError({ code: "not_object" });
  const version = data["schema_version"];
  // The record of a Windows or Linux snapshot folder has a schema_version of its own; "too old" would be untrue (D73).
  if (isStr(data["snapshot_id"]) && !("networks" in data)) throw new ScanReadError({ code: "snapshot_meta" });
  if (!isInt(version)) throw new ScanReadError({ code: "schema_missing" });
  if (version < MIN_SUPPORTED_SCHEMA) throw new ScanReadError({ code: "schema_too_old", version });
  if (version > CURRENT_SCHEMA) throw new ScanReadError({ code: "schema_too_new", version });
  let record: Raw = { ...data };
  let step = version;
  for (const upgrader of UPGRADERS) [step, record] = upgrader(step, record);
  record["schema_version"] = CURRENT_SCHEMA;
  return { record, original: version };
}

type Checks = Record<string, (v: unknown) => boolean>;
/** A key with a value other than null that cannot be used: a number out of range (3.6) or a wrong type (D70). */
const isWrong = (obj: Raw, key: string, checks: Checks): boolean => {
  if (!Object.hasOwn(obj, key) || obj[key] === null) return false;
  return isUnusable(key, obj[key]) || (Object.hasOwn(checks, key) && !checks[key]!(obj[key]));
};
/** Section 4.1, "carries a value": a key with a usable value; null and an unknown value are none. */
const carries = (obj: Raw, key: string, checks: Checks): boolean => Object.hasOwn(obj, key) && obj[key] !== null && !isWrong(obj, key, checks);

/** A not_*_fields list without the observation fields, which are ignored here too (3.7). Not a list of strings: no list (D70). */
const listOf = (value: unknown): string[] => (isStrList(value) ? value.filter((f) => !OBSERVATION_FIELDS.includes(f)) : []);

/** Everything that refuses a record (D70: the required fields and contradictions) in one pass - a hand-edited file is easier to fix from the whole list. */
function validate(record: Raw): string[] {
  const problems: string[] = [];
  for (const [key, ok] of Object.entries(TOP_REQUIRED)) {
    if (!(key in record)) problems.push(`missing ${key}`);
    else if (!ok(record[key])) problems.push(`${key} has the wrong type: ${show(record[key])}`);
  }
  const networks = Array.isArray(record["networks"]) ? (record["networks"] as unknown[]) : [];
  networks.forEach((network, i) => {
    if (!isObj(network)) {
      problems.push(`networks[${i}] is not an object`);
      return;
    }
    if (!("bssid" in network)) problems.push(`networks[${i}] missing bssid`);
    else if (!isStr(network["bssid"])) problems.push(`networks[${i}].bssid has the wrong type: ${show(network["bssid"])}`);
    else if (!isAddress(network["bssid"])) problems.push(`networks[${i}].bssid is not an address (six pairs of hex digits with colons): ${show(network["bssid"])}`);
  });
  // Section 4.1: a field named in either list must not carry a value in the
  // same scope. A record-level list covers the record and every BSS (the
  // contract's own example: not_available fields are omitted on every BSS).
  for (const list of LISTS) {
    const names = listOf(record[list]);
    for (const name of names) {
      if (carries(record, name, TOP_OPTIONAL)) problems.push(`${name} is listed in ${list} but carries a value`);
      networks.forEach((network, i) => {
        if (isObj(network) && carries(network, name, NET_OPTIONAL)) problems.push(`networks[${i}].${name} is listed in the record's ${list} but carries a value`);
      });
    }
  }
  networks.forEach((network, i) => {
    if (!isObj(network)) return;
    for (const name of listOf(network["not_applicable_fields"])) {
      if (carries(network, name, NET_OPTIONAL)) problems.push(`networks[${i}].${name} is listed in its not_applicable_fields but carries a value`);
    }
  });
  return problems;
}

interface Lists {
  notAvailable: ReadonlySet<string>;
  notApplicable: ReadonlySet<string>;
}

/**
 * Resolve one key to its Field, applying section 4 of the contract: a value
 * wins (validate() has refused a listed field that carries one); otherwise a
 * listing; otherwise a value that cannot be used is unknown (3.6, D70), null is
 * "unread" and absence is "not recorded".
 */
function field<T>(raw: Raw, key: string, lists: Lists, map: (v: unknown) => T = (v) => v as T, checks: Checks = NET_OPTIONAL): Field<T> {
  if (carries(raw, key, checks)) return { kind: "value", value: map(raw[key]) };
  if (lists.notAvailable.has(key)) return { kind: "not_available" };
  if (lists.notApplicable.has(key)) return { kind: "not_applicable" };
  if (!Object.hasOwn(raw, key)) return { kind: "not_recorded" };
  // 3.2: associated is a bool and never null; a null there is a wrong type too.
  if (raw[key] === null && key !== "associated") return { kind: "unread" };
  return { kind: ABSENT_IF_WRONG.includes(key) ? "not_recorded" : "unusable" };
}

/** generation_basis is one object; its two codes become two fields. */
function basisField(raw: Raw, part: "ie" | "ignored", list: readonly string[], lists: Lists): Field<Coded> {
  const basis = field<Raw>(raw, "generation_basis", lists);
  const parts = raw["generation_basis"];
  if (!isObj(parts) || (basis.kind !== "value" && basis.kind !== "unusable")) return basis as Exclude<typeof basis, { kind: "value" }>;
  if (!Object.hasOwn(parts, part)) return { kind: "not_recorded" };
  const code = parts[part];
  if (code === null) return { kind: "unread" };
  return isStr(code) ? { kind: "value", value: coded(code, list) } : { kind: "unusable" };
}

/** 3.3, D72: a text name and usable name bytes on one BSS contradict each other; neither is the name. */
const namesConflict = (raw: Raw): boolean => isStr(raw["ssid"]) && isHex(raw["ssid_hex"]);

/**
 * 3.3: the name. Two forms of it at once are no name (D72). A null name beside
 * an `ssid_hex` that cannot be used is unknown - not "name not received",
 * which the absent key says (D70).
 */
function ssidField(raw: Raw, lists: Lists): Field<string> {
  if (namesConflict(raw)) return { kind: "unusable" };
  const ssid = field(raw, "ssid", lists, String);
  return ssid.kind === "unread" && Object.hasOwn(raw, "ssid_hex") && !isHex(raw["ssid_hex"]) ? { kind: "unusable" } : ssid;
}

/** 5.5, D70: a basis that says where a name came from needs a name; without one it is "unknown". */
function vendorBasis(raw: Raw, lists: Lists): Field<Coded> {
  const basis = field(raw, "vendor_basis", lists, (v) => coded(String(v), VENDOR_BASIS));
  const claimsName = basis.kind === "value" && (basis.value.code === "oui" || basis.value.code === "inferred-from-bssid");
  return claimsName && !carries(raw, "vendor", NET_OPTIONAL) ? { kind: "value", value: coded("unknown", VENDOR_BASIS) } : basis;
}

/** The fields shown as "unknown" because their value cannot be used, by name, for the notes. A listed one shows its listing. */
function unusableKeys(raw: Raw, checks: Checks, lists: Lists): string[] {
  const skip = new Set<string>([...ABSENT_IF_WRONG, ...LISTS, ...lists.notAvailable, ...lists.notApplicable]);
  const keys = [...Object.keys(NUMERIC_FIELDS), ...Object.keys(checks)].filter((k) => !skip.has(k));
  const basis = raw["generation_basis"];
  return keys.filter((k) => isWrong(raw, k, checks) || (k === "generation_basis" && isObj(basis) && BASIS_PARTS.some((p) => basisPartWrong(basis, p))));
}

function network(raw: Raw, recordLists: Lists, context: { linux010: boolean; mldEvidence: boolean }): NetworkRecord {
  // Section 4.3, reader rule: a not_applicable claim for an MLD field in a
  // record where no BSS carries the key is unsupported - read as no claim,
  // also in the list every other consumer (the notes) reads.
  const own = supported(listOf(raw["not_applicable_fields"]), context.mldEvidence);
  const notApplicable = new Set([...recordLists.notApplicable, ...own]);
  const lists: Lists = { notAvailable: recordLists.notAvailable, notApplicable };
  const str = (v: unknown) => String(v);
  const num = (v: unknown) => Number(v);
  const bool = (v: unknown) => Boolean(v);
  const code = (names: readonly string[]) => (v: unknown) => coded(String(v), names);
  const suites = (names: readonly string[]) => (v: unknown) => (v as unknown[]).map((s) => coded(String(s), names));

  let centerFreq2Mhz = field(raw, "center_freq2_mhz", lists, num);
  // L9-4: Linux 0.1.x writes null on every non-80+80 BSS; in its files that null is no claim.
  if (context.linux010 && centerFreq2Mhz.kind === "unread") centerFreq2Mhz = { kind: "not_recorded" };

  return {
    bssid: String(raw["bssid"]).toLowerCase(),
    ssid: ssidField(raw, lists),
    ssidHex: isHex(raw["ssid_hex"]) && !namesConflict(raw) ? raw["ssid_hex"].toLowerCase() : undefined,
    nameConflict: namesConflict(raw),
    hidden: raw["hidden"] === true,
    hiddenRecorded: isBool(raw["hidden"]),
    freqMhz: field(raw, "freq_mhz", lists, num),
    band: field(raw, "band", lists, code(BANDS)),
    channel: field(raw, "channel", lists, num),
    channelSource: field(raw, "channel_source", lists, code(CHANNEL_SOURCES)),
    widthMhz: field(raw, "width_mhz", lists, num),
    centerFreqMhz: field(raw, "center_freq_mhz", lists, num),
    centerFreq2Mhz,
    centerSource: field(raw, "center_source", lists, code(CENTER_SOURCES)),
    signalDbm: field(raw, "signal_dbm", lists, num),
    lastSeenBoottimeS: field(raw, "last_seen_boottime_s", lists, num),
    ageS: field(raw, "age_s", lists, num),
    encrypted: field(raw, "encrypted", lists, bool),
    security: field(raw, "security", lists, code(SECURITY_LABELS)),
    generation: field(raw, "generation", lists, (v) => ({ n: Number(v), recognised: Number(v) >= 4 && Number(v) <= 7 })),
    generationIe: basisField(raw, "ie", GENERATION_IE, lists),
    generationIgnored: basisField(raw, "ignored", GENERATION_IGNORED, lists),
    associated: field(raw, "associated", lists, bool),
    vendor: field(raw, "vendor", lists, str),
    vendorBasis: vendorBasis(raw, lists),
    stationCount: field(raw, "station_count", lists, num),
    channelUtilisation: field(raw, "channel_utilisation", lists, num),
    mfp: field(raw, "mfp", lists, code(MFP)),
    groupCipher: field(raw, "group_cipher", lists, code(GROUP_CIPHERS)),
    pairwiseCiphers: field(raw, "pairwise_ciphers", lists, suites(CIPHER_SUITES)),
    akmSuites: field(raw, "akm_suites", lists, suites(AKM_SUITES)),
    wps: field(raw, "wps", lists, bool),
    rmNeighborReport: field(raw, "rm_neighbor_report", lists, bool),
    bssTransition: field(raw, "bss_transition", lists, bool),
    ft: field(raw, "ft", lists, bool),
    mldAddress: field(raw, "mld_address", lists, (v) => String(v).toLowerCase()),
    mloLinkId: field(raw, "mlo_link_id", lists, num),
    notApplicable: own,
    unusable: unusableKeys(raw, NET_OPTIONAL, lists),
    unknownKeys: Object.keys(raw).filter((k) => !NET_KNOWN.has(k)),
  };
}

/** A not_applicable_fields list without the MLD claims 4.3 does not support in this record. */
const supported = (names: string[], mldEvidence: boolean): string[] => (mldEvidence ? names : names.filter((f) => !MLD_FIELDS.includes(f)));

/**
 * D23, D68, D76: a record as Linux 0.1.x writes it - platform linux, none of the
 * 0.2.0 features. 0.1.x names the origin `iw` on every route (L9-25), so
 * `nl80211` is a later writer.
 */
function isLinux010(record: Raw, networks: Raw[]): boolean {
  if (record["source_platform"] !== "linux") return false;
  if ("not_available_fields" in record || "not_applicable_fields" in record) return false;
  if (isStr(record["source"]) && sourceOf(record["source"]).origin.code === "nl80211") return false;
  return !networks.some((n) => ["not_applicable_fields", "mld_address", "mlo_link_id", "ssid_hex", "age_s"].some((k) => k in n));
}

/** A parsed JSON value -> typed scan record, or throw ScanReadError. */
export function readScanData(data: unknown): ScanRecord {
  const { record, original } = upgrade(data);
  const problems = validate(record);
  if (problems.length) throw new ScanReadError({ code: "invalid", problems });

  const rawNetworks = record["networks"] as Raw[];
  const linux010 = isLinux010(record, rawNetworks);
  // Section 4.3: the record's evidence is a BSS carrying the mld_address key, with an address or null; a value that cannot be read shows nothing (D72).
  const mldEvidence = rawNetworks.some((n) => n["mld_address"] === null || isAddress(n["mld_address"]));
  const notAvailable = listOf(record["not_available_fields"]);
  const notApplicable = supported(listOf(record["not_applicable_fields"]), mldEvidence);
  const lists: Lists = { notAvailable: new Set(notAvailable), notApplicable: new Set(notApplicable) };
  return {
    schemaVersion: CURRENT_SCHEMA,
    originalSchemaVersion: original,
    scannedAt: String(record["scanned_at"]),
    sourcePlatform: coded(String(record["source_platform"]), PLATFORMS),
    interface: field(record, "interface", lists, String, TOP_OPTIONAL),
    source: field(record, "source", lists, String, TOP_OPTIONAL),
    notAvailable,
    notApplicable,
    networks: rawNetworks.map((n) => network(n, lists, { linux010, mldEvidence })),
    unusable: unusableKeys(record, TOP_OPTIONAL, lists).filter((k) => TOP_KNOWN.has(k)),
    unknownKeys: Object.keys(record).filter((k) => !TOP_KNOWN.has(k)),
    linux010,
  };
}

/** Parsed text -> typed scan record, or throw ScanReadError. A bundle is refused here. */
export function readScan(text: string): ScanRecord {
  return readScanData(parse(text));
}

const BUNDLE_KNOWN = new Set(["kind", "bundle_version", "source_platform", "meta", "scans"]);
const isPlace = (v: unknown): v is { id: string; name: string } => isObj(v) && isStr(v["id"]) && isStr(v["name"]);

/** Section 7's two gates: the kind, and the bundle version ("made by a newer Glimta" above ours). */
export function checkBundleGate(data: Raw): void {
  const kind = data["kind"];
  if (kind !== "snapshot") throw new ScanReadError({ code: "bundle_kind", found: show(kind) });
  const version = data["bundle_version"];
  if (version !== BUNDLE_VERSION) {
    throw new ScanReadError({ code: "bundle_version", found: show(version), ...(isInt(version) && version > BUNDLE_VERSION ? { version } : {}) });
  }
}

/** A scan entry that could not be parsed as JSON (a zip entry); read as an invalid scan, not fatal. */
export const NOT_JSON: unique symbol = Symbol("not-json");

/** Section 7: a snapshot bundle. One invalid scan is marked, not fatal (D27). */
export function readBundleData(data: Raw): SnapshotBundle {
  checkBundleGate(data);

  const problems: string[] = [];
  const meta = data["meta"];
  if (!isObj(meta)) problems.push("missing meta");
  const m: Raw = isObj(meta) ? meta : {};
  if (isObj(meta)) {
    if (!("site" in m)) problems.push("missing meta.site");
    else if (!isPlace(m["site"])) problems.push(`meta.site needs an id and a name: ${show(m["site"])}`);
    if ("area" in m && !isPlace(m["area"])) problems.push(`meta.area needs an id and a name: ${show(m["area"])}`);
    for (const key of ["started_at", "ended_at"]) {
      if (!(key in m)) problems.push(`missing meta.${key}`);
      else if (!isStr(m[key])) problems.push(`meta.${key} has the wrong type: ${show(m[key])}`);
    }
    if (!("warmup_scans" in m)) problems.push("missing meta.warmup_scans");
    else if (!isInt(m["warmup_scans"]) || (m["warmup_scans"] as number) < 0) problems.push(`meta.warmup_scans is not a whole number >= 0: ${show(m["warmup_scans"])}`);
  }
  if (!("scans" in data)) problems.push("missing scans");
  else if (!Array.isArray(data["scans"])) problems.push(`scans has the wrong type: ${show(data["scans"])}`);
  if ("source_platform" in data && !isStr(data["source_platform"])) problems.push(`source_platform has the wrong type: ${show(data["source_platform"])}`);
  if (problems.length) throw new ScanReadError({ code: "bundle_invalid", problems });

  const warmupScans = m["warmup_scans"] as number;
  const scans: BundleScan[] = (data["scans"] as unknown[]).map((raw, index): BundleScan => {
    const warmup = index < warmupScans;
    if (raw === NOT_JSON) return { index, ok: false, error: { code: "not_json" }, warmup, scannedAt: undefined, networkCount: undefined };
    try {
      return { index, ok: true, record: readScanData(raw), warmup };
    } catch (err) {
      if (!(err instanceof ScanReadError)) throw err;
      const obj = isObj(raw) ? raw : {};
      return {
        index,
        ok: false,
        error: err.error,
        warmup,
        scannedAt: isStr(obj["scanned_at"]) ? obj["scanned_at"] : undefined,
        networkCount: Array.isArray(obj["networks"]) ? obj["networks"].length : undefined,
      };
    }
  });
  if (!scans.some((s) => s.ok)) {
    const problems = scans.map((s) => (s.ok ? "" : `scans[${s.index}]: ${describe(s.error)}`)).filter(Boolean);
    throw new ScanReadError({ code: "bundle_no_valid_scan", problems });
  }
  const site = m["site"] as { id: string; name: string };
  const area = isPlace(m["area"]) ? { id: m["area"].id, name: m["area"].name } : undefined;
  return {
    kind: "snapshot",
    bundleVersion: BUNDLE_VERSION,
    sourcePlatform: isStr(data["source_platform"]) ? coded(data["source_platform"], PLATFORMS) : undefined,
    site: { id: site.id, name: site.name },
    area,
    startedAt: m["started_at"] as string,
    endedAt: m["ended_at"] as string,
    warmupScans,
    scans,
    unknownKeys: Object.keys(data).filter((k) => !BUNDLE_KNOWN.has(k)),
  };
}

/** A short code-level description of a read error, for problem lists (not shown as prose). */
function describe(error: ReadError): string {
  if (error.problems?.length) return error.problems.join("; ");
  return error.version !== undefined ? `${error.code} (${error.version})` : error.code;
}

/** Bytes -> a scan record or a snapshot bundle, a zip told by its signature (addendum Z2). */
export async function readDocumentBytes(bytes: Uint8Array): Promise<ScanDocument> {
  if (isZip(bytes)) return { kind: "snapshot", bundle: await readZipBundle(bytes) };
  return readDocument(new TextDecoder("utf-8").decode(bytes));
}

/** Section 7a: the manifest is the section 7 object with `scan_files` instead of `scans`. */
export async function readZipBundle(bytes: Uint8Array): Promise<SnapshotBundle> {
  const entries = await readEntries(bytes);
  const manifestBytes = entries.get(MANIFEST);
  if (!manifestBytes) throw new ScanReadError({ code: "zip", reason: "manifest_missing" });
  let manifest: unknown;
  try {
    manifest = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(manifestBytes));
  } catch {
    throw new ScanReadError({ code: "zip", reason: "manifest_invalid", problems: ["manifest.json is not JSON"] });
  }
  if (!isObj(manifest)) throw new ScanReadError({ code: "zip", reason: "manifest_invalid", problems: ["manifest.json is not an object"] });
  checkBundleGate(manifest);
  const files = manifest["scan_files"];
  const problems: string[] = [];
  if ("scans" in manifest) problems.push("manifest.json carries scans; a zip lists scan_files instead");
  if (!isStrList(files)) problems.push(`scan_files is not a list of entry names: ${show(files)}`);
  else {
    if (new Set(files).size !== files.length) problems.push("scan_files names an entry twice");
    if (files.includes(MANIFEST)) problems.push("scan_files names manifest.json");
  }
  if (problems.length) throw new ScanReadError({ code: "zip", reason: "manifest_invalid", problems });
  const listed = files as string[];
  // R6: entry names are taken only from scan_files, and each must be a valid 7a name.
  const seen = new Set<string>();
  for (const name of listed) {
    const why = entryNameProblem(name);
    if (why) throw new ScanReadError({ code: "zip", reason: "bad_name", found: name, problems: [why] });
    if (seen.has(name.toLowerCase())) throw new ScanReadError({ code: "zip", reason: "bad_name", found: name, problems: ["the name repeats another, ignoring case"] });
    seen.add(name.toLowerCase());
  }
  for (const name of entries.keys()) if (name !== MANIFEST && !listed.includes(name)) throw new ScanReadError({ code: "zip", reason: "unlisted", found: name });
  for (const name of listed) if (!entries.has(name)) throw new ScanReadError({ code: "zip", reason: "missing_entry", found: name });
  const scans = listed.map((name) => {
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(entries.get(name)!)) as unknown;
    } catch {
      return NOT_JSON;
    }
  });
  const { scan_files: _files, ...rest } = manifest;
  try {
    return readBundleData({ ...rest, scans });
  } catch (err) {
    // The manifest's own section 7 fields: a problem there is a bad manifest.
    if (err instanceof ScanReadError && err.error.code === "bundle_invalid") throw new ScanReadError({ code: "zip", reason: "manifest_invalid", problems: err.error.problems ?? [] });
    throw err;
  }
}

/** Text -> a scan record or a snapshot bundle. An object with a `kind` key is a bundle (D27). */
export function readDocument(text: string): ScanDocument {
  const data = parse(text);
  if (isObj(data) && ("kind" in data || "scans" in data || "scan_files" in data)) {
    // Addendum 3, R4: "scans" makes a section 7 bundle, "scan_files" a zip
    // manifest; both, or neither, is invalid. A manifest on its own is the
    // index of a zip, never a snapshot without scans.
    const scans = "scans" in data;
    const files = "scan_files" in data;
    if (scans && files) throw new ScanReadError({ code: "bundle_invalid", problems: ["the object carries both scans and scan_files"] });
    if (files) throw new ScanReadError({ code: "manifest_alone" });
    if (!scans) checkBundleGate(data);
    return { kind: "snapshot", bundle: readBundleData(data) };
  }
  return { kind: "scan", record: readScanData(data) };
}
