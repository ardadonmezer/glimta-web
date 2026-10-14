/**
 * Reading a scan record: size gate, JSON, version gate, upgrade chain, shape
 * check, then the typed record. Mirrors the reference reader in the Glimta
 * Linux application (schema/PROVENANCE.md) with the status rules of
 * schema/export-schema-v3.md section 4 applied field by field.
 *
 * Errors carry codes, not sentences; the wording lives in the locale file.
 */
import {
  BANDS,
  CENTER_SOURCES,
  CHANNEL_SOURCES,
  GENERATION_IE,
  GENERATION_IGNORED,
  MFP,
  PLATFORMS,
  VENDOR_BASIS,
  coded,
} from "./enums";
import { ScanReadError, type Field, type NetworkRecord, type ScanRecord } from "./types";

/** The schema version this reader is written against. */
export const CURRENT_SCHEMA = 3;
/** The oldest version with a known shape. 1 and 2 were never released. */
export const MIN_SUPPORTED_SCHEMA = 3;
/** 25 MB. A scan file is kilobytes; anything near this is not one. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

type Raw = Record<string, unknown>;

/**
 * The upgrade chain. Each step takes (version, record) and returns
 * (version + 1, record), inventing nothing: a field the older version did not
 * carry becomes null, never a default. Empty while MIN == CURRENT.
 */
const UPGRADERS: Array<(version: number, record: Raw) => [number, Raw]> = [];

const isInt = (v: unknown): v is number => Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isStrList = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr);
const isObj = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const orNull =
  <T>(check: (v: unknown) => v is T) =>
  (v: unknown): v is T | null =>
    v === null || check(v);

// Type predicates per key. A key that is present must pass; absence is a
// real state (not recorded) and is never a problem here.
const TOP_REQUIRED: Record<string, (v: unknown) => boolean> = {
  scanned_at: isStr,
  source_platform: isStr,
  networks: Array.isArray,
};
const TOP_OPTIONAL: Record<string, (v: unknown) => boolean> = {
  interface: orNull(isStr),
  source: orNull(isStr),
  not_available_fields: isStrList,
  not_applicable_fields: isStrList,
};
const NET_OPTIONAL: Record<string, (v: unknown) => boolean> = {
  ssid: orNull(isStr),
  hidden: isBool,
  freq_mhz: orNull(isInt),
  band: orNull(isStr),
  channel: orNull(isInt),
  channel_source: orNull(isStr),
  width_mhz: orNull(isInt),
  center_freq_mhz: orNull(isInt),
  center_freq2_mhz: orNull(isInt),
  center_source: orNull(isStr),
  signal_dbm: orNull(isNum),
  encrypted: isBool,
  security: orNull(isStr),
  generation: orNull(isInt),
  generation_basis: orNull(isObj),
  associated: isBool,
  vendor: orNull(isStr),
  vendor_basis: isStr,
  station_count: orNull(isInt),
  channel_utilisation: orNull(isInt),
  last_seen_boottime_s: orNull(isNum),
  mfp: orNull(isStr),
  group_cipher: orNull(isStr),
  pairwise_ciphers: orNull(isStrList),
  akm_suites: orNull(isStrList),
  wps: orNull(isBool),
  rm_neighbor_report: orNull(isBool),
  bss_transition: orNull(isBool),
  ft: orNull(isBool),
  not_applicable_fields: isStrList,
};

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
  if (!isInt(version)) throw new ScanReadError({ code: "schema_missing" });
  if (version < MIN_SUPPORTED_SCHEMA) throw new ScanReadError({ code: "schema_too_old", version });
  if (version > CURRENT_SCHEMA) throw new ScanReadError({ code: "schema_too_new", version });
  let record: Raw = { ...data };
  let step = version;
  for (const upgrader of UPGRADERS) [step, record] = upgrader(step, record);
  record["schema_version"] = CURRENT_SCHEMA;
  return { record, original: version };
}

/** Every shape problem in one pass - a hand-edited file is easier to fix from the whole list. */
function validate(record: Raw): string[] {
  const problems: string[] = [];
  for (const [key, ok] of Object.entries(TOP_REQUIRED)) {
    if (!(key in record)) problems.push(`missing ${key}`);
    else if (!ok(record[key])) problems.push(`${key} has the wrong type: ${show(record[key])}`);
  }
  for (const [key, ok] of Object.entries(TOP_OPTIONAL)) {
    if (key in record && !ok(record[key])) problems.push(`${key} has the wrong type: ${show(record[key])}`);
  }
  const networks = record["networks"];
  if (Array.isArray(networks)) {
    networks.forEach((network, i) => {
      if (!isObj(network)) {
        problems.push(`networks[${i}] is not an object`);
        return;
      }
      if (!("bssid" in network)) problems.push(`networks[${i}] missing bssid`);
      else if (!isStr(network["bssid"])) problems.push(`networks[${i}].bssid has the wrong type: ${show(network["bssid"])}`);
      for (const [key, ok] of Object.entries(NET_OPTIONAL)) {
        if (key in network && !ok(network[key])) {
          problems.push(`networks[${i}].${key} has the wrong type: ${show(network[key])}`);
        }
      }
    });
  }
  // A field the platform says it cannot collect must not carry a value.
  const notAvailable = isStrList(record["not_available_fields"]) ? record["not_available_fields"] : [];
  for (const name of notAvailable) {
    if (Object.hasOwn(record, name) && record[name] != null) {
      problems.push(`${name} is listed in not_available_fields but carries a value`);
    }
    if (Array.isArray(networks)) {
      networks.forEach((network, i) => {
        if (isObj(network) && Object.hasOwn(network, name) && network[name] != null) {
          problems.push(`networks[${i}].${name} is listed in not_available_fields but carries a value`);
        }
      });
    }
  }
  return problems;
}

interface Lists {
  notAvailable: ReadonlySet<string>;
  notApplicable: ReadonlySet<string>;
}

/** Resolve one key to its Field, applying section 4 of the contract. */
function field<T>(raw: Raw, key: string, lists: Lists, map: (v: unknown) => T = (v) => v as T): Field<T> {
  if (lists.notAvailable.has(key)) return { kind: "not_available" };
  if (!(key in raw)) return lists.notApplicable.has(key) ? { kind: "not_applicable" } : { kind: "not_recorded" };
  const value = raw[key];
  if (value === null) return lists.notApplicable.has(key) ? { kind: "not_applicable" } : { kind: "unknown" };
  return { kind: "value", value: map(value) };
}

/** generation_basis is one object; its two codes become two fields. */
function basisField(raw: Raw, part: "ie" | "ignored", list: readonly string[], lists: Lists): Field<{ code: string; recognised: boolean }> {
  const basis = field<Raw>(raw, "generation_basis", lists);
  if (basis.kind !== "value") return basis;
  const code = basis.value[part];
  if (code === undefined) return { kind: "not_recorded" };
  if (code === null) return { kind: "unknown" };
  return { kind: "value", value: coded(String(code), list) };
}

function network(raw: Raw, recordLists: Lists): NetworkRecord {
  const own = isStrList(raw["not_applicable_fields"]) ? raw["not_applicable_fields"] : [];
  const lists: Lists = {
    notAvailable: recordLists.notAvailable,
    notApplicable: new Set([...recordLists.notApplicable, ...own]),
  };
  const str = (v: unknown) => String(v);
  const num = (v: unknown) => Number(v);
  const bool = (v: unknown) => Boolean(v);
  const list = (v: unknown) => (v as unknown[]).map(String);
  const code = (names: readonly string[]) => (v: unknown) => coded(String(v), names);
  return {
    bssid: String(raw["bssid"]),
    ssid: field(raw, "ssid", lists, str),
    hidden: raw["hidden"] === true,
    freqMhz: field(raw, "freq_mhz", lists, num),
    band: field(raw, "band", lists, code(BANDS)),
    channel: field(raw, "channel", lists, num),
    channelSource: field(raw, "channel_source", lists, code(CHANNEL_SOURCES)),
    widthMhz: field(raw, "width_mhz", lists, num),
    centerFreqMhz: field(raw, "center_freq_mhz", lists, num),
    centerFreq2Mhz: field(raw, "center_freq2_mhz", lists, num),
    centerSource: field(raw, "center_source", lists, code(CENTER_SOURCES)),
    signalDbm: field(raw, "signal_dbm", lists, num),
    encrypted: field(raw, "encrypted", lists, bool),
    security: field(raw, "security", lists, str),
    generation: field(raw, "generation", lists, num),
    generationIe: basisField(raw, "ie", GENERATION_IE, lists),
    generationIgnored: basisField(raw, "ignored", GENERATION_IGNORED, lists),
    associated: field(raw, "associated", lists, bool),
    vendor: field(raw, "vendor", lists, str),
    vendorBasis: field(raw, "vendor_basis", lists, code(VENDOR_BASIS)),
    stationCount: field(raw, "station_count", lists, num),
    channelUtilisation: field(raw, "channel_utilisation", lists, num),
    lastSeenBoottimeS: field(raw, "last_seen_boottime_s", lists, num),
    mfp: field(raw, "mfp", lists, code(MFP)),
    groupCipher: field(raw, "group_cipher", lists, str),
    pairwiseCiphers: field(raw, "pairwise_ciphers", lists, list),
    akmSuites: field(raw, "akm_suites", lists, list),
    wps: field(raw, "wps", lists, bool),
    rmNeighborReport: field(raw, "rm_neighbor_report", lists, bool),
    bssTransition: field(raw, "bss_transition", lists, bool),
    ft: field(raw, "ft", lists, bool),
    notApplicable: own,
  };
}

/** Parsed text -> typed record, or throw ScanReadError. */
export function readScan(text: string): ScanRecord {
  const { record, original } = upgrade(parse(text));
  const problems = validate(record);
  if (problems.length) throw new ScanReadError({ code: "invalid", problems });

  const notAvailable = isStrList(record["not_available_fields"]) ? record["not_available_fields"] : [];
  const notApplicable = isStrList(record["not_applicable_fields"]) ? record["not_applicable_fields"] : [];
  const lists: Lists = { notAvailable: new Set(notAvailable), notApplicable: new Set(notApplicable) };
  return {
    schemaVersion: CURRENT_SCHEMA,
    originalSchemaVersion: original,
    scannedAt: String(record["scanned_at"]),
    sourcePlatform: coded(String(record["source_platform"]), PLATFORMS),
    interface: field(record, "interface", lists, String),
    source: field(record, "source", lists, String),
    notAvailable,
    notApplicable,
    networks: (record["networks"] as Raw[]).map((n) => network(n, lists)),
  };
}
