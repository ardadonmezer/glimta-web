/**
 * The spectrum chart: one SVG per band, every network drawn as a bell over
 * the frequencies it occupies, height by signal. Built from SVG elements with
 * presentation attributes and classes only - no style attributes, so it works
 * under `style-src 'self'` - and bundled, no CDN (docs/DECISIONS.md, D4).
 * Signal strength is carried by the line style AND the legend text, never by
 * colour alone (D10).
 */
import { t } from "../i18n";
import type { Masker } from "../mask";
import type { NetworkRecord } from "../reader/types";
import { s } from "./dom";
import { missingText, signalClass, type SignalClass } from "./format";

/** Band order on the page. Object key order would put "5" and "6" before "2.4". */
export const BANDS_IN_ORDER = ["2.4", "5", "6"] as const;
export const BAND_RANGES: Record<string, [number, number]> = {
  "2.4": [2400, 2500],
  "5": [5150, 5900],
  "6": [5925, 7125],
};

const WIDTH = 800;
const HEIGHT = 220;
const PAD = { top: 28, right: 16, bottom: 36, left: 44 };
const SIGNAL_MIN = -95;
const SIGNAL_MAX = -30;

const DASH: Record<SignalClass, string | undefined> = {
  strong: undefined,
  fair: "6 3",
  weak: "2 3",
};

interface Drawn {
  network: NetworkRecord;
  segments: Array<{ from: number; to: number }>;
  /** Primary frequency marker when the width is unknown. */
  marker?: number;
  signal: number | undefined;
}

/** Which band a network belongs to: the band field, else its frequency. */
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

function geometry(network: NetworkRecord): Drawn | undefined {
  const centre = network.centerFreqMhz.kind === "value" ? network.centerFreqMhz.value : undefined;
  const primary = network.freqMhz.kind === "value" ? network.freqMhz.value : undefined;
  const width = network.widthMhz.kind === "value" ? network.widthMhz.value : undefined;
  const signal = network.signalDbm.kind === "value" ? network.signalDbm.value : undefined;
  if (centre !== undefined && width !== undefined) {
    const segments = [{ from: centre - width / 2, to: centre + width / 2 }];
    // 80+80: the second segment is its own 80 MHz block.
    if (network.centerFreq2Mhz.kind === "value") {
      const c2 = network.centerFreq2Mhz.value;
      segments.push({ from: c2 - 40, to: c2 + 40 });
      segments[0] = { from: centre - 40, to: centre + 40 };
    }
    return { network, segments, signal };
  }
  if (primary !== undefined) return { network, segments: [], marker: primary, signal };
  return undefined;
}

export interface ChartResult {
  svg: SVGSVGElement;
  drawn: number;
  skipped: number;
}

export function spectrumChart(band: string, networks: NetworkRecord[], masker: Masker): ChartResult {
  const [lo, hi] = BAND_RANGES[band] ?? [2400, 2500];
  const x = (f: number): number => PAD.left + ((f - lo) / (hi - lo)) * (WIDTH - PAD.left - PAD.right);
  const y = (dbm: number): number => {
    const clamped = Math.max(SIGNAL_MIN, Math.min(SIGNAL_MAX, dbm));
    return PAD.top + ((SIGNAL_MAX - clamped) / (SIGNAL_MAX - SIGNAL_MIN)) * (HEIGHT - PAD.top - PAD.bottom);
  };
  const base = y(SIGNAL_MIN);

  const svg = s("svg", {
    viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
    class: "spectrum",
    role: "img",
    "aria-label": t("chart.band_title", { band }),
  });

  // Axes and ticks.
  const axes = s("g", { class: "axes" });
  axes.append(s("line", { x1: PAD.left, y1: base, x2: WIDTH - PAD.right, y2: base, class: "axis" }));
  axes.append(s("line", { x1: PAD.left, y1: PAD.top, x2: PAD.left, y2: base, class: "axis" }));
  const step = band === "2.4" ? 10 : band === "5" ? 100 : 200;
  for (let f = Math.ceil(lo / step) * step; f <= hi; f += step) {
    axes.append(s("line", { x1: x(f), y1: base, x2: x(f), y2: base + 4, class: "axis" }));
    axes.append(s("text", { x: x(f), y: base + 16, "text-anchor": "middle", class: "tick" }, String(f)));
  }
  for (const dbm of [-30, -50, -70, -90]) {
    axes.append(s("line", { x1: PAD.left - 4, y1: y(dbm), x2: PAD.left, y2: y(dbm), class: "axis" }));
    axes.append(s("text", { x: PAD.left - 6, y: y(dbm) + 4, "text-anchor": "end", class: "tick" }, String(dbm)));
  }
  axes.append(s("text", { x: WIDTH / 2, y: HEIGHT - 4, "text-anchor": "middle", class: "axis-label" }, t("chart.axis_freq")));
  axes.append(
    s("text", { x: 12, y: HEIGHT / 2, "text-anchor": "middle", transform: `rotate(-90 12 ${HEIGHT / 2})`, class: "axis-label" }, t("chart.axis_signal")),
  );
  svg.append(axes);

  let drawn = 0;
  let skipped = 0;
  const shapes = s("g", { class: "networks" });
  const labels = s("g", { class: "labels" });
  // Labels whose anchors fall within 60 px and 14 px of one already placed
  // are lifted by a line, so two bells at one spot do not print on top of
  // each other.
  const placed: Array<{ x: number; y: number }> = [];
  const label = (lx: number, ly: number, text: string): void => {
    let yy = ly;
    for (let guard = 0; guard < 8; guard++) {
      const clash = placed.some((p) => Math.abs(p.x - lx) < 60 && Math.abs(p.y - yy) < 14);
      if (!clash) break;
      yy -= 13;
    }
    placed.push({ x: lx, y: yy });
    labels.append(s("text", { x: lx, y: yy, "text-anchor": "middle", class: "net-label" }, text));
  };
  // Weak first so strong bells end up on top.
  const items = networks.map(geometry);
  const ordered = items
    .filter((d): d is Drawn => d !== undefined)
    .sort((a, b) => (a.signal ?? SIGNAL_MIN) - (b.signal ?? SIGNAL_MIN));
  skipped += items.length - ordered.length;

  for (const item of ordered) {
    const name = nameOf(item.network, masker);
    const signal = item.signal;
    const cls: SignalClass | "unknown" = signal === undefined ? "unknown" : signalClass(signal);
    const top = signal === undefined ? y(SIGNAL_MIN + 8) : y(signal);
    const title = `${name} - ${masker.mac(item.network.bssid)}, ${signal === undefined ? t("value.unknown") : t("unit.dbm", { value: signal })}`;
    const dash = cls === "unknown" ? "1 4" : DASH[cls];
    if (item.marker !== undefined) {
      // Width unknown: a vertical line at the primary frequency, in the
      // signal class's dash, topped by a small circle so it reads as a marker.
      const line = s("line", {
        x1: x(item.marker), y1: base, x2: x(item.marker), y2: top,
        class: `net net-${cls} net-marker`,
        ...(dash ? { "stroke-dasharray": dash } : {}),
      });
      line.append(s("title", {}, `${title} (${t("chart.width_unknown")})`));
      const dot = s("circle", { cx: x(item.marker), cy: top, r: 3, class: `net net-${cls} net-marker-dot` });
      shapes.append(line, dot);
      label(x(item.marker), top - 4, name);
    } else {
      for (const seg of item.segments) {
        const x0 = Math.max(x(lo), x(seg.from));
        const x1 = Math.min(x(hi), x(seg.to));
        const path = s("path", {
          d: `M ${x0} ${base} C ${x0} ${top}, ${x1} ${top}, ${x1} ${base} Z`,
          class: `net net-${cls}`,
          ...(dash ? { "stroke-dasharray": dash } : {}),
        });
        path.append(s("title", {}, title));
        shapes.append(path);
        label((x0 + x1) / 2, top - 4, name);
      }
    }
    drawn += 1;
  }
  svg.append(shapes, labels);
  return { svg, drawn, skipped };
}

export function nameOf(network: NetworkRecord, masker: Masker): string {
  if (network.hidden) return t("value.hidden");
  if (network.ssid.kind !== "value") return missingText(network.ssid.kind);
  return masker.ssid(network.ssid.value);
}
