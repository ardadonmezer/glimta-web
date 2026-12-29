/** The network table (docs/DECISIONS.md, D19, D25). Every cell is text; see dom.ts. */
import { t } from "../i18n";
import type { Masker } from "../mask";
import type { Coded } from "../reader/enums";
import { nullLabelReason } from "../reader/security";
import type { Field, NetworkRecord } from "../reader/types";
import type { VendorView } from "../vendor/resolve";
import { bandOf } from "./charts";
import { h, s } from "./dom";
import { codeText, fieldText, generationText, mhz, missingCell, missingText, signalClass, suiteText, utilisationPercent, dbm, barsText } from "./format";
import { hueColours } from "./hue";
import { BOXED_ROWS, nameIsDash, nameNode, nameText } from "./names";
import { vendorWords } from "./vendor";

export type SortKey = "signal" | "ssid" | "channel" | "bssid";
export const SORT_KEYS: SortKey[] = ["signal", "ssid", "channel", "bssid"];

const num = (f: Field<number>): number | undefined => (f.kind === "value" ? f.value : undefined);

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

export type ColumnKey = "ssid" | "bssid" | "vendor" | "band" | "channel" | "width" | "signal" | "security" | "mfp" | "generation" | "stations" | "utilisation" | "features" | "mld";
export const COLUMNS: ColumnKey[] = ["ssid", "bssid", "vendor", "band", "channel", "width", "signal", "security", "mfp", "generation", "stations", "utilisation", "features", "mld"];

/** A value, or one that cannot be used: the file carries the field either way. */
const hasValue = (f: Field<unknown>): boolean => f.kind === "value" || f.kind === "unusable";

/** Whether at least one row has something to show in the column (D19). */
function columnHasData(key: ColumnKey, n: NetworkRecord, vendors: Map<NetworkRecord, VendorView>): boolean {
  switch (key) {
    case "ssid":
    case "bssid":
      return true;
    case "vendor": {
      const v = vendors.get(n);
      return v?.kind === "file" || v?.kind === "derived" || v?.kind === "file_unusable";
    }
    case "band":
      return hasValue(n.band) || hasValue(n.freqMhz);
    case "channel":
      return hasValue(n.channel);
    case "width":
      return hasValue(n.widthMhz);
    case "signal":
      return hasValue(n.signalDbm);
    case "security":
      return hasValue(n.security) || (n.encrypted.kind === "value" && n.encrypted.value);
    case "mfp":
      return hasValue(n.mfp);
    case "generation":
      return hasValue(n.generation);
    case "stations":
      return hasValue(n.stationCount);
    case "utilisation":
      return hasValue(n.channelUtilisation);
    case "features":
      return hasValue(n.wps) || hasValue(n.rmNeighborReport) || hasValue(n.bssTransition) || hasValue(n.ft);
    case "mld":
      return hasValue(n.mldAddress) || hasValue(n.mloLinkId);
  }
}

export interface ColumnPlan {
  shown: ColumnKey[];
  hidden: ColumnKey[];
}

/** Columns with a value in at least one row stay; the rest are named in the notes. A masked report drops the vendor (D30). */
export function planColumns(networks: NetworkRecord[], vendors: Map<NetworkRecord, VendorView>, masked = false): ColumnPlan {
  const shown: ColumnKey[] = [];
  const hidden: ColumnKey[] = [];
  for (const key of COLUMNS) {
    if (masked && key === "vendor") continue;
    if (!networks.length || networks.some((n) => columnHasData(key, n, vendors))) shown.push(key);
    else hidden.push(key);
  }
  return { shown, hidden };
}

export const columnTitle = (key: ColumnKey): string => t(`table.${key}`);

export interface TableOptions {
  masker: Masker;
  vendors: Map<NetworkRecord, VendorView>;
  /** The colour each BSSID was drawn in, for the table dot. */
  hues: Map<string, number>;
  columns: ColumnKey[];
  /** The count before the band filter, for the caption. */
  total?: number;
  print: boolean;
  /** D44: the portrait print form, columns stacked by PORTRAIT_STACKS. */
  stacked?: boolean;
  linux010: boolean;
}

/**
 * D44: where the engine has no named pages, the printed table stays on
 * portrait pages; its columns stack into these groups, the first column of
 * each leading. Nothing is dropped.
 */
export const PORTRAIT_STACKS: ColumnKey[][] = [["ssid"], ["bssid", "vendor", "mld"], ["band", "channel", "width"], ["signal"], ["security", "mfp", "generation", "features"], ["stations", "utilisation"]];
/** D44: a name up to this many characters stays on one line in the portrait form; a longer one wraps at a space. */
export const PORTRAIT_NAME_ONE_LINE = 20;

/** The column groups a table shows: one per column, or the portrait stacks limited to the shown columns. */
function groupsOf(options: TableOptions): ColumnKey[][] {
  if (!options.stacked) return options.columns.map((c) => [c]);
  const groups = PORTRAIT_STACKS.map((g) => g.filter((c) => options.columns.includes(c))).filter((g) => g.length);
  // A column no stack names (none today) keeps its own group, at the end.
  for (const c of options.columns) if (!PORTRAIT_STACKS.some((g) => g.includes(c))) groups.push([c]);
  return groups;
}

const NUMERIC = new Set<ColumnKey>(["channel", "width", "stations", "utilisation"]);

export interface TableResult {
  table: HTMLTableElement;
  /** Whether any cell shows the em dash for "not recorded" (the legend is shown then). */
  dashes: boolean;
}

export function networkTable(networks: NetworkRecord[], options: TableOptions): TableResult {
  const head = h(
    "tr",
    {},
    ...groupsOf(options).map((g) =>
      g.length === 1
        ? h("th", { scope: "col", class: `col-${g[0]}${NUMERIC.has(g[0]!) ? " num" : ""}` }, columnTitle(g[0]!))
        : h("th", { scope: "col", class: `col-${g[0]} stack` }, ...g.map((c) => h("span", { class: "stack-line" }, columnTitle(c)))),
    ),
  );
  const total = options.total ?? networks.length;
  const state = { dashes: false, boxed: total <= BOXED_ROWS };
  const body = h("tbody", {}, ...networks.map((n) => row(n, options, state)));
  const caption = total === networks.length ? t("table.caption", { count: networks.length }) : t("table.caption_filtered", { shown: networks.length, count: total });
  return { table: h("table", { class: options.stacked ? "networks stacked" : "networks" }, h("caption", { class: "visually-hidden" }, caption), h("thead", {}, head), body), dashes: state.dashes };
}

function chip(text: string, cls: string, title?: string): HTMLElement {
  return h("span", { class: `chip ${cls}`, title }, text);
}

/** `text` with a line-break opportunity after the part `head` matches; the text itself is unchanged. */
function breakable(text: string, head: RegExp): Array<string | Node> {
  const first = head.exec(text)?.[0];
  return first ? [first, h("wbr"), text.slice(first.length)] : [text];
}

/** A label up to "WPA2/WPA3" stays on one line; a longer one may wrap after a slash or a hyphen (D59). */
const LABEL_ONE_LINE = 9;
function securityChip(label: string): HTMLElement {
  if (label.length <= LABEL_ONE_LINE) return chip(label, "chip-security");
  const parts = label.split(/(?<=[/-])/).flatMap((p, i) => (i ? [h("wbr"), p] : [p]));
  return h("span", { class: "chip chip-security chip-long" }, ...parts);
}

/** Four bars, `bars` of them filled in the class tone (tokens `signal.shared_class`); the count is the second cue. */
export function signalBars(value: number): SVGSVGElement {
  const c = signalClass(value);
  const svg = s("svg", { viewBox: "0 0 19 12", width: 19, height: 12, class: `sig-bars sig-${c.tone}`, role: "img", "aria-label": barsText(c), focusable: "false" });
  for (let i = 0; i < 4; i++) svg.append(s("rect", { x: i * 5, y: 9 - i * 3, width: 3.5, height: 3 + i * 3, rx: 0.5, class: i < c.bars ? "bar-on" : "bar-off" }));
  svg.append(s("title", {}, barsText(c)));
  return svg;
}

function row(n: NetworkRecord, options: TableOptions, state: { dashes: boolean; boxed: boolean }): HTMLTableRowElement {
  const { masker, columns } = options;
  const cells: Partial<Record<ColumnKey, HTMLTableCellElement>> = {};
  /** A cell for a missing value: the word, or the em dash for not recorded (D25). */
  const missing = (kind: Exclude<Field<unknown>["kind"], "value">, cls: string): HTMLTableCellElement => {
    const m = missingCell(kind);
    if (kind === "not_recorded") state.dashes = true;
    return h("td", { class: `${cls} missing`, title: m.title }, m.text);
  };
  const valueCell = <T>(f: Field<T>, cls: string, format: (v: T) => string, title?: string): HTMLTableCellElement =>
    f.kind === "value" ? h("td", { class: cls, title }, format(f.value)) : missing(f.kind, cls);

  // The table dot: the hue the network was drawn in (decorative; the name is the cue).
  const hue = options.hues.get(n.bssid);
  const dot =
    hue === undefined
      ? null
      : (() => {
          const svg = s("svg", { viewBox: "0 0 10 10", width: 10, height: 10, class: "hue-dot", "aria-hidden": "true", focusable: "false" });
          svg.append(s("circle", { cx: 5, cy: 5, r: 4, fill: hueColours.swatch(hue, options.print) }));
          return svg;
        })();
  const oneLine = options.stacked && nameText(n, masker).length <= PORTRAIT_NAME_ONE_LINE;
  const ssidCell = h("td", { class: oneLine ? "col-ssid wrap one-line" : "col-ssid wrap" }, dot, nameNode(n, masker, options.linux010, state.boxed));
  if (nameIsDash(n, masker)) state.dashes = true;
  if (n.associated.kind === "value" && n.associated.value) ssidCell.append(" ", chip(t("table.associated"), "chip-connected"));
  cells.ssid = ssidCell;

  cells.bssid = h("td", { class: "col-bssid mono" }, masker.ap(n.bssid));

  if (columns.includes("vendor")) {
    const w = vendorWords(options.vendors.get(n)!);
    if (!w.named && w.text.length === 1) state.dashes = true;
    const vendorCell = h("td", { class: w.named ? "col-vendor" : "col-vendor missing", title: w.named ? undefined : w.title }, h("span", { class: "ellipsis", title: w.named ? (w.title ? `${w.text} - ${w.title}` : w.text) : undefined }, w.text));
    // The marks sit under the name (D59).
    if (w.qualifiers.length) vendorCell.append(" ", h("span", { class: "vendor-marks" }, ...w.qualifiers.flatMap((q, i) => (i ? [" ", chip(q, "chip-qualifier", w.title)] : [chip(q, "chip-qualifier", w.title)]))));
    cells.vendor = vendorCell;
  }

  const bandCode = bandOf(n);
  if (n.band.kind === "value") cells.band = h("td", { class: "col-band" }, n.band.value.recognised ? chip(t("unit.ghz_band", { band: n.band.value.code }), `chip-band chip-band-${n.band.value.code.replace(".", "-")}`) : t("value.unknown"));
  else {
    cells.band = missing(n.band.kind, "col-band");
    if (bandCode) cells.band.title = [cells.band.title, t("table.band_from_freq", { band: bandCode })].filter(Boolean).join(". ");
  }

  cells.channel = valueCell(n.channel, "col-channel num", String, n.channelSource.kind === "value" ? t("table.channel_source", { source: n.channelSource.value.recognised ? t(`source.channel.${n.channelSource.value.code}`) : t("value.unknown") }) : undefined);

  const centre = n.centerFreqMhz.kind === "value" ? n.centerFreqMhz.value : undefined;
  const centre2 = n.centerFreq2Mhz.kind === "value" ? n.centerFreq2Mhz.value : undefined;
  const sourceWord = n.centerSource.kind === "value" ? (n.centerSource.value.recognised ? t(`source.center.${n.centerSource.value.code}`) : t("value.unknown")) : missingText(n.centerSource.kind);
  const widthTitle = centre !== undefined ? (centre2 !== undefined ? t("table.centre2", { centre: mhz(centre), centre2: mhz(centre2), source: sourceWord }) : t("table.centre", { centre: mhz(centre), source: sourceWord })) : undefined;
  cells.width = valueCell(n.widthMhz, "col-width num", mhz, widthTitle);

  if (n.signalDbm.kind === "value") {
    const signalCell = h("td", { class: "col-signal signal" });
    signalCell.append(signalBars(n.signalDbm.value), " ", h("span", { class: "sig-num mono" }, dbm(n.signalDbm.value)));
    cells.signal = signalCell;
  } else cells.signal = missing(n.signalDbm.kind, "col-signal signal");

  cells.security = securityCell(n, masker.masked, missing);
  cells.mfp = valueCell(n.mfp, "col-mfp", codeText);

  const generationTitle = n.generationIe.kind === "value" ? t("table.generation_basis", { ie: n.generationIe.value.recognised ? t(`source.generation.${n.generationIe.value.code}`) : t("value.unknown") }) : undefined;
  const ignored = n.generationIgnored.kind === "value" ? (n.generationIgnored.value.recognised ? t(`source.ignored.${n.generationIgnored.value.code}`) : t("value.unknown")) : undefined;
  const genTitle = [generationTitle, ignored].filter(Boolean).join(" ") || undefined;
  cells.generation = n.generation.kind === "value" ? h("td", { class: "col-generation", title: genTitle }, n.generation.value.recognised ? chip(generationText(n.generation.value), "chip-generation") : t("value.unknown")) : (() => {
    const c = missing(n.generation.kind, "col-generation");
    if (genTitle) c.title = c.title ? `${c.title}. ${genTitle}` : genTitle;
    return c;
  })();

  cells.stations = valueCell(n.stationCount, "col-stations num", String);
  cells.utilisation = valueCell(n.channelUtilisation, "col-utilisation num", (v) => t("unit.percent", { value: utilisationPercent(v) }), n.channelUtilisation.kind === "value" ? `${n.channelUtilisation.value}/255` : undefined);

  cells.features = featuresCell(n, missing);

  // MLO (4.3): the MLD address (masked mld_<n>) and the link id.
  if (n.mldAddress.kind === "value") {
    const link = n.mloLinkId.kind === "value" ? t("table.mlo_link", { id: n.mloLinkId.value }) : t("table.mlo_link_missing", { state: missingText(n.mloLinkId.kind) });
    cells.mld = h("td", { class: "col-mld mono" }, ...breakable(masker.mld(n.mldAddress.value), /^(?:[0-9a-f]{2}[:-]){3}/i), " ", h("span", { class: `secondary-inline${n.mloLinkId.kind === "value" ? " mlo-link" : ""}` }, `· ${link}`));
  } else cells.mld = missing(n.mldAddress.kind, "col-mld");

  return h("tr", { "data-bssid": masker.ap(n.bssid) }, ...groupsOf(options).map((g) => (g.length === 1 ? cells[g[0]!]! : stackCell(g, cells))));
}

/**
 * The four flags: the ones that are set, "none" only when every flag was
 * read, and by name each one the file gives no value for - the block may be
 * partial (4.4). All four without a value for one reason: that word alone.
 */
function featuresCell(n: NetworkRecord, missing: (kind: Exclude<Field<unknown>["kind"], "value">, cls: string) => HTMLTableCellElement): HTMLTableCellElement {
  const cls = "col-features wrap";
  const flags: Array<[string, Field<boolean>]> = [
    [t("table.flag_wps"), n.wps],
    ["802.11k", n.rmNeighborReport],
    ["802.11v", n.bssTransition],
    ["802.11r", n.ft],
  ];
  const set: string[] = [];
  const gaps = new Map<Exclude<Field<unknown>["kind"], "value">, string[]>();
  for (const [name, f] of flags) {
    if (f.kind !== "value") gaps.set(f.kind, [...(gaps.get(f.kind) ?? []), name]);
    else if (f.value) set.push(name);
  }
  for (const [kind, names] of gaps) if (names.length === flags.length) return missing(kind, cls);
  if (!gaps.size) return h("td", { class: cls }, set.length ? set.join(", ") : t("table.flags_none"));
  const parts = [...gaps].map(([kind, names]) => t("table.flags_missing", { state: missingText(kind), names: names.join(", ") }));
  return h("td", { class: cls }, [...(set.length ? [set.join(", ")] : []), ...parts].join("; "));
}

/** D44: one cell holding the group's cells as lines; every line after the first names its column. */
function stackCell(group: ColumnKey[], cells: Partial<Record<ColumnKey, HTMLTableCellElement>>): HTMLTableCellElement {
  const td = h("td", { class: `col-${group[0]} stack` });
  group.forEach((c, i) => {
    const cell = cells[c]!;
    const line = h("div", { class: `stack-line stack-${c}${cell.classList.contains("missing") ? " missing" : ""}${cell.classList.contains("mono") ? " mono" : ""}`, title: cell.title || undefined });
    if (i > 0) line.append(h("span", { class: "stack-label" }, columnTitle(c)), " ");
    line.append(...cell.childNodes);
    td.append(line);
  });
  return td;
}

/** 5.3: the label as written; a null label beside encrypted is "encrypted, type unknown", explained by 5.3a. */
function securityCell(n: NetworkRecord, masked: boolean, missing: (kind: Exclude<Field<unknown>["kind"], "value">, cls: string) => HTMLTableCellElement): HTMLTableCellElement {
  const suites = (f: Field<Coded[]>): string => (f.kind === "value" ? (f.value.length ? f.value.map((c) => suiteText(c, masked)).join(", ") : t("table.suites_none")) : missingText(f.kind));
  const groupCipher = n.groupCipher.kind === "value" ? suiteText(n.groupCipher.value, masked) : missingText(n.groupCipher.kind);
  const title = [n.akmSuites, n.pairwiseCiphers, n.groupCipher].some((f) => f.kind === "value") ? t("table.suites", { akm: suites(n.akmSuites), pairwise: suites(n.pairwiseCiphers), group: groupCipher }) : undefined;
  if (n.security.kind === "value") {
    return h("td", { class: "col-security", title }, n.security.value.recognised ? securityChip(n.security.value.code) : t("value.unknown"));
  }
  if (n.security.kind === "unread" && n.encrypted.kind === "value" && n.encrypted.value) {
    const reason = nullLabelReason(n);
    const why = reason ? t(`security.null_${reason}`) : undefined;
    return h("td", { class: "col-security", title: [why, title].filter(Boolean).join(" ") || undefined }, t("value.encrypted_type_unknown"));
  }
  return missing(n.security.kind, "col-security");
}
