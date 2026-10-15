/**
 * The notes under a scan: what the file does not carry and why, which codes
 * the viewer did not recognise, where vendor names came from. Said plainly
 * rather than guessed (the contract's section 4).
 */
import ouiMeta from "../../schema/oui-meta.json";
import { t } from "../i18n";
import type { Coded } from "../reader/enums";
import type { Field, NetworkRecord, ScanRecord } from "../reader/types";
import { CURRENT_SCHEMA } from "../reader/read";
import { h } from "./dom";
import { columnTitle, type ColumnKey } from "./table";

const NETWORK_FIELDS: Array<[string, (n: NetworkRecord) => Field<unknown>]> = [
  ["last_seen_boottime_s", (n) => n.lastSeenBoottimeS],
  ["mfp", (n) => n.mfp],
  ["group_cipher", (n) => n.groupCipher],
  ["pairwise_ciphers", (n) => n.pairwiseCiphers],
  ["akm_suites", (n) => n.akmSuites],
  ["wps", (n) => n.wps],
  ["rm_neighbor_report", (n) => n.rmNeighborReport],
  ["bss_transition", (n) => n.bssTransition],
  ["ft", (n) => n.ft],
  ["vendor", (n) => n.vendor],
  ["station_count", (n) => n.stationCount],
  ["channel_utilisation", (n) => n.channelUtilisation],
  ["signal_dbm", (n) => n.signalDbm],
  ["width_mhz", (n) => n.widthMhz],
  ["generation", (n) => n.generation],
];

const CODED_FIELDS: Array<[string, (n: NetworkRecord) => Field<Coded>]> = [
  ["band", (n) => n.band],
  ["channel_source", (n) => n.channelSource],
  ["center_source", (n) => n.centerSource],
  ["generation_basis.ie", (n) => n.generationIe],
  ["generation_basis.ignored", (n) => n.generationIgnored],
  ["vendor_basis", (n) => n.vendorBasis],
  ["mfp", (n) => n.mfp],
];

/** Fields absent from every network (and not explained by a list). */
export function neverRecorded(record: ScanRecord): string[] {
  if (!record.networks.length) return [];
  return NETWORK_FIELDS.filter(([, get]) => record.networks.every((n) => get(n).kind === "not_recorded")).map(([name]) => name);
}

/** `field=code` pairs the reader did not recognise, each once. */
export function unknownCodes(record: ScanRecord): string[] {
  const seen = new Set<string>();
  if (!record.sourcePlatform.recognised) seen.add(`source_platform=${record.sourcePlatform.code}`);
  for (const n of record.networks) {
    for (const [name, get] of CODED_FIELDS) {
      const f = get(n);
      if (f.kind === "value" && !f.value.recognised) seen.add(`${name}=${f.value.code}`);
    }
  }
  return [...seen];
}

export interface NotesExtras {
  /** Table columns left out because no row has a value (D19). */
  hiddenColumns?: ColumnKey[];
  /** Chart labels left off to avoid overlap (D18). */
  labelsOmitted?: number;
  /** Networks without a known frequency, not drawn. */
  notDrawn?: number;
}

export function notesSection(record: ScanRecord, lookedUp: ReadonlySet<string>, extras: NotesExtras = {}): HTMLElement {
  const items: string[] = [];
  if (record.originalSchemaVersion !== CURRENT_SCHEMA) {
    items.push(t("notes.upgraded", { original: record.originalSchemaVersion, current: CURRENT_SCHEMA }));
  }
  if (extras.hiddenColumns?.length) items.push(t("notes.columns_hidden", { columns: extras.hiddenColumns.map(columnTitle).join(", ") }));
  if (record.notAvailable.length) items.push(t("notes.not_available", { fields: record.notAvailable.join(", ") }));
  const notApplicable = new Set(record.notApplicable);
  for (const n of record.networks) for (const f of n.notApplicable) notApplicable.add(f);
  if (notApplicable.size) items.push(t("notes.not_applicable", { fields: [...notApplicable].join(", ") }));
  const never = neverRecorded(record).filter((f) => !record.notAvailable.includes(f) && !notApplicable.has(f));
  if (never.length) items.push(t("notes.not_recorded", { fields: never.join(", ") }));
  const codes = unknownCodes(record);
  if (codes.length) items.push(t("notes.unknown_codes", { codes: codes.join(", ") }));
  if (extras.notDrawn) items.push(t("chart.not_drawn", { count: extras.notDrawn }));
  if (extras.labelsOmitted) items.push(t("chart.labels_omitted", { count: extras.labelsOmitted }));
  if (lookedUp.size) items.push(t("notes.vendor_viewer", { count: lookedUp.size, date: ouiMeta.source_fetched_utc.slice(0, 10) }));
  else if (record.networks.length) items.push(t("notes.vendor_file"));
  if (!items.length) items.push(t("notes.none"));

  return h("section", { class: "card notes", "aria-labelledby": "notes-heading" }, h("h2", { id: "notes-heading" }, t("notes.heading")), h("ul", {}, ...items.map((text) => h("li", {}, text))));
}
