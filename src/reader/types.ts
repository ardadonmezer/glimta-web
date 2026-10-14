import type { Coded } from "./enums";

/**
 * One field of a scan record, with the four missing states the contract
 * keeps apart (schema/export-schema-v3.md, section 4) made explicit so the
 * presentation layer cannot collapse them by accident.
 */
export type Field<T> =
  | { kind: "value"; value: T }
  | { kind: "unknown" }
  | { kind: "not_recorded" }
  | { kind: "not_available" }
  | { kind: "not_applicable" };

export interface NetworkRecord {
  bssid: string;
  ssid: Field<string>;
  hidden: boolean;
  freqMhz: Field<number>;
  band: Field<Coded>;
  channel: Field<number>;
  channelSource: Field<Coded>;
  widthMhz: Field<number>;
  centerFreqMhz: Field<number>;
  centerFreq2Mhz: Field<number>;
  centerSource: Field<Coded>;
  signalDbm: Field<number>;
  encrypted: Field<boolean>;
  security: Field<string>;
  generation: Field<number>;
  generationIe: Field<Coded>;
  generationIgnored: Field<Coded>;
  associated: Field<boolean>;
  /** As written in the file. Absent means the reader computes it (vendor/resolve.ts). */
  vendor: Field<string>;
  vendorBasis: Field<Coded>;
  stationCount: Field<number>;
  channelUtilisation: Field<number>;
  lastSeenBoottimeS: Field<number>;
  mfp: Field<Coded>;
  groupCipher: Field<string>;
  pairwiseCiphers: Field<string[]>;
  akmSuites: Field<string[]>;
  wps: Field<boolean>;
  rmNeighborReport: Field<boolean>;
  bssTransition: Field<boolean>;
  ft: Field<boolean>;
  /** BSS-level not_applicable_fields, as listed. */
  notApplicable: string[];
}

export interface ScanRecord {
  schemaVersion: number;
  /** The version the file carried before the (empty) upgrade chain ran. */
  originalSchemaVersion: number;
  scannedAt: string;
  sourcePlatform: Coded;
  interface: Field<string>;
  source: Field<string>;
  notAvailable: string[];
  notApplicable: string[];
  networks: NetworkRecord[];
}

export type ReadErrorCode =
  | "too_large"
  | "not_json"
  | "not_object"
  | "schema_missing"
  | "schema_too_old"
  | "schema_too_new"
  | "invalid";

export interface ReadError {
  code: ReadErrorCode;
  version?: number;
  problems?: string[];
}

export class ScanReadError extends Error {
  readonly error: ReadError;
  constructor(error: ReadError) {
    super(error.code);
    this.name = "ScanReadError";
    this.error = error;
  }
}
