/**
 * The scan info section (docs/DECISIONS.md, D16, D17): the details card,
 * the overview tiles and the two distribution bars. Everything shown is a
 * field of the file or a count of its networks; nothing is inferred.
 */
import { t } from "../i18n";
import type { Masker } from "../mask";
import type { NetworkRecord, ScanRecord } from "../reader/types";
import { BANDS_IN_ORDER, bandOf, nameOf } from "./charts";
import { h, s } from "./dom";
import { dbm, fileSize, localTime, signalClass } from "./format";
import { icon } from "./icons";

export interface DetailsOptions {
  masker: Masker;
  masked: boolean;
  file: { name: string; size: number } | undefined;
}

type Row = { icon: Parameters<typeof icon>[0]; label: string; value: string; mono?: boolean; secondary?: string; badge?: string };

/** The key/value card. Only fields the file carries make a row. */
export function detailsCard(record: ScanRecord, { masker, masked, file }: DetailsOptions): HTMLElement {
  const rows: Row[] = [];
  // The file name can name a place; a masked report leaves it out (D16).
  if (file && !masked) rows.push({ icon: "file", label: t("header.file"), value: file.name, mono: true, secondary: fileSize(file.size) });
  // A masked report is meant to travel: it carries the stamp as written, not the printing machine's zone.
  const when = masked ? { local: undefined, date: undefined } : localTime(record.scannedAt);
  rows.push(
    when.local
      ? { icon: "clock", label: t("header.scanned_local"), value: when.local, mono: true, secondary: t("header.scanned_written", { iso: record.scannedAt }) }
      : { icon: "clock", label: t("header.scanned_at"), value: record.scannedAt, mono: true },
  );
  rows.push({
    icon: "chip",
    label: t("header.platform"),
    value: record.sourcePlatform.recognised ? record.sourcePlatform.code : t("header.platform_unknown", { code: record.sourcePlatform.code }),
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
    rows.push({ icon: "radio", label: t("header.interface"), value: record.interface.kind === "value" ? masker.text(record.interface.value) : t(`value.${record.interface.kind}`), mono: true });
  }
  if (record.source.kind !== "not_recorded") {
    rows.push({ icon: "tag", label: t("header.source"), value: record.source.kind === "value" ? masker.text(record.source.value) : t(`value.${record.source.kind}`), mono: true });
  }
  rows.push({ icon: "hash", label: t("header.networks"), value: String(record.networks.length), mono: true });

  const dl = h("dl", { class: "details-grid" });
  for (const row of rows) {
    const dt = h("dt", {}, icon(row.icon), h("span", {}, row.label));
    const dd = h("dd", {}, h("span", { class: row.mono ? "value mono" : "value" }, row.value));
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

/** The stat tiles: counts and two facts straight from the networks. */
export function overviewTiles(record: ScanRecord, masker: Masker): HTMLElement {
  const nets = record.networks;
  const tile = (label: string, value: string, detail?: string, cls = ""): HTMLElement =>
    h("div", { class: `tile ${cls}`.trim() }, h("span", { class: "tile-label" }, label), h("span", { class: "tile-value" }, value), detail ? h("span", { class: "tile-detail" }, detail) : null);

  const tiles = h("div", { class: "tiles" }, tile(t("overview.total"), String(nets.length)));
  for (const band of BANDS_IN_ORDER) {
    tiles.append(tile(t("overview.band", { band }), String(nets.filter((n) => bandOf(n) === band).length)));
  }
  let strongest: NetworkRecord | undefined;
  for (const n of nets) {
    const v = signalOf(n);
    if (v !== undefined && (strongest === undefined || v > signalOf(strongest)!)) strongest = n;
  }
  if (strongest) {
    const v = signalOf(strongest)!;
    tiles.append(tile(t("overview.strongest"), dbm(v), `${nameOf(strongest, masker)} · ${t(`signal.${signalClass(v)}`)}`, "tile-wide"));
  } else if (nets.length) {
    tiles.append(tile(t("overview.strongest"), t("value.unknown")));
  }
  const connected = nets.find((n) => n.associated.kind === "value" && n.associated.value);
  if (connected) {
    const band = bandOf(connected);
    const channel = connected.channel.kind === "value" ? String(connected.channel.value) : t("value.unknown");
    const sig = signalOf(connected);
    tiles.append(
      tile(
        t("overview.connected"),
        nameOf(connected, masker),
        t("overview.connected_detail", { band: band ?? t("value.unknown"), channel, signal: sig === undefined ? t("value.unknown") : dbm(sig) }),
        "tile-wide tile-connected",
      ),
    );
  }
  return h("section", { class: "overview", "aria-labelledby": "overview-heading" }, h("h2", { id: "overview-heading" }, t("overview.heading")), tiles);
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
    if (n.generation.kind === "value") bump(t("unit.generation", { n: n.generation.value }));
    else bump(t(`value.${n.generation.kind}`));
  }
  const order = (k: string): number => {
    const m = /(\d+)$/.exec(k);
    return m ? Number(m[1]) : 100;
  };
  return [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => order(a.label) - order(b.label) || a.label.localeCompare(b.label));
}

/** Networks by the security string exactly as the file writes it (D17), most common first. */
export function securitySegments(nets: NetworkRecord[]): Segment[] {
  const counts = new Map<string, number>();
  for (const n of nets) {
    let k: string;
    if (n.security.kind === "value") k = n.security.value;
    else if (n.security.kind === "unknown" && n.encrypted.kind === "value" && n.encrypted.value) k = t("value.encrypted_type_unknown");
    else k = t(`value.${n.security.kind}`);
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
