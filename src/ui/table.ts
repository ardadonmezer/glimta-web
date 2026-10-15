/** The network table (docs/DECISIONS.md, D19). Every cell is text; see dom.ts. */
import { t } from "../i18n";
import type { Masker } from "../mask";
import type { Coded } from "../reader/enums";
import type { Field, NetworkRecord } from "../reader/types";
import { bandOf, nameOf } from "./charts";
import { h, s } from "./dom";
import { codeText, dbm, fieldText, generationText, mhz, missingText, signalClass, utilisationPercent, yesNo } from "./format";
import { resolveVendor } from "../vendor/resolve";
import { vendorWords } from "./vendor";

export type SortKey = "signal" | "ssid" | "channel" | "bssid";
export const SORT_KEYS: SortKey[] = ["signal", "ssid", "channel", "bssid"];

const num = (f: Field<number>): number | undefined => (f.kind === "value" ? f.value : undefined);

/** A coded field as text, or the word for its missing state. */
const codeOrMissing = (f: Field<Coded>): string => (f.kind === "value" ? codeText(f.value) : missingText(f.kind));
const listOrMissing = (f: Field<string[]>): string => (f.kind === "value" ? f.value.join(", ") : missingText(f.kind));

/** Unknown values sort last whichever key is chosen. */
export function sortNetworks(networks: NetworkRecord[], key: SortKey): NetworkRecord[] {
  const copy = [...networks];
  const last = (a: number | undefined, b: number | undefined, desc: boolean): number => {
    if (a === undefined && b === undefined) return 0;
    if (a === undefined) return 1;
    if (b === undefined) return -1;
    return desc ? b - a : a - b;
  };
  switch (key) {
    case "signal":
      return copy.sort((a, b) => last(num(a.signalDbm), num(b.signalDbm), true));
    case "channel":
      return copy.sort((a, b) => last(num(a.freqMhz), num(b.freqMhz), false));
    case "bssid":
      return copy.sort((a, b) => a.bssid.localeCompare(b.bssid));
    case "ssid":
      return copy.sort((a, b) => {
        const an = a.ssid.kind === "value" && !a.hidden ? a.ssid.value : undefined;
        const bn = b.ssid.kind === "value" && !b.hidden ? b.ssid.value : undefined;
        if (an === undefined && bn === undefined) return 0;
        if (an === undefined) return 1;
        if (bn === undefined) return -1;
        return an.localeCompare(bn);
      });
  }
}

export type ColumnKey = "ssid" | "bssid" | "vendor" | "band" | "channel" | "width" | "signal" | "security" | "mfp" | "generation" | "stations" | "utilisation" | "features";
export const COLUMNS: ColumnKey[] = ["ssid", "bssid", "vendor", "band", "channel", "width", "signal", "security", "mfp", "generation", "stations", "utilisation", "features"];

const hasValue = (f: Field<unknown>): boolean => f.kind === "value";

/** Whether at least one row has something to show in the column (D19). */
const COLUMN_HAS_DATA: Record<ColumnKey, (n: NetworkRecord) => boolean> = {
  ssid: () => true,
  bssid: () => true,
  vendor: (n) => resolveVendor(n).kind !== "unknown",
  band: (n) => hasValue(n.band) || hasValue(n.freqMhz),
  channel: (n) => hasValue(n.channel),
  width: (n) => hasValue(n.widthMhz),
  signal: (n) => hasValue(n.signalDbm),
  security: (n) => hasValue(n.security) || (n.encrypted.kind === "value" && n.encrypted.value),
  mfp: (n) => hasValue(n.mfp),
  generation: (n) => hasValue(n.generation),
  stations: (n) => hasValue(n.stationCount),
  utilisation: (n) => hasValue(n.channelUtilisation),
  features: (n) => hasValue(n.wps) || hasValue(n.rmNeighborReport) || hasValue(n.bssTransition) || hasValue(n.ft),
};

export interface ColumnPlan {
  shown: ColumnKey[];
  hidden: ColumnKey[];
}

/** Columns with a value in at least one row stay; the rest are named in the notes. */
export function planColumns(networks: NetworkRecord[]): ColumnPlan {
  const shown: ColumnKey[] = [];
  const hidden: ColumnKey[] = [];
  for (const key of COLUMNS) {
    if (!networks.length || networks.some((n) => COLUMN_HAS_DATA[key](n))) shown.push(key);
    else hidden.push(key);
  }
  return { shown, hidden };
}

export const columnTitle = (key: ColumnKey): string => t(`table.${key}`);

export interface TableOptions {
  masker: Masker;
  /** Collects the BSSIDs whose vendor the viewer looked up, for the notes. */
  lookedUp?: Set<string>;
  columns: ColumnKey[];
  /** The count before the band filter, for the caption. */
  total?: number;
}

const NUMERIC = new Set<ColumnKey>(["channel", "width", "stations", "utilisation"]);

export function networkTable(networks: NetworkRecord[], options: TableOptions): HTMLTableElement {
  const head = h("tr", {}, ...options.columns.map((c) => h("th", { scope: "col", class: `col-${c}${NUMERIC.has(c) ? " num" : ""}` }, columnTitle(c))));
  const body = h("tbody", {}, ...networks.map((n) => row(n, options)));
  const total = options.total ?? networks.length;
  const caption = total === networks.length ? t("table.caption", { count: networks.length }) : t("table.caption_filtered", { shown: networks.length, count: total });
  return h("table", { class: "networks" }, h("caption", { class: "visually-hidden" }, caption), h("thead", {}, head), body);
}

function cell(text: string, attrs?: Record<string, string | undefined>): HTMLTableCellElement {
  return h("td", attrs, text);
}

function chip(text: string, cls: string): HTMLElement {
  return h("span", { class: `chip ${cls}` }, text);
}

/** A small decorative bar beside the number; the number and the word carry the meaning. */
function signalBar(value: number, cls: string): SVGSVGElement {
  const fraction = Math.max(0.06, Math.min(1, (value + 95) / 65));
  const svg = s("svg", { viewBox: "0 0 48 6", width: 48, height: 6, class: `sig-bar sig-${cls}`, "aria-hidden": "true", focusable: "false" });
  svg.append(s("rect", { x: 0, y: 0, width: 48, height: 6, rx: 3, class: "sig-track" }), s("rect", { x: 0, y: 0, width: (48 * fraction).toFixed(1), height: 6, rx: 3, class: "sig-fill" }));
  return svg;
}

function row(n: NetworkRecord, { masker, lookedUp, columns }: TableOptions): HTMLTableRowElement {
  const cells: Partial<Record<ColumnKey, HTMLTableCellElement>> = {};

  const name = nameOf(n, masker);
  const ssidCell = h("td", { class: n.hidden ? "col-ssid hidden-ssid wrap" : "col-ssid wrap" }, h("span", { class: "net-name" }, name));
  if (n.associated.kind === "value" && n.associated.value) ssidCell.append(" ", chip(t("table.associated"), "chip-connected"));
  cells.ssid = ssidCell;

  cells.bssid = cell(masker.mac(n.bssid), { class: "col-bssid mono" });

  const vendor = vendorWords(n);
  if (vendor.lookedUp) lookedUp?.add(n.bssid);
  // The qualifier ("inferred", "*") is the honesty marker: it stays outside the ellipsised name.
  const vendorCell = h("td", { class: "col-vendor" }, h("span", { class: "ellipsis", title: vendor.title ? `${vendor.name} - ${vendor.title}` : vendor.name }, vendor.name));
  if (vendor.qualifier) vendorCell.append(" ", h("span", { class: "chip chip-qualifier", title: vendor.title }, vendor.qualifier));
  cells.vendor = vendorCell;

  const bandCode = bandOf(n);
  cells.band = h("td", { class: "col-band" }, n.band.kind === "value" && !n.band.value.recognised ? t("value.unknown_source") : bandCode ? chip(t("unit.ghz_band", { band: bandCode }), `chip-band chip-band-${bandCode.replace(".", "-")}`) : fieldText(n.band, () => ""));

  const channelTitle = n.channelSource.kind === "value" ? t("table.channel_source", { source: codeText(n.channelSource.value) }) : undefined;
  cells.channel = cell(fieldText(n.channel, String), { class: "col-channel num", title: channelTitle });

  const widthTitle = n.centerFreqMhz.kind === "value" ? t("table.centre", { centre: mhz(n.centerFreqMhz.value), source: codeOrMissing(n.centerSource) }) : undefined;
  cells.width = cell(fieldText(n.widthMhz, mhz), { class: "col-width num", title: widthTitle });

  const signalCls = n.signalDbm.kind === "value" ? signalClass(n.signalDbm.value) : undefined;
  const signalCell = h("td", { class: signalCls ? `col-signal signal signal-${signalCls}` : "col-signal signal" });
  if (n.signalDbm.kind === "value" && signalCls) {
    signalCell.append(signalBar(n.signalDbm.value, signalCls), h("span", { class: "sig-num mono" }, dbm(n.signalDbm.value)), " ", h("span", { class: "signal-word" }, t(`signal.${signalCls}`)));
  } else signalCell.append(fieldText(n.signalDbm, dbm));
  cells.signal = signalCell;

  let security: string;
  if (n.security.kind === "value") security = n.security.value;
  else if (n.security.kind === "unknown" && n.encrypted.kind === "value" && n.encrypted.value) security = t("value.encrypted_type_unknown");
  else security = fieldText(n.security, String);
  const securityTitle = n.akmSuites.kind === "value" && n.akmSuites.value.length ? t("table.suites", { akm: n.akmSuites.value.join(", "), pairwise: listOrMissing(n.pairwiseCiphers) }) : undefined;
  cells.security = h("td", { class: "col-security", title: securityTitle }, n.security.kind === "value" ? chip(security, "chip-security") : security);

  cells.mfp = cell(fieldText(n.mfp, codeText), { class: "col-mfp" });

  const generationTitle = n.generationIe.kind === "value" ? t("table.generation_basis", { ie: codeText(n.generationIe.value) }) : undefined;
  cells.generation = h("td", { class: "col-generation", title: generationTitle }, n.generation.kind === "value" ? chip(generationText(n.generation.value), "chip-generation") : fieldText(n.generation, generationText));

  cells.stations = cell(fieldText(n.stationCount, String), { class: "col-stations num" });

  const utilisation = n.channelUtilisation.kind === "value" ? t("unit.percent", { value: utilisationPercent(n.channelUtilisation.value) }) : missingText(n.channelUtilisation.kind);
  cells.utilisation = cell(utilisation, { class: "col-utilisation num", title: n.channelUtilisation.kind === "value" ? `${n.channelUtilisation.value}/255` : undefined });

  const features: string[] = [];
  if (n.wps.kind === "value" && n.wps.value) features.push(t("table.flag_wps"));
  if (n.rmNeighborReport.kind === "value" && n.rmNeighborReport.value) features.push("802.11k");
  if (n.bssTransition.kind === "value" && n.bssTransition.value) features.push("802.11v");
  if (n.ft.kind === "value" && n.ft.value) features.push("802.11r");
  const featuresText = features.length ? features.join(", ") : n.wps.kind === "value" ? t("table.flags_none") : missingText(n.wps.kind);
  cells.features = cell(featuresText, { class: "col-features wrap" });

  return h("tr", { "data-bssid": n.bssid }, ...columns.map((c) => cells[c]!));
}

export { yesNo };
