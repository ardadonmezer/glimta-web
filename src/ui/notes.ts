/**
 * The notes under a scan: what the file does not carry and why, which codes
 * the viewer did not recognise, where vendor names came from. Said plainly
 * rather than guessed (contract principle 2, section 4; D23, D25).
 */
import ouiMeta from "../../schema/oui-meta.json";
import { t } from "../i18n";
import { sourceOf, type Coded } from "../reader/enums";
import { CURRENT_SCHEMA } from "../reader/read";
import type { Field, NetworkRecord, ScanRecord } from "../reader/types";
import type { VendorView } from "../vendor/resolve";
import { h } from "./dom";
import { looksEscaped, nameHasControl } from "./names";
import { columnTitle, type ColumnKey } from "./table";

const NETWORK_FIELDS: Array<[string, (n: NetworkRecord) => Field<unknown>]> = [
  ["associated", (n) => n.associated],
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
  ["mld_address", (n) => n.mldAddress],
  ["mlo_link_id", (n) => n.mloLinkId],
];

const CODED_FIELDS: Array<[string, (n: NetworkRecord) => Field<Coded>]> = [
  ["band", (n) => n.band],
  ["channel_source", (n) => n.channelSource],
  ["center_source", (n) => n.centerSource],
  ["generation_basis.ie", (n) => n.generationIe],
  ["generation_basis.ignored", (n) => n.generationIgnored],
  ["vendor_basis", (n) => n.vendorBasis],
  ["mfp", (n) => n.mfp],
  ["security", (n) => n.security],
  ["group_cipher", (n) => n.groupCipher],
];

/** Fields absent from every network (and not explained by a list). */
export function neverRecorded(record: ScanRecord): string[] {
  if (!record.networks.length) return [];
  return NETWORK_FIELDS.filter(([, get]) => record.networks.every((n) => get(n).kind === "not_recorded")).map(([name]) => name);
}

/**
 * `field=code` pairs the reader did not recognise, each once. A masked report
 * leaves an unknown source origin out: it can be any text (D62).
 */
export function unknownCodes(record: ScanRecord, masked = false): string[] {
  const seen = new Set<string>();
  if (!record.sourcePlatform.recognised) seen.add(`source_platform=${record.sourcePlatform.code}`);
  if (record.source.kind === "value" && !masked) {
    const { origin } = sourceOf(record.source.value);
    if (!origin.recognised) seen.add(`source=${origin.code}`);
  }
  for (const n of record.networks) {
    for (const [name, get] of CODED_FIELDS) {
      const f = get(n);
      if (f.kind === "value" && !f.value.recognised) seen.add(`${name}=${f.value.code}`);
    }
    if (n.generation.kind === "value" && !n.generation.value.recognised) seen.add(`generation=${n.generation.value.n}`);
    for (const [name, f] of [["akm_suites", n.akmSuites], ["pairwise_ciphers", n.pairwiseCiphers]] as const) {
      if (f.kind === "value") for (const c of f.value) if (!c.recognised) seen.add(`${name}=${c.code}`);
    }
  }
  return [...seen];
}

export interface NotesExtras {
  /** Table columns left out because no row has a value (D19). */
  hiddenColumns?: ColumnKey[];
  /** Chart labels left off to avoid overlap (D18). */
  labelsOmitted?: number;
  /** Networks not drawn: no signal or no frequency. */
  notDrawn?: number;
  vendors?: Map<NetworkRecord, VendorView>;
  masked?: boolean;
}

export function noteItems(record: ScanRecord, extras: NotesExtras = {}): string[] {
  const items: string[] = [];
  if (record.originalSchemaVersion !== CURRENT_SCHEMA) items.push(t("notes.upgraded", { original: record.originalSchemaVersion, current: CURRENT_SCHEMA }));
  if (extras.hiddenColumns?.length) items.push(t("notes.columns_hidden", { columns: extras.hiddenColumns.map(columnTitle).join(", ") }));
  if (record.notAvailable.length) items.push(t("notes.not_available", { fields: record.notAvailable.join(", ") }));
  const notApplicable = new Set(record.notApplicable);
  for (const n of record.networks) for (const f of n.notApplicable) notApplicable.add(f);
  if (notApplicable.size) items.push(t("notes.not_applicable", { fields: [...notApplicable].join(", ") }));
  // A vendor the viewer derived (5.5) is said in the vendor note below, not as a gap.
  const derived = extras.vendors && [...extras.vendors.values()].some((v) => v.kind === "derived" || v.kind === "derived_none");
  const never = neverRecorded(record).filter((f) => !record.notAvailable.includes(f) && !notApplicable.has(f) && !(f === "vendor" && derived));
  if (never.length) items.push(t("notes.not_recorded", { fields: never.join(", ") }));
  // 3.2: a missing `associated` is no claim. Said once, about the file, never about the connection (D64).
  const unclaimed = record.networks.filter((n) => n.associated.kind === "not_recorded").length;
  if (unclaimed && unclaimed < record.networks.length) items.push(t("notes.associated_partial", { count: unclaimed, total: record.networks.length }));
  const unusable = new Set([...record.unusable, ...record.networks.flatMap((n) => n.unusable)]);
  if (unusable.size) items.push(t("notes.unusable", { fields: [...unusable].join(", ") }));
  const conflicts = record.networks.filter((n) => n.nameConflict && !n.hidden).length;
  if (conflicts) items.push(t("notes.name_conflict", { count: conflicts }));
  const codes = unknownCodes(record, extras.masked);
  if (codes.length) items.push(t("notes.unknown_codes", { codes: codes.join(", ") }));
  const keys = new Set(record.unknownKeys);
  for (const n of record.networks) for (const k of n.unknownKeys) keys.add(k);
  if (keys.size) items.push(t("notes.unknown_keys", { keys: [...keys].join(", ") }));
  if (extras.notDrawn) items.push(t("chart.not_drawn", { count: extras.notDrawn }));
  if (extras.labelsOmitted) items.push(t("chart.labels_omitted", { count: extras.labelsOmitted }));
  if (record.networks.some(nameHasControl) && !extras.masked) items.push(t("notes.control_characters"));
  // Section 9: words for files as Linux 0.1.x writes them (D23).
  if (record.linux010) {
    if (record.networks.some((n) => n.hidden)) items.push(t("notes.linux010_hidden"));
    if (record.networks.some(looksEscaped) && !extras.masked) items.push(t("notes.linux010_escape"));
  }
  // Vendor provenance; a masked report shows no vendor at all (D30).
  if (extras.vendors && !extras.masked && record.networks.length) {
    const views = [...extras.vendors.values()];
    if (views.some((v) => v.kind === "derived" || v.kind === "derived_none")) items.push(t("notes.vendor_derived", { date: ouiMeta.source_fetched_utc.slice(0, 10) }));
    if (views.some((v) => v.kind === "file" || v.kind === "file_unread")) items.push(t("notes.vendor_file"));
  }
  return items;
}

export function notesSection(record: ScanRecord, extras: NotesExtras = {}, headingId = "notes-heading"): HTMLElement {
  const items = noteItems(record, extras);
  if (!items.length) items.push(t("notes.none"));
  return h("section", { class: "card notes", "aria-labelledby": headingId }, h("h2", { id: headingId }, t("notes.heading")), h("ul", {}, ...items.map((text) => h("li", {}, text))));
}
