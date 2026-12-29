/**
 * The spectrum chart (docs/DECISIONS.md, D18, D26): one SVG per band, every
 * network a rounded bell over the frequencies it occupies, height by
 * signal. A network's colour identifies its BSSID (the shared hue rule,
 * ui/hue.ts; masked, its token, D78) and never its signal; its name label and tooltip are the second
 * cue. Built from SVG elements with attributes only - no style attributes,
 * so it works under `style-src 'self'` - and bundled, no CDN (D4).
 */
import { t } from "../i18n";
import type { Masker } from "../mask";
import type { NetworkRecord } from "../reader/types";
import type { VendorView } from "../vendor/resolve";
import { neutral } from "./control";
import { s } from "./dom";
import { barsText, dbm, mhz, signalClass } from "./format";
import { colourRule, hueColours, spreadBells, type BellKey, type Spread } from "./hue";
import { nameText } from "./names";
import { vendorLine } from "./vendor";

/** Band order on the page. Object key order would put "5" and "6" before "2.4". */
export const BANDS_IN_ORDER = ["2.4", "5", "6"] as const;
export type Band = (typeof BANDS_IN_ORDER)[number];
/** Contract 5.1a: band limits, inclusive. */
export const BAND_RANGES: Record<string, [number, number]> = {
  "2.4": [2401, 2495],
  "5": [5150, 5924],
  "6": [5925, 7125],
};

/** Channel number from a centre frequency, per band (D18; 5.1a's special cases 2484 -> 14 and 5935 -> 2). */
export function channelOf(band: string, f: number): number {
  if (band === "2.4") return f === 2484 ? 14 : (f - 2407) / 5;
  if (band === "5") return (f - 5000) / 5;
  return f === 5935 ? 2 : (f - 5950) / 5;
}

/** Which band a network belongs to: the band field, else its frequency by 5.1a. */
export function bandOf(network: NetworkRecord): string | undefined {
  if (network.band.kind === "value" && network.band.value.recognised) return network.band.value.code;
  if (network.freqMhz.kind === "value") {
    for (const band of BANDS_IN_ORDER) {
      const [lo, hi] = BAND_RANGES[band]!;
      if (network.freqMhz.value >= lo && network.freqMhz.value <= hi) return band;
    }
  }
  return undefined;
}

/* ---------- layout ---------- */

export interface ChartLayout {
  width: number;
  height: number;
}

/** The printable width of an A4 page at 96 dpi with the print margins of print.css (210 - 2 x 14 mm). */
export const PRINT_WIDTH = 688;
export const NARROW_BELOW = 600;
export const MIN_HEIGHT = 220;

/**
 * The viewBox for a container: units are CSS pixels, so an 11-unit label is
 * 11 px on screen whatever the width. Wide: 16:7, as wide as its card
 * (D54). Narrow (below 600 px): 4:3. Print: the page width, 16:7.
 */
export function chartLayout(containerWidth: number, print: boolean): ChartLayout {
  if (print) return { width: PRINT_WIDTH, height: Math.max(MIN_HEIGHT, Math.round((PRINT_WIDTH * 7) / 16)) };
  const width = Math.max(280, Math.floor(containerWidth));
  const ratio = containerWidth < NARROW_BELOW ? 3 / 4 : 7 / 16;
  return { width, height: Math.max(MIN_HEIGHT, Math.round(width * ratio)) };
}

export const PAD = { top: 22, right: 18, bottom: 56, left: 64 };
const FONT = 11;
export const CHAR_W = 7;
export const LABEL_H = 13;
const LIFT = 14;
const MIN_DOME = 10;
const BREAK_PX = 26;
const GAP_FOR_BREAK = 150;
const MIN_TICK_GAP = 40;

interface Drawn {
  network: NetworkRecord;
  segments: Array<{ from: number; to: number }>;
  /** Primary frequency marker when the width is unread: a stem with a ring. */
  marker?: number;
  signal: number;
}

/**
 * What can be drawn: a bell needs a centre, a width and a signal; a stem
 * needs the primary frequency and a signal. A BSS without a signal is
 * listed in the table but not drawn (as Linux does; the notes count it).
 */
function geometry(network: NetworkRecord): Drawn | undefined {
  const centre = network.centerFreqMhz.kind === "value" ? network.centerFreqMhz.value : undefined;
  const primary = network.freqMhz.kind === "value" ? network.freqMhz.value : undefined;
  const width = network.widthMhz.kind === "value" ? network.widthMhz.value : undefined;
  const signal = network.signalDbm.kind === "value" ? network.signalDbm.value : undefined;
  if (signal === undefined) return undefined;
  if (centre !== undefined && width !== undefined) {
    const segments = [{ from: centre - width / 2, to: centre + width / 2 }];
    // 80+80: two 80 MHz blocks.
    if (network.centerFreq2Mhz.kind === "value") {
      const c2 = network.centerFreq2Mhz.value;
      segments[0] = { from: centre - 40, to: centre + 40 };
      segments.push({ from: c2 - 40, to: c2 + 40 });
    }
    return { network, segments, signal };
  }
  if (primary !== undefined) return { network, segments: [], marker: primary, signal };
  return undefined;
}

interface Interval {
  from: number;
  to: number;
}

/** Channel edge grid and limits per band: edges fall every 20 MHz from `edge0`. */
const GRID: Record<string, { edge0: number; lo: number; hi: number; centre0: number }> = {
  "5": { edge0: 5170, lo: 5150, hi: 5925, centre0: 5180 },
  "6": { edge0: 5945, lo: 5925, hi: 7125, centre0: 5955 },
};

/**
 * The visible frequency intervals (D18). 2.4 GHz is fixed. 5 and 6 GHz
 * follow the data, padded to channel edges plus one channel, with sub-ranges
 * further apart than GAP_FOR_BREAK joined by an axis break; the total span
 * is at least 120 MHz (160 when a 160 MHz network is present).
 */
export function visibleIntervals(band: string, drawn: Drawn[]): Interval[] {
  if (band === "2.4") return [{ from: 2400, to: 2485 }];
  const grid = GRID[band] ?? GRID["5"]!;
  const occupied: Interval[] = [];
  let minSpan = 120;
  for (const d of drawn) {
    for (const seg of d.segments) {
      occupied.push(seg);
      if (seg.to - seg.from >= 160) minSpan = 160;
    }
    if (d.marker !== undefined) occupied.push({ from: d.marker - 10, to: d.marker + 10 });
  }
  if (!occupied.length) {
    return [{ from: grid.lo, to: grid.lo + minSpan }];
  }
  const floorEdge = (f: number): number => grid.edge0 + Math.floor((f - grid.edge0) / 20) * 20;
  const ceilEdge = (f: number): number => grid.edge0 + Math.ceil((f - grid.edge0) / 20) * 20;
  const padded = occupied
    .map((o) => ({ from: Math.max(grid.lo, floorEdge(o.from) - 20), to: Math.min(grid.hi, ceilEdge(o.to) + 20) }))
    .sort((a, b) => a.from - b.from);
  const merged: Interval[] = [];
  for (const p of padded) {
    const last = merged[merged.length - 1];
    if (last && p.from - last.to <= GAP_FOR_BREAK) last.to = Math.max(last.to, p.to);
    else merged.push({ ...p });
  }
  const span = merged.reduce((sum, i) => sum + (i.to - i.from), 0);
  if (span < minSpan) {
    const extra = minSpan - span;
    const first = merged[0]!;
    const last = merged[merged.length - 1]!;
    const left = Math.min(Math.floor(extra / 2 / 20) * 20, first.from - grid.lo);
    first.from -= left;
    last.to = Math.min(grid.hi, last.to + (extra - left));
  }
  return merged;
}

/** Piecewise-linear frequency to x, with a fixed-width break between intervals. */
function xScale(intervals: Interval[], px0: number, px1: number): { x: (f: number) => number; breaks: number[] } {
  const breaks = intervals.length - 1;
  const usable = px1 - px0 - breaks * BREAK_PX;
  const total = intervals.reduce((sum, i) => sum + (i.to - i.from), 0) || 1;
  const scale = usable / total;
  const starts: number[] = [];
  let cursor = px0;
  const breakXs: number[] = [];
  intervals.forEach((iv, i) => {
    starts.push(cursor);
    cursor += (iv.to - iv.from) * scale;
    if (i < breaks) {
      breakXs.push(cursor + BREAK_PX / 2);
      cursor += BREAK_PX;
    }
  });
  const x = (f: number): number => {
    let idx = intervals.findIndex((iv) => f >= iv.from && f <= iv.to);
    if (idx < 0) idx = f < intervals[0]!.from ? 0 : intervals.length - 1;
    const iv = intervals[idx]!;
    return starts[idx]! + (Math.min(iv.to, Math.max(iv.from, f)) - iv.from) * scale;
  };
  return { x, breaks: breakXs };
}

/** Tick candidates: channel centres inside the visible intervals. */
function tickCandidates(band: string, intervals: Interval[]): number[] {
  const out: number[] = [];
  if (band === "2.4") {
    for (let ch = 1; ch <= 13; ch++) out.push(2407 + 5 * ch);
    out.push(2484);
  } else {
    const grid = GRID[band] ?? GRID["5"]!;
    for (const iv of intervals) {
      for (let f = grid.centre0 + Math.ceil((iv.from - grid.centre0) / 20) * 20; f <= iv.to; f += 20) out.push(f);
    }
  }
  return out.filter((f) => intervals.some((iv) => f >= iv.from && f <= iv.to));
}

/** The Y range: the data rounded out to 10 dBm with 5 dBm of room, never a fixed window. */
export function yRange(signals: number[]): { lo: number; hi: number; step: number } {
  if (!signals.length) return { lo: -90, hi: -30, step: 10 };
  let min = signals[0]!;
  let max = min;
  for (const v of signals) {
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  let lo = Math.floor((min - 5) / 10) * 10;
  let hi = Math.ceil((max + 5) / 10) * 10;
  if (hi - lo < 20) {
    lo -= 10;
    hi += 10;
  }
  return { lo, hi, step: hi - lo > 60 ? 20 : 10 };
}

/** The dome: sloped sides, rounded shoulders, a flat top (D18). */
function domePath(x0: number, x1: number, top: number, base: number): string {
  const w = x1 - x0;
  const sh = Math.min(w * 0.14, 16);
  const r = Math.min(sh, 10, (base - top) / 2);
  const f = (n: number): string => n.toFixed(1);
  return [
    `M ${f(x0)} ${f(base)}`,
    `L ${f(x0 + sh)} ${f(top + r)}`,
    `Q ${f(x0 + sh)} ${f(top)} ${f(x0 + sh + r)} ${f(top)}`,
    `L ${f(x1 - sh - r)} ${f(top)}`,
    `Q ${f(x1 - sh)} ${f(top)} ${f(x1 - sh)} ${f(top + r)}`,
    `L ${f(x1)} ${f(base)}`,
    "Z",
  ].join(" ");
}

export interface ChartOptions {
  layout: ChartLayout;
  masker: Masker;
  vendors: Map<NetworkRecord, VendorView>;
  /** Print colours (darker strokes on white). */
  print: boolean;
  /** Called with the BSSID (masked, its token) under the pointer or focus, or undefined when it leaves. */
  onHighlight?: (bssid: string | undefined) => void;
}

export interface ChartResult {
  svg: SVGSVGElement;
  drawn: number;
  /** Networks in this band that could not be drawn (no signal, or no frequency). */
  skipped: number;
  labelsOmitted: number;
  strongest: number | undefined;
  /** The colour each BSSID was drawn in (the spread hue for an overlap group), for the table dot. */
  hues: Map<string, number>;
}

interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

const overlaps = (a: Box, b: Box): boolean => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** Tooltip lines for one network: name, address, vendor (never when masked, D30), channel and width, signal. */
export function tooltipLines(n: NetworkRecord, options: Pick<ChartOptions, "masker" | "vendors">): string[] {
  const { masker } = options;
  const lines = [nameText(n, masker), masker.ap(n.bssid)];
  if (!masker.masked) lines.push(t("chart.tip_vendor", { vendor: vendorLine(options.vendors.get(n)!) }));
  lines.push(t("chart.tip_channel", { channel: n.channel.kind === "value" ? n.channel.value : t(`value.${n.channel.kind}`), width: n.widthMhz.kind === "value" ? mhz(n.widthMhz.value) : t("chart.tip_width_missing", { state: t(`value.${n.widthMhz.kind}`) }) }));
  if (n.signalDbm.kind === "value") lines.push(`${dbm(n.signalDbm.value)} · ${barsText(signalClass(n.signalDbm.value))}`);
  else lines.push(t("chart.tip_signal", { signal: t(`value.${n.signalDbm.kind}`) }));
  return lines;
}

export function spectrumChart(band: string, networks: NetworkRecord[], options: ChartOptions): ChartResult {
  const { width: W, height: H } = options.layout;
  const { masker, print } = options;
  const px0 = PAD.left;
  const px1 = W - PAD.right;
  const py0 = PAD.top;
  const base = H - PAD.bottom;

  const items = networks.map(geometry);
  const drawnItems = items.filter((d): d is Drawn => d !== undefined);
  const skipped = items.length - drawnItems.length;
  const intervals = visibleIntervals(band, drawnItems);
  const { x, breaks } = xScale(intervals, px0, px1);
  const range = yRange(drawnItems.map((d) => d.signal));
  const y = (v: number): number => py0 + ((range.hi - Math.max(range.lo, Math.min(range.hi, v))) / (range.hi - range.lo)) * (base - py0);

  const svg = s("svg", {
    viewBox: `0 0 ${W} ${H}`,
    width: W,
    height: H,
    class: "spectrum",
    role: "group",
    "aria-label": t("chart.band_title", { band }),
    "data-band": band,
  });

  // Grid and axes.
  const grid = s("g", { class: "grid" });
  for (let v = range.lo; v <= range.hi; v += range.step) {
    grid.append(s("line", { x1: px0, y1: y(v), x2: px1, y2: y(v), class: v === range.lo ? "axis" : "gridline" }));
    grid.append(s("text", { x: px0 - 8, y: y(v) + 4, "text-anchor": "end", class: "tick tick-y" }, String(v)));
  }
  grid.append(s("text", { x: px0 - 8, y: py0 - 8, "text-anchor": "end", class: "axis-label" }, "dBm"));
  grid.append(s("line", { x1: px0, y1: py0, x2: px0, y2: base, class: "axis" }));
  // Break markers: a gap in the base line with two slanted strokes.
  for (const bx of breaks) {
    grid.append(s("rect", { x: bx - 6, y: base - 7, width: 12, height: 14, class: "break-gap" }));
    const mark = s("path", { d: `M ${bx - 7} ${base + 7} l 5 -14 M ${bx + 2} ${base + 7} l 5 -14`, class: "axis-break" });
    mark.append(s("title", {}, t("chart.break")));
    grid.append(mark);
  }
  // X ticks: channel numbers first, MHz under them, the file's own channels always labelled.
  const fileChannels = new Set<number>();
  for (const d of drawnItems) if (d.network.freqMhz.kind === "value") fileChannels.add(d.network.freqMhz.value);
  const candidates = tickCandidates(band, intervals);
  // Which ticks get a label: the file's own channels first, then the grid,
  // each at least MIN_TICK_GAP from every label already chosen - so two
  // labels never collide on a narrow chart. Every candidate keeps its mark.
  const labelled = new Set<number>();
  const farEnough = (f: number): boolean => [...labelled].every((g) => Math.abs(x(g) - x(f)) >= MIN_TICK_GAP);
  for (const f of candidates) if (fileChannels.has(f) && farEnough(f)) labelled.add(f);
  for (const f of candidates) if (!labelled.has(f) && farEnough(f)) labelled.add(f);
  for (const f of candidates) {
    const tx = x(f);
    grid.append(s("line", { x1: tx, y1: base, x2: tx, y2: base + 5, class: "axis" }));
    if (labelled.has(f)) {
      grid.append(s("text", { x: tx, y: base + 18, "text-anchor": "middle", class: `tick tick-ch${fileChannels.has(f) ? " tick-file" : ""}` }, String(channelOf(band, f))));
      grid.append(s("text", { x: tx, y: base + 32, "text-anchor": "middle", class: "tick tick-mhz" }, String(f)));
    }
  }
  grid.append(s("text", { x: px0 - 8, y: base + 18, "text-anchor": "end", class: "axis-label" }, t("chart.axis_channel")));
  grid.append(s("text", { x: px0 - 8, y: base + 32, "text-anchor": "end", class: "axis-label" }, t("chart.axis_mhz")));
  svg.append(grid);

  // The overlap spread is per band panel, over bells only (stems are never spread).
  const bellKeys: BellKey[] = [];
  const segmentId = new Map<Drawn, number[]>();
  let nextId = 0;
  for (const item of drawnItems) {
    const ids: number[] = [];
    for (const seg of item.segments) {
      ids.push(nextId);
      bellKeys.push({ id: nextId++, bssid: item.network.bssid, low: seg.from, high: seg.to, signal: item.signal });
    }
    segmentId.set(item, ids);
  }
  const colours = colourRule(masker);
  const spread = spreadBells(bellKeys, colours);
  const hues = new Map<string, number>();

  // Shapes weak first (strong on top); labels strongest first (they get the best spots).
  const shapes = s("g", { class: "networks" });
  const labels = s("g", { class: "labels" });
  // Leader lines sit under every label, so a line to a lifted label never crosses the text of a lower one.
  const leaders = s("g", { class: "leaders" });
  const bySignalDesc = [...drawnItems].sort((a, b) => b.signal - a.signal);
  const placed: Box[] = [];
  let labelsOmitted = 0;
  const tip = tooltip();
  let strongest: number | undefined;

  const shapeInfo = new Map<Drawn, { cx: number; top: number; name: string }>();
  for (const item of [...bySignalDesc].reverse()) {
    const n = item.network;
    const name = nameText(n, masker);
    if (strongest === undefined || item.signal > strongest) strongest = item.signal;
    const top = Math.min(y(item.signal), base - MIN_DOME);
    const connected = n.associated.kind === "value" && n.associated.value;
    const classes = `net${connected ? " net-connected" : ""}`;
    const lines = tooltipLines(n, options);
    const describe = lines.join(", ");
    const attach = (el: SVGElement, cx: number, anchorTop: number): void => {
      el.setAttribute("data-bssid", masker.ap(n.bssid));
      el.setAttribute("tabindex", "0");
      el.setAttribute("role", "img");
      el.setAttribute("aria-label", neutral(describe));
      const show = (): void => {
        tip.show(lines, cx, anchorTop, W, H);
        el.classList.add("hl");
        options.onHighlight?.(masker.ap(n.bssid));
      };
      const hide = (): void => {
        tip.hide();
        el.classList.remove("hl");
        options.onHighlight?.(undefined);
      };
      el.addEventListener("mouseenter", show);
      el.addEventListener("mouseleave", hide);
      el.addEventListener("focus", show);
      el.addEventListener("blur", hide);
    };

    if (item.marker !== undefined) {
      // Unknown width: a dashed stem with a ring, in the network's own hue (never spread).
      const hue = colours.hue(n.bssid);
      hues.set(n.bssid, hue);
      const mx = x(item.marker);
      const ring = hueColours.stemRing(hue, print);
      const line = s("line", { x1: mx, y1: base, x2: mx, y2: top, class: `${classes} net-marker`, stroke: ring, "stroke-dasharray": "3 3" });
      const dot = s("circle", { cx: mx, cy: top, r: 4, class: `${classes} net-marker-dot`, stroke: ring });
      const group = s("g", { class: "net-group" }, line, dot);
      group.append(s("title", {}, `${describe} (${t("chart.stem_title")})`));
      attach(group, mx, top);
      shapes.append(group);
      shapeInfo.set(item, { cx: mx, top, name });
    } else {
      const group = s("g", { class: "net-group" });
      let cxSum = 0;
      item.segments.forEach((seg, i) => {
        const look: Spread = spread.get(segmentId.get(item)![i]!)!;
        // The table dot takes the last segment's hue (a known 0.2.0 weakness, kept for parity).
        hues.set(n.bssid, look.hue);
        const x0 = x(seg.from);
        const x1 = x(seg.to);
        const path = s("path", {
          d: domePath(x0, x1, top, base),
          class: classes,
          fill: hueColours.bellFill(look.hue),
          "fill-opacity": hueColours.bellFillOpacity(look.dash !== undefined),
          stroke: hueColours.bellStroke(look.hue, print),
          ...(look.dash ? { "stroke-dasharray": look.dash.array, "stroke-dashoffset": look.dash.offset } : {}),
        });
        group.append(path);
        cxSum += (x0 + x1) / 2;
      });
      const cx = cxSum / item.segments.length;
      if (connected) group.append(s("circle", { cx, cy: top, r: 4.5, class: "connected-dot" }));
      group.append(s("title", {}, describe));
      attach(group, cx, top);
      shapes.append(group);
      shapeInfo.set(item, { cx, top, name });
    }
  }

  // Labels: greedy from the strongest down, lifted in LIFT steps with a leader line; none if no room.
  for (const item of bySignalDesc) {
    const info = shapeInfo.get(item)!;
    const w = info.name.length * CHAR_W + 6;
    const lx = Math.max(px0 + w / 2, Math.min(px1 - w / 2, info.cx));
    let ly = info.top - 7;
    let ok = false;
    let lifted = 0;
    for (let guard = 0; guard < 7; guard++) {
      const box: Box = { x0: lx - w / 2, x1: lx + w / 2, y0: ly - LABEL_H + 2, y1: ly + 3 };
      if (box.y0 < 2) break;
      if (!placed.some((p) => overlaps(p, box))) {
        placed.push(box);
        ok = true;
        break;
      }
      ly -= LIFT;
      lifted += 1;
    }
    if (!ok) {
      labelsOmitted += 1;
      continue;
    }
    if (lifted) leaders.append(s("line", { x1: info.cx, y1: info.top - 2, x2: info.cx, y2: ly + 3, class: "leader" }));
    labels.append(s("text", { x: lx, y: ly, "text-anchor": "middle", class: "net-label", "data-bssid": masker.ap(item.network.bssid) }, info.name));
  }

  svg.append(shapes, leaders, labels, tip.group);
  return { svg, drawn: drawnItems.length, skipped, labelsOmitted, strongest, hues };
}

/** The tooltip layer: a rect and text lines, positioned with attributes only. */
export function tooltip(): { group: SVGGElement; show(lines: string[], cx: number, top: number, W: number, H: number): void; hide(): void } {
  const rect = s("rect", { class: "tip-box", rx: 4 });
  const group = s("g", { class: "tip", visibility: "hidden", "aria-hidden": "true" }, rect);
  const texts: SVGTextElement[] = [];
  return {
    group,
    show(lines, cx, top, W, H) {
      for (const el of texts) el.remove();
      texts.length = 0;
      const width = Math.max(...lines.map((l) => l.length)) * CHAR_W + 16;
      const height = lines.length * 15 + 10;
      let tx = cx + 12;
      if (tx + width > W - 4) tx = Math.max(4, cx - width - 12);
      let ty = top - height - 10;
      if (ty < 4) ty = Math.min(H - height - 4, top + 14);
      rect.setAttribute("width", String(width));
      rect.setAttribute("height", String(height));
      lines.forEach((line, i) => {
        const el = s("text", { x: 8, y: 17 + i * 15, class: i === 0 ? "tip-line tip-title" : "tip-line" }, line);
        texts.push(el);
        group.append(el);
      });
      group.setAttribute("transform", `translate(${tx.toFixed(1)} ${ty.toFixed(1)})`);
      group.setAttribute("visibility", "visible");
    },
    hide() {
      group.setAttribute("visibility", "hidden");
    },
  };
}
