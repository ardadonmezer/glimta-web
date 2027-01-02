/**
 * The session view (contract section 7b; docs/DECISIONS.md, D97-D100): four
 * boxes, the signal of every network over clock time, the list of turns and
 * the notes. Statistics and table are the snapshot's.
 */
import { t } from "../i18n";
import type { Masker } from "../mask";
import { MAX_PROBLEMS } from "../reader/limits";
import { statsOf, type NetworkSeries, type Sample, type SnapshotSummary } from "../reader/snapshot";
import type { SessionBundle, Turn } from "../reader/types";
import { CHAR_W, LABEL_H, NARROW_BELOW, PAD, tooltip, yRange, type ChartLayout } from "./charts";
import { h, s } from "./dom";
import { errorText, problemItems } from "./errors";
import { isStamp, localTime, spanText, utcText } from "./format";
import { colourRule, hueColours } from "./hue";
import { markedText, nameText } from "./names";
import { unknownKeysNote } from "./notes";
import { tile } from "./overview";
import { presenceText, rangeText } from "./snapshot";
import { offsetText, timeTicks, turnTimes, viewerOffset, writtenOffset, type Offset } from "./timeline";

/** Turns the list shows before its button is used. */
export const FIRST_TURNS = 12;
/** Networks in colour when there are more (D99). */
const IN_COLOUR = 8;
/** From this many px per turn on there is room for a dot on every sample. */
const DOT_ROOM = 9;
/** Dotted lines closer than this share one. */
const GAP_ROOM = 4;

/* ---------- the boxes ---------- */

interface ClockText {
  date: string;
  time: string;
  zone: string;
}
/** A time in the viewer's zone, or in a masked report as written (D16, D79); undefined when it is not known. */
function clockText(iso: string | undefined, masked: boolean): ClockText | undefined {
  if (iso === undefined || !isStamp(iso)) return undefined;
  if (masked) return { date: iso.slice(0, 10), time: iso.slice(11, 19), zone: iso.replace(/^.{19}(?:\.\d+)?/, "") };
  const [date, time, zone] = (localTime(iso).local ?? "").split(" ");
  return date && time ? { date, time, zone: zone ?? "" } : undefined;
}

function timeTile(bundle: SessionBundle, masked: boolean): HTMLElement {
  const start = clockText(bundle.startedAt, masked);
  const end = clockText(bundle.endedAt, masked);
  const part = (c: ClockText | undefined, iso: string | undefined, missing: string): HTMLElement => (c ? h("span", { class: "mono", title: masked ? undefined : utcText(iso!) }, c.time) : h("span", { class: "dim-name" }, missing));
  const value = h("span", {}, part(start, bundle.startedAt, t("session.start_unknown")), " – ", part(end, bundle.endedAt, t("session.end_unknown")));
  const length = start && end ? (Date.parse(bundle.endedAt!) - Date.parse(bundle.startedAt)) / 1000 : undefined;
  const dates = [...new Set([start?.date, end?.date].filter((d) => d !== undefined))].join(" – ");
  const zones = [...new Set([start?.zone, end?.zone].filter(Boolean))].join(" / ");
  const detail = [length !== undefined && length >= 0 ? spanText(Math.round(length)) : undefined, dates, zones].filter(Boolean).join(" · ");
  return tile(t("session.time"), value, detail || undefined, "", true);
}

/** How many scans of a session could not be read: when the file was written, or by this viewer. */
const unreadable = (bundle: SessionBundle): number => bundle.scans.filter((x) => !x.ok).length;
const skippedTurns = (bundle: SessionBundle): Array<Extract<Turn, { kind: "skipped" }>> => bundle.turns.filter((x) => x.kind === "skipped");

const END_REASONS = {
  scan_failed: "session.why_scan_failed",
  scan_in_progress: "session.why_scan_in_progress",
  write_denied: "session.why_write_denied",
  disk_full: "session.why_disk_full",
  write_failed: "session.why_write_failed",
  internal_error: "session.why_internal_error",
  unknown: "session.why_unknown",
} as const;
const SKIP_REASONS = { scan_in_progress: "session.skip_scan_in_progress", scan_failed: "session.skip_scan_failed", unknown: "session.skip_unknown" } as const;
const ENDS = { completed: "session.end_completed", stopped: "session.end_stopped", aborted: "session.end_aborted", interrupted: "session.end_interrupted", unknown: "session.end_state_unknown" } as const;

/** D100: time, interval, scans, end; the file and the platform in a line below. */
export function sessionHeader(bundle: SessionBundle, { masked, file }: { masked: boolean; file: { name: string } | undefined }): HTMLElement {
  const unread = unreadable(bundle);
  const why = bundle.endCode ? t(END_REASONS[bundle.endCode]) : bundle.state === "interrupted" ? t("session.end_interrupted_detail") : undefined;
  const boxes = h(
    "div",
    { class: "tiles session-tiles" },
    timeTile(bundle, masked),
    tile(t("session.interval"), t("session.every", { time: spanText(bundle.intervalS) }), bundle.plannedTurns === undefined ? undefined : t(bundle.plannedTurns === 1 ? "session.planned_one" : "session.planned", { count: bundle.plannedTurns }), "", true),
    tile(t("session.scans"), t("session.opened", { count: bundle.scans.length - unread }), t("session.missing", { skipped: skippedTurns(bundle).length, unread }), "", true),
    tile(t("session.end"), t(ENDS[bundle.state]), why, "", true),
  );
  const platform = bundle.sourcePlatform ? t("session.platform", { platform: bundle.sourcePlatform.recognised ? bundle.sourcePlatform.code : t("value.unknown") }) : "";
  const line = h("p", { class: "small session-file" }, ...(file && !masked ? [h("span", { class: "mono" }, ...markedText(file.name)), " · "] : []), platform);
  const section = h("section", { class: "overview session-details", "aria-labelledby": "session-heading" }, h("h2", { id: "session-heading", tabindex: "-1" }, t("session.heading")), boxes, line);
  if (masked) section.append(h("p", { class: "masked-note" }, t("print.masked_note")));
  return section;
}

/* ---------- the turns ---------- */

const turnOf = (bundle: SessionBundle, scan: number): number => bundle.turns.find((x) => x.kind === "scan" && x.scan === scan)!.turn;

/** "Turn 5, scan 4 of 6": both numbers of the record. */
export const turnTitle = (bundle: SessionBundle, scan: number): string => t("session.turn_scan", { turn: turnOf(bundle, scan), n: scan + 1, total: bundle.scans.length });

/** Every turn with its time, or the reason why it has no scan; the first ones until the button is used. */
export function turnList(bundle: SessionBundle, options: { selected: number | undefined; all: boolean; onOpen: (scan: number) => void; onAll: () => void }): HTMLElement {
  const isoOf = (turn: Turn): string | undefined => {
    if (turn.kind === "skipped") return turn.at;
    const entry = bundle.scans[turn.scan]!;
    return entry.ok ? entry.record.scannedAt : entry.scannedAt;
  };
  const list = h("ol", { class: "scan-list" });
  // The problem lines of the whole file share one limit (D81).
  let room = MAX_PROBLEMS;
  const shown = options.all ? bundle.turns : bundle.turns.slice(0, FIRST_TURNS);
  const clocks = shown.map((turn) => clockText(isoOf(turn), false));
  // The date stands with the time as soon as the session, or the turns shown, cover two days.
  const ends = [bundle.startedAt, bundle.endedAt].map((iso) => clockText(iso, false));
  const days = new Set([...clocks, ...ends].filter((c) => c !== undefined).map((c) => c.date)).size;
  shown.forEach((turn, i) => {
    const clock = clocks[i];
    const when = clock ? (days > 1 ? `${clock.date} ${clock.time}` : clock.time) : t("session.time_unknown");
    const title = h("span", { class: "scan-title" }, t("session.turn", { turn: turn.turn }));
    if (turn.kind === "skipped") {
      list.append(h("li", { class: "scan-invalid" }, h("div", { class: "scan-open disabled" }, title, h("span", { class: "scan-meta mono" }, when), h("span", { class: "chip" }, t("session.tag_skipped"))), h("ul", { class: "problems" }, h("li", {}, t(SKIP_REASONS[turn.code])))));
      return;
    }
    const entry = bundle.scans[turn.scan]!;
    const count = entry.ok ? entry.record.networks.length : entry.networkCount;
    const meta = h("span", { class: "scan-meta mono" }, [t("session.scan", { n: turn.scan + 1 }), when, count === undefined ? undefined : count === 1 ? t("snapshot.networks_one") : t("snapshot.networks", { count })].filter(Boolean).join(" · "));
    if (!entry.ok) {
      const reasons = entry.error.problems?.length ? problemItems(entry.error, room) : { items: [h("li", {}, errorText(entry.error))], shown: 0 };
      room -= reasons.shown;
      list.append(h("li", { class: "scan-invalid" }, h("div", { class: "scan-open disabled" }, title, meta, h("span", { class: "chip chip-invalid" }, t("session.tag_unreadable"))), h("ul", { class: "problems" }, ...reasons.items)));
      return;
    }
    const button = h("button", { type: "button", class: "scan-open", "data-scan": turn.scan }, title, meta, options.selected === turn.scan ? h("span", { class: "chip chip-selected" }, t("snapshot.tag_selected")) : null);
    button.addEventListener("click", () => options.onOpen(turn.scan));
    list.append(h("li", {}, button));
  });
  const card = h("section", { class: "card scans-card no-print", "aria-labelledby": "scans-heading" }, h("h2", { id: "scans-heading", tabindex: "-1" }, t("session.turns")), list);
  if (shown.length < bundle.turns.length) {
    const more = h("button", { type: "button", class: "show-all", id: "show-all-turns" }, t("session.show_all", { count: bundle.turns.length }));
    more.addEventListener("click", options.onAll);
    card.append(more);
  }
  return card;
}

/* ---------- the chart ---------- */

export interface SessionChart {
  svg: SVGSVGElement;
  /** The line above the chart: which networks are in colour; undefined when all are. */
  note: string | undefined;
  /** Said when the axis is not clock time. */
  fallback: boolean;
  /** Dots on every sample of a network in colour. */
  dots: boolean;
  /** A dot that stands alone where the others have none. */
  lone: boolean;
  gaps: boolean;
  /** Addresses of the networks drawn in grey. */
  muted: ReadonlySet<string>;
  labelsOmitted: number;
  /** The names of the networks in colour, for a chart too narrow to carry them. */
  names: HTMLElement | undefined;
  /** Picks one network out, or none; the address as in the file. */
  pick(bssid: string | undefined): void;
}

/** The networks in colour: all up to eight; else the eight with the strongest mean, and every connected one (D99). */
function inColour(summary: SnapshotSummary): { shown: Set<string>; connected: boolean } {
  const isConnected = (series: NetworkSeries): boolean => series.samples.some((x) => x.network.associated.kind === "value" && x.network.associated.value);
  const ranked = [...summary.stats].sort((a, b) => (b.mean ?? -Infinity) - (a.mean ?? -Infinity) || 0);
  const shown = new Set(ranked.slice(0, summary.series.length > IN_COLOUR ? IN_COLOUR : undefined).map((st) => st.bssid));
  let connected = false;
  for (const series of summary.series) {
    if (shown.has(series.bssid) || !isConnected(series)) continue;
    shown.add(series.bssid);
    connected = true;
  }
  return { shown, connected };
}

export function sessionChart(bundle: SessionBundle, summary: SnapshotSummary, options: { layout: ChartLayout; masker: Masker; print: boolean; onHighlight: (bssid: string | undefined) => void }): SessionChart {
  const { width: W, height: H } = options.layout;
  const { masker, print } = options;
  const narrow = !print && W < NARROW_BELOW;
  const labelRoom = narrow ? 0 : Math.min(150, Math.round(W * 0.28));
  const px0 = narrow ? 44 : PAD.left;
  const px1 = W - PAD.right - labelRoom;
  const py0 = PAD.top;
  const base = H - PAD.bottom;
  const { turns, scans } = bundle;

  const times = turnTimes(bundle);
  const first = times?.[0] ?? 0;
  const span = times ? times[times.length - 1]! - first : 0;
  const x = (i: number): number => (turns.length === 1 ? (px0 + px1) / 2 : px0 + (times ? (times[i]! - first) / span : i / (turns.length - 1)) * (px1 - px0));
  const placeOf: number[] = [];
  turns.forEach((turn, i) => {
    if (turn.kind === "scan") placeOf[turn.scan] = i;
  });
  const signals = summary.series.flatMap((se) => se.samples.map((a) => a.signal).filter((v): v is number => v !== undefined));
  const range = yRange(signals);
  const y = (v: number): number => py0 + ((range.hi - v) / (range.hi - range.lo)) * (base - py0);

  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: "spectrum signal-chart session-chart", role: "group", "aria-label": t("session.chart_title") });
  const grid = s("g", { class: "grid" });
  for (let v = range.lo; v <= range.hi; v += range.step) {
    grid.append(s("line", { x1: px0, y1: y(v), x2: px1, y2: y(v), class: v === range.lo ? "axis" : "gridline" }));
    grid.append(s("text", { x: px0 - 8, y: y(v) + 4, "text-anchor": "end", class: "tick tick-y" }, String(v)));
  }
  grid.append(s("text", { x: px0 - 8, y: py0 - 8, "text-anchor": "end", class: "axis-label" }, "dBm"));
  grid.append(s("line", { x1: px0, y1: py0, x2: px0, y2: base, class: "axis" }));
  const tick = (tx: number, label: string, date?: string): void => {
    grid.append(s("line", { x1: tx, y1: base, x2: tx, y2: base + 5, class: "axis" }), s("text", { x: tx, y: base + 18, "text-anchor": "middle", class: "tick tick-ch" }, label));
    if (date) grid.append(s("text", { x: tx, y: base + 32, "text-anchor": "middle", class: "tick tick-mhz tick-date" }, date));
  };
  let axis = t("session.axis_scan");
  if (times) {
    const readable = scans.find((e) => e.ok);
    const offset: Offset = masker.masked ? writtenOffset(readable?.ok ? readable.record.scannedAt : "") : viewerOffset;
    for (const mark of timeTicks(first, first + span, px1 - px0, offset)) tick(span ? px0 + ((mark.ms - first) / span) * (px1 - px0) : x(0), mark.label, mark.date);
    const zones = [...new Set([first, first + span].map((at) => offsetText(offset(at), masker.masked)))];
    axis = t("session.axis_time", { zone: zones.join(" / ") });
  } else {
    let free = -Infinity;
    turns.forEach((turn, i) => {
      if (turn.kind !== "scan" || x(i) < free) return;
      tick(x(i), String(turn.scan + 1));
      free = x(i) + 44;
    });
  }
  grid.append(s("text", { x: (px0 + px1) / 2, y: base + 48, "text-anchor": "middle", class: "axis-label" }, axis));

  // Turns without a scan that could be read: dotted lines, and words above them where there is room.
  const gaps: Array<{ x: number; turns: Turn[] }> = [];
  turns.forEach((turn, i) => {
    if (turn.kind === "scan" && scans[turn.scan]!.ok) return;
    const near = gaps[gaps.length - 1];
    if (near && x(i) - near.x < GAP_ROOM) near.turns.push(turn);
    else gaps.push({ x: x(i), turns: [turn] });
  });
  let free = px0 + 4;
  for (const gap of gaps) {
    const kinds = new Set(gap.turns.map((turn) => turn.kind));
    const word = t(kinds.size > 1 ? "session.gap_both" : kinds.has("skipped") ? "session.tag_skipped" : "session.tag_unreadable");
    const line = s("line", { x1: gap.x, y1: py0, x2: gap.x, y2: base, class: "gap-line" }, s("title", {}, gap.turns.length > 1 ? t("session.gap_many", { from: gap.turns[0]!.turn, to: gap.turns[gap.turns.length - 1]!.turn, count: gap.turns.length }) : t("session.gap_one", { turn: gap.turns[0]!.turn, what: word })));
    grid.append(line);
    const half = (word.length * CHAR_W) / 2;
    if (gap.x - half < free || gap.x + half > W - 2) continue;
    grid.append(s("text", { x: gap.x, y: py0 - 8, "text-anchor": "middle", class: "axis-label gap-label" }, word));
    free = gap.x + half + 6;
  }
  svg.append(grid);

  const { shown, connected } = inColour(summary);
  const muted = new Set(summary.series.filter((se) => !shown.has(se.bssid)).map((se) => se.bssid));
  const dots = turns.length === 1 || (px1 - px0) / (turns.length - 1) >= DOT_ROOM;
  const colours = colourRule(masker);
  const statsBy = new Map(summary.stats.map((st) => [st.bssid, st]));
  const lines = s("g", { class: "networks" });
  const labels = s("g", { class: "labels" });
  const tip = tooltip();
  const ends: Array<{ y: number; name: string; bssid: string }> = [];
  const names: Array<{ name: string; colour: string }> = [];
  const groups = new Map<string, SVGGElement>();
  let lone = false;
  // The more grey lines there are, the fainter each: together they stay a background.
  const faint = Math.min(0.35, 6 / Math.max(1, muted.size) + 0.06).toFixed(2);
  const order = [...summary.series.filter((se) => muted.has(se.bssid)), ...summary.series.filter((se) => !muted.has(se.bssid))];
  for (const series of order) {
    const grey = muted.has(series.bssid);
    const colour = hueColours.bellStroke(colours.hue(series.bssid), print);
    const name = nameText(series.first, masker);
    const shownAs = masker.ap(series.bssid);
    const st = statsBy.get(series.bssid) ?? statsOf(series, summary.times);
    const lineText = [name, shownAs, presenceText(st, summary), rangeText(st, summary)];
    // The grey ones are in the table, which can pick each of them out; they are no stops for the keyboard here.
    const group = s("g", { class: grey ? "net-group series muted" : "net-group series", "data-bssid": shownAs, ...(grey ? { "aria-hidden": "true" } : { tabindex: 0, role: "img", "aria-label": lineText.join(", ") }) });
    // A run: consecutive turns in which the network has a signal. Nothing is drawn from one run to the next.
    const runs: Sample[][] = [];
    let before = -2;
    for (const sample of series.samples) {
      if (sample.signal === undefined) continue;
      const place = placeOf[sample.scanIndex]!;
      if (place === before + 1) runs[runs.length - 1]!.push(sample);
      else runs.push([sample]);
      before = place;
    }
    const at = (sample: Sample): [number, number] => [x(placeOf[sample.scanIndex]!), y(sample.signal!)];
    for (const run of runs) if (run.length > 1) group.append(s("polyline", { points: run.map((a) => at(a).map((v) => v.toFixed(1)).join(",")).join(" "), class: "net series-line", stroke: colour, fill: "none", ...(grey ? { "stroke-opacity": faint } : {}) }));
    for (const run of runs) {
      const every = dots && !grey;
      if (!every && run.length > 1) continue;
      if (!every) lone = true;
      for (const sample of run) {
        const [cx, cy] = at(sample);
        const solid = !every || sample.freshness === "fresh" || sample.freshness === "listed";
        group.append(s("circle", { cx: cx.toFixed(1), cy: cy.toFixed(1), r: every ? 3.2 : 2, class: every ? `point point-${sample.freshness}` : "point point-lone", stroke: colour, ...(solid ? { fill: colour } : {}) }));
      }
    }
    group.append(s("title", {}, lineText.join(", ")));
    const last = runs.at(-1)?.at(-1);
    const [lastX, lastY] = last ? at(last) : [px0, base];
    const show = (): void => {
      tip.show(lineText, lastX, lastY, W, H);
      options.onHighlight(shownAs);
    };
    const hide = (): void => {
      tip.hide();
      options.onHighlight(undefined);
    };
    group.addEventListener("mouseenter", show);
    group.addEventListener("mouseleave", hide);
    group.addEventListener("focus", show);
    group.addEventListener("blur", hide);
    lines.append(group);
    groups.set(series.bssid, group);
    if (last && !grey) {
      ends.push({ y: lastY, name, bssid: shownAs });
      names.push({ name, colour });
    }
  }
  let labelsOmitted = 0;
  let floor = py0;
  if (!narrow)
    for (const end of ends.sort((a, b) => a.y - b.y)) {
      const ly = Math.max(end.y + 4, floor + LABEL_H);
      if (ly > base + 4) {
        labelsOmitted += 1;
        continue;
      }
      floor = ly;
      const text = end.name.length * CHAR_W > labelRoom - 10 ? end.name.slice(0, Math.max(3, Math.floor((labelRoom - 10) / CHAR_W) - 1)) + "…" : end.name;
      labels.append(s("text", { x: px1 + 10, y: ly, class: "net-label", "data-bssid": end.bssid }, text));
    }
  svg.append(lines, labels, tip.group);

  let back: { group: SVGGElement; next: Node | null } | undefined;
  const pick = (bssid: string | undefined): void => {
    if (back) {
      back.group.classList.remove("picked");
      lines.insertBefore(back.group, back.next);
    }
    const group = bssid === undefined ? undefined : groups.get(bssid);
    back = group ? { group, next: group.nextSibling } : undefined;
    if (!group) return;
    group.classList.add("picked");
    lines.append(group);
  };
  const dot = (colour: string): SVGSVGElement => s("svg", { viewBox: "0 0 10 10", width: 10, height: 10, "aria-hidden": "true", focusable: "false" }, s("circle", { cx: 5, cy: 5, r: 4, fill: colour }));
  return {
    svg,
    note: muted.size ? t(connected ? "session.chart_note_connected" : "session.chart_note", { count: IN_COLOUR, others: muted.size }) : undefined,
    fallback: times === undefined,
    dots,
    lone,
    gaps: gaps.length > 0,
    muted,
    labelsOmitted,
    names: narrow ? h("ul", { class: "legend chart-names", "aria-label": t("session.names") }, ...names.map((n) => h("li", { class: "pill" }, dot(n.colour), n.name))) : undefined,
    pick,
  };
}

/* ---------- the notes ---------- */

export function sessionNoteItems(bundle: SessionBundle, summary: SnapshotSummary, masked = false): string[] {
  const items: string[] = [t(summary.times === "heard" ? "snapshot.note_freshness" : summary.times === "delivered" ? "snapshot.note_delivery" : "snapshot.note_no_verdict")];
  const skipped = skippedTurns(bundle);
  for (const code of ["scan_in_progress", "scan_failed", "unknown"] as const) {
    const count = skipped.filter((x) => x.code === code).length;
    if (count) items.push(t("session.note_skipped", { count, why: t(SKIP_REASONS[code]) }));
  }
  const unread = unreadable(bundle);
  if (unread) items.push(t("session.note_unread", { count: unread }));
  if (summary.outOfOrder.length) items.push(t("session.note_order", { count: summary.outOfOrder.length }));
  if (summary.stats.some((st) => st.undecided)) items.push(t("session.note_undecided"));
  if (bundle.unknownKeys.length) items.push(unknownKeysNote(new Set(bundle.unknownKeys), masked));
  return items;
}
