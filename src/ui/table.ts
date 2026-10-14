/** The network table. Every cell is text; see dom.ts. */
import { t } from "../i18n";
import type { Masker } from "../mask";
import type { Coded } from "../reader/enums";
import type { Field, NetworkRecord } from "../reader/types";
import { resolveVendor } from "../vendor/resolve";
import { nameOf } from "./charts";
import { h } from "./dom";
import { codeText, dbm, fieldText, generationText, mhz, missingText, signalClass, utilisationPercent, yesNo } from "./format";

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

const COLUMNS = ["ssid", "bssid", "vendor", "band", "channel", "width", "signal", "security", "mfp", "generation", "stations", "utilisation", "features"] as const;

export interface TableOptions {
  masker: Masker;
  /** Collects the BSSIDs whose vendor the viewer looked up, for the notes. */
  lookedUp?: Set<string>;
}

export function networkTable(networks: NetworkRecord[], options: TableOptions): HTMLTableElement {
  const head = h("tr", {}, ...COLUMNS.map((c) => h("th", { scope: "col" }, t(`table.${c}`))));
  const body = h("tbody", {}, ...networks.map((n) => row(n, options)));
  return h(
    "table",
    { class: "networks" },
    h("caption", {}, t("table.caption", { count: networks.length })),
    h("thead", {}, head),
    body,
  );
}

function cell(text: string, attrs?: Record<string, string | undefined>): HTMLTableCellElement {
  return h("td", attrs, text);
}

function row(n: NetworkRecord, { masker, lookedUp }: TableOptions): HTMLTableRowElement {
  const name = nameOf(n, masker);
  const ssidCell = h("td", { class: n.hidden ? "hidden-ssid wrap" : "wrap" }, name);
  if (n.associated.kind === "value" && n.associated.value) {
    ssidCell.append(" ", h("span", { class: "badge" }, t("table.associated")));
  }

  const vendor = resolveVendor(n);
  let vendorText: string;
  let vendorTitle: string | undefined;
  switch (vendor.kind) {
    case "name":
      vendorText = vendor.name;
      if (!vendor.fromFile) {
        vendorText += " *";
        lookedUp?.add(n.bssid);
        vendorTitle = t("vendor.basis.viewer");
      } else if (!vendor.basis.recognised) {
        vendorTitle = t("value.unknown_source");
      } else if (vendor.basis.code === "inferred-from-bssid") {
        vendorText += ` (${t("vendor.inferred")})`;
        vendorTitle = t("vendor.basis.inferred");
      } else {
        vendorTitle = t("vendor.basis.oui");
      }
      break;
    case "local":
      vendorText = t("vendor.local");
      break;
    case "unknown":
      vendorText = t("value.unknown");
      break;
  }

  const channel = fieldText(n.channel, String);
  const channelTitle = n.channelSource.kind === "value" ? t("table.channel_source", { source: codeText(n.channelSource.value) }) : undefined;
  const width = fieldText(n.widthMhz, mhz);
  const widthTitle =
    n.centerFreqMhz.kind === "value"
      ? t("table.centre", { centre: mhz(n.centerFreqMhz.value), source: codeOrMissing(n.centerSource) })
      : undefined;

  const signalText = fieldText(n.signalDbm, dbm);
  const signalCls = n.signalDbm.kind === "value" ? signalClass(n.signalDbm.value) : undefined;
  const signalCell = h("td", { class: signalCls ? `signal signal-${signalCls}` : "signal" }, signalText);
  if (signalCls) signalCell.append(" ", h("span", { class: "signal-word" }, t(`signal.${signalCls}`)));

  let security: string;
  if (n.security.kind === "value") security = n.security.value;
  else if (n.security.kind === "unknown" && n.encrypted.kind === "value" && n.encrypted.value) security = t("value.encrypted_type_unknown");
  else security = fieldText(n.security, String);
  const securityTitle =
    n.akmSuites.kind === "value" && n.akmSuites.value.length
      ? t("table.suites", { akm: n.akmSuites.value.join(", "), pairwise: listOrMissing(n.pairwiseCiphers) })
      : undefined;

  const generation = fieldText(n.generation, generationText);
  const generationTitle =
    n.generationIe.kind === "value" ? t("table.generation_basis", { ie: codeText(n.generationIe.value) }) : undefined;

  const utilisation =
    n.channelUtilisation.kind === "value"
      ? t("unit.percent", { value: utilisationPercent(n.channelUtilisation.value) })
      : missingText(n.channelUtilisation.kind);
  const utilisationTitle = n.channelUtilisation.kind === "value" ? `${n.channelUtilisation.value}/255` : undefined;

  const features: string[] = [];
  if (n.wps.kind === "value" && n.wps.value) features.push(t("table.flag_wps"));
  if (n.rmNeighborReport.kind === "value" && n.rmNeighborReport.value) features.push("802.11k");
  if (n.bssTransition.kind === "value" && n.bssTransition.value) features.push("802.11v");
  if (n.ft.kind === "value" && n.ft.value) features.push("802.11r");
  const featuresText = features.length ? features.join(", ") : n.wps.kind === "value" ? t("table.flags_none") : missingText(n.wps.kind);

  return h(
    "tr",
    {},
    ssidCell,
    cell(masker.mac(n.bssid), { class: "mono" }),
    cell(vendorText, { title: vendorTitle, class: "wrap" }),
    cell(fieldText(n.band, (b) => (b.recognised ? t("unit.ghz_band", { band: b.code }) : t("value.unknown_source")))),
    cell(channel, { title: channelTitle }),
    cell(width, { title: widthTitle }),
    signalCell,
    cell(security, { title: securityTitle, class: "wrap" }),
    cell(fieldText(n.mfp, codeText)),
    cell(generation, { title: generationTitle }),
    cell(fieldText(n.stationCount, String)),
    cell(utilisation, { title: utilisationTitle }),
    cell(featuresText, { class: "wrap" }),
  );
}

export { yesNo };
