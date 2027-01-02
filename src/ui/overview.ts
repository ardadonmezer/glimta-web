/**
 * The scan info section (docs/DECISIONS.md, D16, D17, D23): the details
 * card, the overview tiles and the two distribution bars. Everything shown
 * is a field of the file, a count of its networks, or what the contract lets
 * a reader derive (5.3c); nothing is inferred.
 */
import { t } from "../i18n";
import type { Masker } from "../mask";
import { sourceOf } from "../reader/enums";
import { securityConsistency } from "../reader/security";
import type { NetworkRecord, ScanRecord } from "../reader/types";
import { BANDS_IN_ORDER, bandOf } from "./charts";
import { h, s } from "./dom";
import { barsText, codeText, dbm, fieldText, fileSize, generationText, localTime, maskedStamp, missingText, signalClass } from "./format";
import { icon } from "./icons";
import { markedText, nameText } from "./names";

export interface DetailsOptions {
  masker: Masker;
  masked: boolean;
  file: { name: string; size: number } | undefined;
}

type Row = { icon: Parameters<typeof icon>[0]; label: string; value: string; mono?: boolean; secondary?: string; badge?: string };

/** 3.1: the source as written; an origin outside the closed list is "unknown". Masked: the origin only (D30, D62). */
function sourceText(source: string, masker: Masker): string {
  const { origin, detail } = sourceOf(source);
  if (origin.recognised) return masker.source(source);
  return masker.masked || detail === undefined ? t("value.unknown") : `${t("value.unknown")}:${detail}`;
}

/** The key/value card. Only fields the file carries make a row. */
export function detailsCard(record: ScanRecord, { masker, masked, file }: DetailsOptions): HTMLElement {
  const rows: Row[] = [];
  // The file name can name a place; a masked report leaves it out (D16).
  if (file && !masked) rows.push({ icon: "file", label: t("header.file"), value: file.name, mono: true, secondary: fileSize(file.size) });
  // A masked report is meant to travel: it carries the stamp as written (when it is one, D79), not the printing machine's zone.
  const when = masked ? { local: undefined, date: undefined } : localTime(record.scannedAt);
  rows.push(
    when.local
      ? { icon: "clock", label: t("header.scanned_local"), value: when.local, mono: true, secondary: t("header.scanned_written", { iso: record.scannedAt }) }
      : { icon: "clock", label: t("header.scanned_at"), value: masked ? maskedStamp(record.scannedAt) : record.scannedAt, mono: true },
  );
  rows.push({
    icon: "chip",
    label: t("header.platform"),
    value: record.sourcePlatform.recognised ? record.sourcePlatform.code : t("value.unknown"),
    mono: true,
  });
  rows.push({
    icon: "layers",
    label: t("header.schema"),
    value:
      record.originalSchemaVersion === record.schemaVersion
        ? String(record.schemaVersion)
        : t("header.schema_upgraded", { version: record.schemaVersion, original: record.originalSchemaVersion }),
    mono: true,
    badge: t("header.schema_supported"),
  });
  if (record.interface.kind !== "not_recorded") {
    rows.push({ icon: "radio", label: t("header.interface"), value: record.interface.kind === "value" ? masker.card(record.interface.value) : missingText(record.interface.kind), mono: true });
  }
  if (record.source.kind !== "not_recorded") {
    rows.push({ icon: "tag", label: t("header.source"), value: record.source.kind === "value" ? sourceText(record.source.value, masker) : missingText(record.source.kind), mono: true });
  }
  rows.push({ icon: "hash", label: t("header.networks"), value: String(record.networks.length), mono: true });

  const dl = h("dl", { class: "details-grid" });
  for (const row of rows) {
    const dt = h("dt", {}, icon(row.icon), h("span", {}, row.label));
    const dd = h("dd", {}, h("span", { class: row.mono ? "value mono" : "value" }, ...markedText(row.value)));
    if (row.badge) dd.append(" ", h("span", { class: "chip chip-ok" }, row.badge));
    if (row.secondary) dd.append(h("span", { class: "secondary" }, row.secondary));
    dl.append(dt, dd);
  }
  const card = h(
    "section",
    { class: "card details", "aria-labelledby": "details-heading" },
    h("h2", { id: "details-heading" }, t("header.heading")),
    dl,
  );
  if (masked) card.append(h("p", { class: "masked-note" }, t("print.masked_note")));
  return card;
}

const signalOf = (n: NetworkRecord): number | undefined => (n.signalDbm.kind === "value" ? n.signalDbm.value : undefined);

/** One centred tile: a small label, the figure, a small line under it (D57). `small`: the value is words, not a figure. */
export function tile(label: string, value: string | Node, detail?: string, cls = "", small = false): HTMLElement {
  return h("div", { class: `tile ${cls}`.trim() }, h("span", { class: "tile-label" }, label), h("span", { class: small ? "tile-value tile-words" : "tile-value" }, value), detail ? h("span", { class: "tile-detail" }, detail) : null);
}

/** The overview (D57): a row of equal tiles, counts and facts straight from the networks, then the Connected card. */
export function overviewTiles(record: ScanRecord, masker: Masker): HTMLElement {
  const nets = record.networks;
  const tiles = h("div", { class: "tiles" }, tile(t("overview.total"), String(nets.length), t("overview.total_detail")));
  for (const band of BANDS_IN_ORDER) {
    const count = nets.filter((n) => bandOf(n) === band).length;
    tiles.append(tile(t("overview.band", { band }), String(count), t(count === 1 ? "overview.band_detail_one" : "overview.band_detail")));
  }
  let strongest: NetworkRecord | undefined;
  for (const n of nets) {
    const v = signalOf(n);
    if (v !== undefined && (strongest === undefined || v > signalOf(strongest)!)) strongest = n;
  }
  if (strongest) {
    const v = signalOf(strongest)!;
    tiles.append(tile(t("overview.strongest"), dbm(v), `${nameText(strongest, masker)} · ${barsText(signalClass(v))}`, "tile-strongest"));
  } else if (nets.length) {
    tiles.append(tile(t("overview.strongest"), t("overview.no_signal"), undefined, "tile-strongest", true));
  }
  return h("section", { class: "overview", "aria-labelledby": "overview-heading" }, h("h2", { id: "overview-heading" }, t("overview.heading")), tiles, connectedCard(record, masker));
}

const bandText = (n: NetworkRecord): string => {
  const band = bandOf(n);
  return band ? t("overview.band", { band }) : t("overview.band_missing", { state: n.band.kind === "value" ? t("value.unknown") : missingText(n.band.kind) });
};

/** The Connected card (D57): the name, one section per link, and the security of the own network. */
function connectedCard(record: ScanRecord, masker: Masker): HTMLElement | null {
  // Several BSSes may be associated (MLO links, 3.2): every one is listed.
  const connected = record.networks.filter((n) => n.associated.kind === "value" && n.associated.value);
  // None: no card and no statement. Producers still write false where they do not know the link (L9-26).
  if (!connected.length) return null;
  // The key missing on any BSS: the links shown may not be all of them, so their number is not given as a total (3.2, D64).
  const partial = record.networks.some((n) => n.associated.kind !== "value");
  const part = (cls: string, ...children: Array<HTMLElement | null>): HTMLElement => h("div", { class: `conn-part ${cls}` }, ...children);
  const names = [...new Set(connected.map((n) => nameText(n, masker)))].join(", ");
  return h(
    "div",
    { class: "connected-card" },
    part("conn-network", h("span", { class: "tile-label" }, connected.length > 1 && !partial ? t("overview.connected_links", { count: connected.length }) : t("overview.connected")), h("span", { class: "conn-value conn-name" }, names), partial ? h("span", { class: "conn-note" }, t("overview.other_links")) : null),
    ...connected.map((n) =>
      part(
        "conn-link",
        h("span", { class: "tile-label" }, t("overview.connected_link", { band: bandText(n), channel: fieldText(n.channel, String) })),
        h("span", { class: "conn-value" }, fieldText(n.signalDbm, dbm)),
      ),
    ),
    securityPart(record),
  );
}

/** The bands of `some`, each with "(n of total BSS)" when only part of that band's BSSes in `group` is meant. */
function bandList(some: NetworkRecord[], group: NetworkRecord[]): string {
  return [...new Set(some.map(bandText))]
    .map((band) => {
      const n = some.filter((x) => bandText(x) === band).length;
      const total = group.filter((x) => bandText(x) === band).length;
      return n === total ? band : t("overview.band_part", { band, n, total });
    })
    .join(", ");
}

/** Networks by the text a reader sees for them, in record order. */
function groupByText(nets: NetworkRecord[], text: (n: NetworkRecord) => string): Map<string, NetworkRecord[]> {
  const out = new Map<string, NetworkRecord[]>();
  for (const n of nets) out.set(text(n), [...(out.get(text(n)) ?? []), n]);
  return out;
}

/** Why labels are missing, each reason once. */
const statesOf = (nets: NetworkRecord[]): string => [...new Set(nets.map(securityText))].join(" / ");

/** The own network's security. The verdict is 5.3c's (reader/security.ts); this only words it. */
function securityPart(record: ScanRecord): HTMLElement | null {
  const c = securityConsistency(record);
  if (c.result === "unknown") {
    if (c.reason !== "no_label") return null;
    const count = c.group.length;
    return h("div", { class: "conn-part conn-security conn-unknown" }, h("span", { class: "tile-label" }, t("overview.own_security")), h("span", { class: "conn-value" }, t("overview.security_not_compared")), h("span", { class: "conn-note" }, t("overview.security_missing", { missing: count, state: statesOf(c.group), count })));
  }
  // The connected BSS's label; when the file does not record it, the one the others agree on (D64).
  const shown = c.compared.includes(c.own) ? c.own : c.compared.find((n) => c.result === "consistent" || !c.differing.includes(n))!;
  const label = securityText(shown);
  const same = c.result === "consistent" && c.compared.length > 1 && shown.security.kind === "value";
  const missing = c.group.length - c.compared.length;
  // Why a label is missing: the key is absent, or its value cannot be used (D70).
  const state = statesOf(c.group.filter((n) => !c.compared.includes(n)));
  const notes: string[] = [];
  if (c.result !== "consistent") {
    // For an expected 6 GHz difference, only what is not the shown label; an inconsistent group lists all 5.3c names.
    const listed = c.result === "expected_6ghz" ? c.differing.filter((n) => securityText(n) !== label) : c.differing;
    for (const [text, nets] of groupByText(listed, securityText)) notes.push(t(new Set(nets.map(bandText)).size > 1 ? "overview.differ" : "overview.differs", { bands: bandList(nets, c.group), label: text }));
    const rest = securityText(c.compared.find((n) => !c.differing.includes(n))!);
    if (c.differing.includes(shown) && rest !== label) notes.push(t(c.result === "expected_6ghz" ? "overview.other_bands" : "overview.common_label", { label: rest }));
    if (c.result === "expected_6ghz") notes.push(t("overview.expected_6ghz"));
  }
  if (missing && !same) notes.push(t("overview.security_missing", { missing, state, count: c.group.length }));
  // MFP is no part of 5.3c: one value only when every BSS of the group has it.
  const mfps = groupByText(c.group, (n) => fieldText(n.mfp, codeText));
  const mfp = mfps.size === 1 ? [...mfps.keys()][0]! : [...mfps].map(([value, nets]) => t("overview.mfp_on", { value, bands: bandList(nets, c.group) })).join("; ");
  return h(
    "div",
    { class: `conn-part conn-security conn-${c.result}` },
    h("span", { class: "tile-label" }, !same ? t("overview.own_security") : missing ? t("overview.own_security_same_part", { same: c.compared.length, count: c.group.length, missing, state }) : t("overview.own_security_same", { count: c.group.length })),
    h("span", { class: "conn-value" }, label),
    notes.length ? h("span", { class: c.result === "inconsistent" ? "conn-note warn-text" : "conn-note" }, notes.join(" · ")) : null,
    h("span", { class: "conn-note conn-mfp" }, t("overview.mfp", { value: mfp })),
  );
}

export interface Segment {
  label: string;
  count: number;
}

/** Networks by Wi-Fi generation, in generation order, then unknown and not recorded. */
export function generationSegments(nets: NetworkRecord[]): Segment[] {
  const counts = new Map<string, number>();
  const bump = (k: string): void => void counts.set(k, (counts.get(k) ?? 0) + 1);
  for (const n of nets) {
    if (n.generation.kind === "value") bump(generationText(n.generation.value));
    else bump(missingText(n.generation.kind));
  }
  const order = (k: string): number => {
    const m = /(\d+)$/.exec(k);
    return m ? Number(m[1]) : 100;
  };
  return [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => order(a.label) - order(b.label) || a.label.localeCompare(b.label));
}

/** The security label as the table words it (5.3, D25). */
function securityText(n: NetworkRecord): string {
  if (n.security.kind === "unread" && n.encrypted.kind === "value" && n.encrypted.value) return t("value.encrypted_type_unknown");
  return fieldText(n.security, codeText);
}

/** Networks by the security string exactly as the file writes it (D17), most common first. */
export function securitySegments(nets: NetworkRecord[]): Segment[] {
  const counts = new Map<string, number>();
  for (const n of nets) {
    const k = securityText(n);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

const BAR_H = 28;
/** The bar width in print: half the page minus the grid gap and the block padding. */
export const PRINT_BAR_WIDTH = 316;
/** Eight fills: solid, two stripe angles at two densities, dots, cross-hatch, and a dim solid. */
const PATTERNS = 8;
/** 7 px per character at 11 px: a conservative width so a label is only drawn inside a segment that holds it. */
const CHAR_W = 7;

/**
 * One horizontal stacked bar. Every segment has a pattern and a lightness
 * step (identity never by colour alone), a label and a count drawn inside
 * when they fit, and always a row of pills under the bar with every label
 * and count, so the bar is a picture of the pills, never the only source.
 */
/** The i-th fill pattern; the same drawing serves the bar and the pill key beside it. */
function patternDef(id: string, i: number): SVGPatternElement {
  const angle = [0, 45, 135, 45, 135, 0, 45, 0][i] ?? 0;
  const p = s("pattern", { id, patternUnits: "userSpaceOnUse", width: 8, height: 8, patternTransform: `rotate(${angle})`, class: `pat pat-${i}` });
  p.append(s("rect", { width: 8, height: 8, class: "pat-bg" }));
  switch (i) {
    case 1:
    case 2:
      p.append(s("path", { d: "M0 4h8", class: "pat-fg" }));
      break;
    case 3:
    case 4:
      p.append(s("path", { d: "M0 2h8M0 6h8", class: "pat-fg" }));
      break;
    case 5:
      p.append(s("circle", { cx: 4, cy: 4, r: 1.6, class: "pat-fg pat-dot" }));
      break;
    case 6:
      p.append(s("path", { d: "M0 4h8M4 0v8", class: "pat-fg" }));
      break;
    default:
      break;
  }
  return p;
}

/** A 12 x 12 key drawn with the segment's own pattern, so it prints without backgrounds. */
function pillKey(id: string, i: number): SVGSVGElement {
  const svg = s("svg", { viewBox: "0 0 12 12", width: 12, height: 12, class: `pill-key seg-${i}`, "aria-hidden": "true", focusable: "false" });
  const defs = s("defs");
  defs.append(patternDef(id, i));
  svg.append(defs, s("rect", { width: 12, height: 12, rx: 2, fill: `url(#${id})`, class: "seg-fill" }), s("rect", { x: 0.5, y: 0.5, width: 11, height: 11, rx: 2, class: "seg-edge" }));
  return svg;
}

export function distributionBar(id: string, title: string, segments: Segment[], width: number): HTMLElement {
  const BAR_W = Math.max(120, Math.floor(width));
  const total = segments.reduce((sum, seg) => sum + seg.count, 0);
  const svg = s("svg", { viewBox: `0 0 ${BAR_W} ${BAR_H}`, width: BAR_W, height: BAR_H, class: "dist", role: "img", "aria-label": t("overview.bar_label", { title, count: total }) });
  const defs = s("defs");
  for (let i = 0; i < PATTERNS; i++) {
    defs.append(patternDef(`pat-${id}-${i}`, i));
  }
  svg.append(defs);
  const GAP = 2;
  let x = 0;
  segments.forEach((seg, i) => {
    if (!total) return;
    const w = (seg.count / total) * BAR_W;
    const inner = Math.max(0, w - (i < segments.length - 1 ? GAP : 0));
    const g = s("g", { class: `seg seg-${i % PATTERNS}` });
    g.append(s("rect", { x, y: 0, width: inner, height: BAR_H, rx: 3, fill: `url(#pat-${id}-${i % PATTERNS})`, class: "seg-fill" }));
    g.append(s("rect", { x, y: 0, width: inner, height: BAR_H, rx: 3, class: "seg-edge" }));
    const text = `${seg.label} · ${seg.count}`;
    if (text.length * CHAR_W + 12 <= inner) {
      g.append(s("text", { x: x + 8, y: BAR_H / 2 + 4, class: "seg-label" }, text));
    }
    g.append(s("title", {}, t("overview.count", { label: seg.label, count: seg.count })));
    svg.append(g);
    x += w;
  });
  const pills = h(
    "ul",
    { class: "pills", "aria-label": title },
    ...segments.map((seg, i) => h("li", { class: `pill pill-${i % PATTERNS}` }, pillKey(`key-${id}-${i}`, i % PATTERNS), t("overview.count", { label: seg.label, count: seg.count }))),
  );
  return h("div", { class: "dist-block" }, h("h3", {}, title), svg, pills);
}

/** The two bars, laid out for `width` px each (measured on screen, fixed in print). */
export function distributionSection(record: ScanRecord, width: number): HTMLElement | null {
  if (!record.networks.length) return null;
  return h(
    "div",
    { class: "distributions" },
    distributionBar("gen", t("overview.generation"), generationSegments(record.networks), width),
    distributionBar("sec", t("overview.security"), securitySegments(record.networks), width),
  );
}
