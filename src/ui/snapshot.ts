/**
 * The snapshot view (contract sections 6, 7; docs/DECISIONS.md, D27-D29):
 * the header card, the scan list, the signal of every network over the
 * scans, and the statistics table. Warm-up scans are drawn dimmed and left
 * out of every number.
 */
import { t } from "../i18n";
import { MAX_PROBLEMS } from "../reader/limits";
import type { Masker } from "../mask";
import { statsOf, type NetworkStats, type SnapshotSummary } from "../reader/snapshot";
import type { BundleScan, Place, ScanRecord, ScanSeries, SnapshotBundle } from "../reader/types";
import { bandOf, CHAR_W, LABEL_H, PAD, tooltip, yRange, type ChartLayout } from "./charts";
import { h, s } from "./dom";
import { dbm, durationText, isStamp, localTime, maskedStamp, missingText, utcText } from "./format";
import { errorText, problemItems } from "./errors";
import { colourRule, hueColours } from "./hue";
import { BOXED_ROWS, markedText, nameNode, nameText } from "./names";
import { unknownKeysNote } from "./notes";
import { tile } from "./overview";

export interface SnapshotOptions {
  masker: Masker;
  masked: boolean;
  file: { name: string; size: number } | undefined;
}

/** A local time with UTC in its tooltip; a masked report shows the stamp as written (D16), if it is one (D79). */
function timeValue(iso: string, masked: boolean): HTMLElement {
  if (masked) return h("span", { class: "value mono" }, maskedStamp(iso));
  const when = localTime(iso);
  return h("span", { class: "value mono", title: utcText(iso) }, when.local ?? iso);
}

const placeName = (place: Place, masker: Masker): HTMLElement => h("span", {}, ...markedText(masker.area(place.name)));

/** What a snapshot that calls itself masked says near its top, on every view and in the PDF (7b, D93). */
export function maskedBanner(bundle: ScanSeries): HTMLElement | null {
  if (!bundle.masked) return null;
  const sure = bundle.masked === "yes";
  return h("p", { class: sure ? "card masked-file" : "card masked-file warn-text" }, t(sure ? "masked.yes" : "masked.doubtful"));
}

/** D29, D58: file, site, area, started / ended, then duration, scan and warm-up counts and platform, as the overview's tiles. */
export function snapshotHeader(bundle: SnapshotBundle, summary: SnapshotSummary, { masker, masked, file }: SnapshotOptions): HTMLElement {
  const words = (label: string, value: string | Node): HTMLElement => tile(label, value, undefined, "", true);
  const facts = h("div", { class: "tiles" });
  if (file && !masked) facts.append(words(t("header.file"), h("span", { class: "value mono" }, ...markedText(file.name))));
  facts.append(
    words(t("snapshot.site"), placeName(bundle.site, masker)),
    words(t("snapshot.area"), bundle.area ? placeName(bundle.area, masker) : h("span", { class: "dim-name" }, t("snapshot.no_area"))),
    words(t("snapshot.started"), timeValue(bundle.startedAt, masked)),
    words(t("snapshot.ended"), timeValue(bundle.endedAt, masked)),
  );
  const figures = h("div", { class: "tiles" });
  const { startedAt, endedAt } = bundle;
  const timed = !masked || (isStamp(startedAt) && isStamp(endedAt));
  const duration = timed ? durationText(startedAt, endedAt) : undefined;
  if (duration) figures.append(tile(t("snapshot.duration"), duration));
  figures.append(tile(t("snapshot.scans"), String(bundle.scans.length)), tile(t("snapshot.warmup"), String(bundle.warmupScans)));
  if (summary.invalid) figures.append(tile(t("snapshot.skipped"), h("span", { class: "warn-text" }, String(summary.invalid))));
  if (bundle.sourcePlatform) figures.append(tile(t("header.platform"), bundle.sourcePlatform.recognised ? bundle.sourcePlatform.code : t("value.unknown")));
  const section = h("section", { class: "overview snapshot-details", "aria-labelledby": "snapshot-heading" }, h("h2", { id: "snapshot-heading" }, t("snapshot.heading")), facts, figures);
  if (masked) section.append(h("p", { class: "masked-note" }, t("print.masked_note_snapshot")));
  return section;
}

/** "Scan 3" with its time. */
export function scanTitle(entry: BundleScan, total: number): string {
  return t("snapshot.scan_n", { n: entry.index + 1, total });
}

function scanTime(entry: BundleScan): string | undefined {
  const iso = entry.ok ? entry.record.scannedAt : entry.scannedAt;
  return iso === undefined ? undefined : (localTime(iso).time ?? iso);
}

/** D29: every scan with its time and network count, tagged warm-up or invalid; a valid scan opens the single-scan view. */
export function scanList(bundle: SnapshotBundle, selected: number | undefined, onOpen: (index: number) => void): HTMLElement {
  const list = h("ol", { class: "scan-list" });
  // The problem lines of the whole file share one limit (D81).
  let room = MAX_PROBLEMS;
  for (const entry of bundle.scans) {
    const time = scanTime(entry);
    const count = entry.ok ? entry.record.networks.length : entry.networkCount;
    const meta = [time, count === undefined ? undefined : count === 1 ? t("snapshot.networks_one") : t("snapshot.networks", { count })].filter(Boolean).join(" · ");
    const tags = [
      entry.warmup ? h("span", { class: "chip chip-warmup" }, t("snapshot.tag_warmup")) : null,
      entry.ok ? null : h("span", { class: "chip chip-invalid" }, t("snapshot.tag_invalid")),
      selected === entry.index ? h("span", { class: "chip chip-selected" }, t("snapshot.tag_selected")) : null,
    ];
    if (entry.ok) {
      const button = h("button", { type: "button", class: "scan-open", "data-scan": entry.index }, h("span", { class: "scan-title" }, scanTitle(entry, bundle.scans.length)), h("span", { class: "scan-meta mono" }, meta), ...tags);
      button.addEventListener("click", () => onOpen(entry.index));
      list.append(h("li", {}, button));
    } else {
      const reasons = entry.error.problems?.length ? problemItems(entry.error, room) : { items: [h("li", {}, errorText(entry.error))], shown: 0 };
      room -= reasons.shown;
      list.append(
        h(
          "li",
          { class: "scan-invalid" },
          h("div", { class: "scan-open disabled" }, h("span", { class: "scan-title" }, scanTitle(entry, bundle.scans.length)), h("span", { class: "scan-meta mono" }, meta), ...tags),
          h("ul", { class: "problems" }, ...reasons.items),
        ),
      );
    }
  }
  return h("section", { class: "card scans-card no-print", "aria-labelledby": "scans-heading" }, h("h2", { id: "scans-heading" }, t("snapshot.scan_list")), list);
}

export interface SignalChartOptions {
  layout: ChartLayout;
  masker: Masker;
  print: boolean;
  onHighlight?: (bssid: string | undefined) => void;
}

/** D29: one SVG line chart of every network's signal over the scans; x is the scan's position in the file. */
export function signalChart(bundle: SnapshotBundle, summary: SnapshotSummary, options: SignalChartOptions): { svg: SVGSVGElement; labelsOmitted: number; omittedWithoutRow: boolean } {
  const { width: W, height: H } = options.layout;
  const { masker, print } = options;
  const total = bundle.scans.length;
  const labelRoom = Math.min(150, Math.round(W * 0.28));
  const px0 = PAD.left;
  const px1 = W - PAD.right - labelRoom;
  const py0 = PAD.top;
  const base = H - PAD.bottom;
  const x = (index: number): number => (total <= 1 ? (px0 + px1) / 2 : px0 + (index / (total - 1)) * (px1 - px0));
  const signals = summary.series.flatMap((se) => se.samples.map((x) => x.signal).filter((v): v is number => v !== undefined));
  const range = yRange(signals);
  const y = (v: number): number => py0 + ((range.hi - v) / (range.hi - range.lo)) * (base - py0);

  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: "spectrum signal-chart", role: "group", "aria-label": t("snapshot.chart_title") });
  const grid = s("g", { class: "grid" });
  // Warm-up scans: a dimmed band, labelled (D29).
  const warm = bundle.scans.filter((e) => e.warmup);
  if (warm.length) {
    const half = total <= 1 ? 20 : (px1 - px0) / (total - 1) / 2;
    const x0 = Math.max(px0 - 8, x(warm[0]!.index) - half);
    const x1 = x(warm[warm.length - 1]!.index) + half;
    grid.append(s("rect", { x: x0, y: py0, width: Math.max(4, x1 - x0), height: base - py0, class: "warmup-band" }));
    grid.append(s("text", { x: (x0 + x1) / 2, y: py0 + 12, "text-anchor": "middle", class: "axis-label warmup-label" }, t("snapshot.tag_warmup")));
  }
  for (let v = range.lo; v <= range.hi; v += range.step) {
    grid.append(s("line", { x1: px0, y1: y(v), x2: px1, y2: y(v), class: v === range.lo ? "axis" : "gridline" }));
    grid.append(s("text", { x: px0 - 8, y: y(v) + 4, "text-anchor": "end", class: "tick tick-y" }, String(v)));
  }
  grid.append(s("text", { x: px0 - 8, y: py0 - 8, "text-anchor": "end", class: "axis-label" }, "dBm"));
  grid.append(s("line", { x1: px0, y1: py0, x2: px0, y2: base, class: "axis" }));
  const step = Math.max(1, Math.ceil(total / Math.max(1, Math.floor((px1 - px0) / 44))));
  for (const entry of bundle.scans) {
    const tx = x(entry.index);
    grid.append(s("line", { x1: tx, y1: base, x2: tx, y2: base + 5, class: "axis" }));
    if (entry.index % step === 0 || entry.index === total - 1) {
      grid.append(s("text", { x: tx, y: base + 18, "text-anchor": "middle", class: "tick tick-ch" }, String(entry.index + 1)));
      if (!entry.ok) grid.append(s("text", { x: tx, y: base + 32, "text-anchor": "middle", class: "tick tick-mhz" }, t("snapshot.tick_invalid")));
    }
  }
  grid.append(s("text", { x: px0 - 8, y: base + 18, "text-anchor": "end", class: "axis-label" }, t("snapshot.axis_scan")));
  svg.append(grid);

  const lines = s("g", { class: "networks" });
  const labels = s("g", { class: "labels" });
  const tip = tooltip();
  const ends: Array<{ y: number; name: string; bssid: string; row: boolean }> = [];
  const colours = colourRule(masker);
  const statsBy = new Map(summary.stats.map((st) => [st.bssid, st]));
  for (const series of summary.series) {
    const hue = colours.hue(series.bssid);
    const colour = hueColours.bellStroke(hue, print);
    const name = nameText(series.first, masker);
    // A network seen only in warm-up scans is drawn with them, and counted in none (D86).
    const row = statsBy.get(series.bssid);
    const st = row ?? statsOf(series, summary.times);
    const lineText = [name, masker.ap(series.bssid), presenceText(st, summary), rangeText(st, summary)];
    const group = s("g", { class: "net-group series", "data-bssid": masker.ap(series.bssid), tabindex: 0, role: "img", "aria-label": lineText.join(", ") });
    // Lines join consecutive scans in which the BSS has a signal; a gap stays a gap.
    let run: string[] = [];
    let prevIndex = -2;
    const flush = (): void => {
      if (run.length > 1) group.append(s("polyline", { points: run.join(" "), class: "net series-line", stroke: colour, fill: "none" }));
      run = [];
    };
    for (const sample of series.samples) {
      if (sample.signal === undefined) {
        flush();
        prevIndex = -2;
        continue;
      }
      if (sample.scanIndex !== prevIndex + 1) flush();
      run.push(`${x(sample.scanIndex).toFixed(1)},${y(sample.signal).toFixed(1)}`);
      prevIndex = sample.scanIndex;
    }
    flush();
    for (const sample of series.samples) {
      if (sample.signal === undefined) continue;
      // Fresh samples filled, repeats as rings, without hearing times every sample alike (section 6); warm-up dimmed.
      const cls = `point point-${sample.freshness}${sample.warmup ? " point-warmup" : ""}`;
      group.append(s("circle", { cx: x(sample.scanIndex), cy: y(sample.signal), r: 3.2, class: cls, stroke: colour, ...(sample.freshness === "fresh" || sample.freshness === "listed" ? { fill: colour } : {}) }));
    }
    group.append(s("title", {}, lineText.join(", ")));
    const last = [...series.samples].reverse().find((x) => x.signal !== undefined);
    const anchorY = last ? y(last.signal!) : base;
    const show = (): void => {
      tip.show(lineText, last ? x(last.scanIndex) : px0, anchorY, W, H);
      group.classList.add("hl");
      options.onHighlight?.(masker.ap(series.bssid));
    };
    const hide = (): void => {
      tip.hide();
      group.classList.remove("hl");
      options.onHighlight?.(undefined);
    };
    group.addEventListener("mouseenter", show);
    group.addEventListener("mouseleave", hide);
    group.addEventListener("focus", show);
    group.addEventListener("blur", hide);
    lines.append(group);
    if (last) ends.push({ y: anchorY, name, bssid: masker.ap(series.bssid), row: row !== undefined });
  }
  // End labels in the right gutter, nudged down to avoid each other; those that do not fit are left to the table.
  let labelsOmitted = 0;
  let omittedWithoutRow = false;
  let floor = py0;
  for (const end of ends.sort((a, b) => a.y - b.y)) {
    const ly = Math.max(end.y + 4, floor + LABEL_H);
    const text = end.name.length * CHAR_W > labelRoom - 10 ? end.name.slice(0, Math.max(3, Math.floor((labelRoom - 10) / CHAR_W) - 1)) + "…" : end.name;
    if (ly > base + 4) {
      labelsOmitted += 1;
      if (!end.row) omittedWithoutRow = true;
      continue;
    }
    floor = ly;
    labels.append(s("text", { x: px1 + 10, y: ly, class: "net-label", "data-bssid": end.bssid }, text));
  }
  svg.append(lines, labels, tip.group);
  return { svg, labelsOmitted, omittedWithoutRow };
}

/** Section 6 presence: reported as fresh in x of N scans with hearing times, else listed in x of N (D63, D89). */
export function presenceText(st: NetworkStats, summary: SnapshotSummary): string {
  return summary.times === "heard" ? t("snapshot.presence", { x: st.freshScans, n: summary.counted }) : t("snapshot.presence_listed", { x: st.returned, n: summary.counted });
}

/** min / mean / max over the values of section 6; one value is one value; none is a sentence (section 6). */
export function rangeText(st: NetworkStats, summary: SnapshotSummary): string {
  if (st.values.length === 0) return t("snapshot.no_fresh_signal");
  if (st.values.length === 1) return t(summary.times === "heard" ? "snapshot.one_value" : "snapshot.one_value_listed", { value: dbm(st.values[0]!) });
  return t("snapshot.range", { min: dbm(st.min!), mean: dbm(st.mean!), max: dbm(st.max!) });
}

/** What a session adds to the table: which networks its chart draws in grey, and the one picked out (D99). */
export interface PickOptions {
  muted: ReadonlySet<string>;
  picked: string | undefined;
  /** Undefined in print: nothing can be chosen there. */
  onPick: ((bssid: string) => void) | undefined;
}

/** D29/D37: per network, presence and min / mean / max. */
export function statsTable(summary: SnapshotSummary, masker: Masker, print: boolean, pick?: PickOptions): HTMLElement {
  const head = h("tr", {}, ...["network", "bssid", "band", "channel", "presence", "min", "mean", "max"].map((c) => h("th", { scope: "col", class: `col-${c}${["min", "mean", "max"].includes(c) ? " num" : ""}` }, t(`snapshot.col_${c}`))));
  const colours = colourRule(masker);
  const rows = [...summary.stats]
    .sort((a, b) => (b.mean ?? -Infinity) - (a.mean ?? -Infinity))
    .map((st) => {
      const n = st.first;
      const hue = colours.hue(st.bssid);
      const dot = s("svg", { viewBox: "0 0 10 10", width: 10, height: 10, class: pick?.muted.has(st.bssid) ? "hue-dot muted" : "hue-dot", "aria-hidden": "true", focusable: "false" });
      dot.append(s("circle", { cx: 5, cy: 5, r: 4, fill: hueColours.swatch(hue, print) }));
      const name = nameNode(n, masker, false, summary.stats.length <= BOXED_ROWS);
      const cells: HTMLTableCellElement[] = [
        h("td", { class: "col-network wrap" }, dot, pick?.onPick ? h("button", { type: "button", class: "pick", "aria-pressed": String(st.bssid === pick.picked) }, name) : name),
        h("td", { class: "col-bssid mono" }, masker.ap(st.bssid)),
        h("td", { class: "col-band" }, bandOf(n) ? t("unit.ghz_band", { band: bandOf(n)! }) : n.band.kind === "value" ? t("value.unknown") : missingText(n.band.kind)),
        h("td", { class: "col-channel num" }, n.channel.kind === "value" ? String(n.channel.value) : missingText(n.channel.kind)),
        h("td", { class: "col-presence", title: st.undecided ? t("snapshot.undecided", { count: st.undecided }) : undefined }, presenceText(st, summary), st.undecided ? h("span", { class: "secondary" }, t("snapshot.undecided", { count: st.undecided })) : null),
      ];
      if (st.values.length >= 2) cells.push(h("td", { class: "num mono" }, dbm(st.min!)), h("td", { class: "num mono" }, dbm(st.mean!)), h("td", { class: "num mono" }, dbm(st.max!)));
      else cells.push(h("td", { class: "stat-merged", colspan: 3 }, rangeText(st, summary)));
      const row = h("tr", { "data-bssid": masker.ap(st.bssid) }, ...cells);
      if (pick?.onPick) {
        const choose = pick.onPick;
        // The button in the row is the control; a click anywhere in the row does the same.
        row.classList.add("pickable");
        row.classList.toggle("picked-row", st.bssid === pick.picked);
        row.addEventListener("click", () => choose(st.bssid));
      }
      return row;
    });
  const table = h("table", { class: "networks stats" }, h("caption", { class: "visually-hidden" }, t("snapshot.stats_caption", { count: summary.stats.length, n: summary.counted })), h("thead", {}, head), h("tbody", {}, ...rows));
  return h("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-labelledby": "stats-heading" }, table);
}

/** The networks the table has no row for, said under it; undefined when there are none (D86). */
export function warmupOnlyText(summary: SnapshotSummary): string | undefined {
  const count = summary.series.length - summary.stats.length;
  return count ? t("snapshot.warmup_only", { count }) : undefined;
}

/** The notes of a snapshot: warm-up excluded, invalid scans, order, freshness (D27-D29). */
export function snapshotNoteItems(bundle: SnapshotBundle, summary: SnapshotSummary, masked = false): string[] {
  const items: string[] = [t(summary.times === "heard" ? "snapshot.note_freshness" : summary.times === "delivered" ? "snapshot.note_delivery" : "snapshot.note_no_verdict")];
  items.push(bundle.warmupScans ? t("snapshot.note_warmup", { count: summary.warmup }) : t("snapshot.note_no_warmup"));
  if (summary.warmupExceeds) items.push(t("snapshot.note_warmup_exceeds", { warmup: bundle.warmupScans, scans: bundle.scans.length }));
  if (summary.invalid) items.push(t("snapshot.note_invalid", { count: summary.invalid }));
  if (summary.outOfOrder.length) items.push(t("snapshot.note_order", { scans: summary.outOfOrder.map((i) => i + 1).join(", ") }));
  if (summary.stats.some((st) => st.undecided)) items.push(t("snapshot.note_undecided"));
  if (bundle.unknownKeys.length) items.push(unknownKeysNote(new Set(bundle.unknownKeys), masked));
  return items;
}

/** The record of a selected scan, if it is valid. */
export function scanRecord(bundle: ScanSeries, index: number | undefined): ScanRecord | undefined {
  const entry = index === undefined ? undefined : bundle.scans[index];
  return entry?.ok ? entry.record : undefined;
}

/** The scan a snapshot or session PDF reports by default: the first valid scan outside warm-up, else the first valid one. */
export function defaultScan(bundle: ScanSeries): number {
  return (bundle.scans.find((e) => e.ok && !e.warmup) ?? bundle.scans.find((e) => e.ok))!.index;
}
