import type { Coded, END_CODES, HEARD_BASIS, SESSION_STATES, SKIP_CODES } from "./enums";

export type HeardBasis = (typeof HEARD_BASIS)[number];

/**
 * One field of a scan record, with the ways of saying "no value" the
 * contract keeps apart (principle 2, section 4) made explicit so the
 * presentation layer cannot collapse them by accident:
 *
 * - `unread`: the key is there with `null` - the field applies, could not be read;
 * - `not_recorded`: the key is absent - no claim;
 * - `not_available`: named in the record's `not_available_fields` - the
 *   platform cannot collect it (the word on screen is "not collected");
 * - `not_applicable`: named in a `not_applicable_fields` list;
 * - `unusable`: a number outside its range, or a value of the wrong type
 *   (3.6, D70) - unknown, and never a value for anything else.
 */
export type Field<T> =
  | { kind: "value"; value: T }
  | { kind: "unread" }
  | { kind: "not_recorded" }
  | { kind: "not_available" }
  | { kind: "not_applicable" }
  | { kind: "unusable" };

export type MissingKind = Exclude<Field<unknown>["kind"], "value">;

export interface NetworkRecord {
  /** Six hex pairs with colons, in lower case however the file writes it (D70). */
  bssid: string;
  ssid: Field<string>;
  /** 3.3: hex of name bytes that are not valid UTF-8, in lower case however the file writes it (D72); absent otherwise. */
  ssidHex: string | undefined;
  /** The file gives both forms of the name, `ssid` and `ssid_hex`: neither is kept here (D72). */
  nameConflict: boolean;
  hidden: boolean;
  /** Whether the file carries the `hidden` key (3.2: always written; absent is no claim). */
  hiddenRecorded: boolean;
  freqMhz: Field<number>;
  band: Field<Coded>;
  channel: Field<number>;
  channelSource: Field<Coded>;
  widthMhz: Field<number>;
  centerFreqMhz: Field<number>;
  centerFreq2Mhz: Field<number>;
  centerSource: Field<Coded>;
  signalDbm: Field<number>;
  lastSeenBoottimeS: Field<number>;
  /** Seconds from the last update to the reading of the scan (D76). Read, but not shown anywhere yet. */
  ageS: Field<number>;
  encrypted: Field<boolean>;
  security: Field<Coded>;
  generation: Field<number>;
  generationIe: Field<Coded>;
  generationIgnored: Field<Coded>;
  associated: Field<boolean>;
  /** As written in the file. Absent means the reader derives it (vendor/resolve.ts, 5.5). */
  vendor: Field<string>;
  vendorBasis: Field<Coded>;
  stationCount: Field<number>;
  channelUtilisation: Field<number>;
  mfp: Field<Coded>;
  groupCipher: Field<Coded>;
  pairwiseCiphers: Field<Coded[]>;
  akmSuites: Field<Coded[]>;
  wps: Field<boolean>;
  rmNeighborReport: Field<boolean>;
  bssTransition: Field<boolean>;
  ft: Field<boolean>;
  mldAddress: Field<string>;
  mloLinkId: Field<number>;
  /** BSS-level not_applicable_fields, as listed. */
  notApplicable: string[];
  /** Fields whose value cannot be used (3.6, D70), by name; those that read as absent are not among them. */
  unusable: string[];
  /** Lists that hold more entries than were kept (D80), by name. */
  cutLists: string[];
  /** Keys this reader does not know, as written. */
  unknownKeys: string[];
}

export interface ScanRecord {
  schemaVersion: number;
  /** The version the file carried before the (empty) upgrade chain ran. */
  originalSchemaVersion: number;
  scannedAt: string;
  sourcePlatform: Coded;
  interface: Field<string>;
  source: Field<string>;
  /** 3.1: which kind of time last_seen_boottime_s is, when the scan says so itself. */
  heardBasis: HeardBasis | undefined;
  notAvailable: string[];
  notApplicable: string[];
  networks: NetworkRecord[];
  /** Record-level fields whose value cannot be used (D70), by name. */
  unusable: string[];
  cutLists: string[];
  unknownKeys: string[];
  /**
   * A file as Linux 0.1.x writes it (D23, D68, D76): platform `linux` and none of the
   * 0.2.0 features. Used for words only (contract section 9), never for values.
   */
  linux010: boolean;
}

export interface Place {
  id: string;
  name: string;
}

/** One entry of a bundle's `scans`: read, or refused with the reasons (D27). */
export type BundleScan =
  | { index: number; ok: true; record: ScanRecord; warmup: boolean }
  | { index: number; ok: false; error: ReadError; warmup: boolean; scannedAt: string | undefined; networkCount: number | undefined };

/** What a snapshot and a session share: scans in order, and one verdict on their times (section 6). */
export interface ScanSeries {
  /** Top-level `source_platform` when the file carries one. */
  sourcePlatform: Coded | undefined;
  startedAt: string;
  /** `meta.last_heard_basis`: for the scans without a key of their own (6, 7b). */
  heardBasis: HeardBasis | undefined;
  /** As written; 0 in a session. */
  warmupScans: number;
  scans: BundleScan[];
  /** The file says `masked`: `yes` when its addresses bear that out, `doubtful` when one does not (D93). */
  masked: "yes" | "doubtful" | undefined;
  unknownKeys: string[];
}

/** A snapshot bundle (section 7, bundle_version 1). */
export interface SnapshotBundle extends ScanSeries {
  kind: "snapshot";
  bundleVersion: number;
  site: Place;
  /** Absent: the measurement is not tied to an area ("No area"). */
  area: Place | undefined;
  endedAt: string;
}

/** One turn of a session: a recorded scan (its index in `scans`), or a turn that gave none (7b, D98). */
export type Turn = { turn: number; kind: "scan"; scan: number } | { turn: number; kind: "skipped"; at: string | undefined; code: Code<typeof SKIP_CODES> };

type Code<L extends readonly string[]> = L[number] | "unknown";

/** A session (section 7b, bundle_version 1). `scans` holds every recorded scan, the unreadable ones too. */
export interface SessionBundle extends ScanSeries {
  kind: "session";
  /** Undefined: the end is not known. */
  endedAt: string | undefined;
  intervalS: number;
  state: Code<typeof SESSION_STATES>;
  endCode: Code<typeof END_CODES> | undefined;
  plannedTurns: number | undefined;
  turns: Turn[];
}

/** What a file turned out to be. */
export type ScanDocument = { kind: "scan"; record: ScanRecord } | { kind: "snapshot"; bundle: SnapshotBundle } | { kind: "session"; bundle: SessionBundle };

export type ReadErrorCode =
  | "too_large"
  | "draw"
  | "too_many_networks"
  | "too_many_scans"
  | "too_many_entries"
  | "not_json"
  | "not_object"
  | "schema_missing"
  | "schema_too_old"
  | "schema_too_new"
  | "invalid"
  | "too_deep"
  | "not_package"
  | "bundle_kind"
  | "other_kind"
  | "session_json"
  | "unread"
  | "bundle_version"
  | "bundle_invalid"
  | "bundle_no_valid_scan"
  | "zip"
  | "files"
  | "manifest_alone"
  | "snapshot_meta";

export interface ReadError {
  code: ReadErrorCode;
  version?: number;
  /** For bundle_kind / bundle_version: the value the file carries, as text; for zip and files: the entry concerned; for too_many_*: the count. */
  found?: string;
  /** For zip and files: which rule refused it (reader/zip.ts ZipReason, reader/files.ts); for other_kind: the kind; for unread: the code. */
  reason?: string;
  /** The first problems (D81). */
  problems?: string[];
  /** How many there are in all, when `problems` does not hold them all. */
  problemCount?: number;
}

export class ScanReadError extends Error {
  readonly error: ReadError;
  constructor(error: ReadError) {
    super(error.code);
    this.name = "ScanReadError";
    this.error = error;
  }
}
