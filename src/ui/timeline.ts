/**
 * The time axis of a session (docs/DECISIONS.md, D99): where each turn stands,
 * and the marks of a clock axis from seconds to years. Pure functions.
 */
import type { SessionBundle } from "../reader/types";
import { isStamp } from "../reader/stamp";

const ms = (iso: string | undefined): number | undefined => {
  if (iso === undefined || !isStamp(iso)) return undefined;
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : undefined;
};

/**
 * The place in time of every turn, in milliseconds; undefined when the clock
 * cannot be used. A turn without a time gets a place between its neighbours,
 * which is a place on the chart and never a time to print.
 */
export function turnTimes(bundle: SessionBundle): number[] | undefined {
  const { turns, scans } = bundle;
  const known: Array<number | undefined> = [];
  for (const turn of turns) {
    if (turn.kind === "skipped") {
      known.push(ms(turn.at));
      continue;
    }
    const entry = scans[turn.scan]!;
    const time = ms(entry.ok ? entry.record.scannedAt : entry.scannedAt);
    if (entry.ok && time === undefined) return undefined;
    known.push(time);
  }
  const out: number[] = [];
  let last = -1;
  const place = (from: number, count: number, start: number, step: number): void => {
    for (let k = 0; k < count; k++) out[from + k] = start + step * k;
  };
  known.forEach((time, i) => {
    if (time === undefined) return;
    const gap = i - last - 1;
    if (last >= 0) {
      const step = (time - out[last]!) / (gap + 1);
      place(last + 1, gap, out[last]! + step, step);
    } else if (gap) {
      const start = ms(bundle.startedAt);
      const step = start !== undefined && start <= time ? (time - start) / gap : bundle.intervalS * 1000;
      place(0, gap, time - gap * step, step);
    }
    out[i] = time;
    last = i;
  });
  const step = bundle.intervalS * 1000;
  place(last + 1, turns.length - last - 1, out[last]! + step, step);
  if (out.some((time, i) => i > 0 && time < out[i - 1]!)) return undefined;
  return out.length > 1 && out[0] === out[out.length - 1] ? undefined : out;
}

/** How far the clock on the axis is ahead of UTC at a moment, in milliseconds. */
export type Offset = (ms: number) => number;
/** The viewer's own time zone. */
export const viewerOffset: Offset = (at) => -new Date(at).getTimezoneOffset() * 60_000;
/** The offset a time was written with; 0 for one that is no time. */
export function writtenOffset(iso: string): Offset {
  const m = isStamp(iso) ? /([+-])(\d\d):(\d\d)$/.exec(iso) : null;
  const value = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) * 60_000 : 0;
  return () => value;
}
/** `GMT+1`, `GMT-3:30`, `GMT`; as a file writes it: `+01:00`. */
export function offsetText(offset: number, written = false): string {
  const minutes = Math.round(Math.abs(offset) / 60_000);
  if (written) return `${offset < 0 ? "-" : "+"}${[Math.floor(minutes / 60), minutes % 60].map((v) => String(v).padStart(2, "0")).join(":")}`;
  if (!minutes) return "GMT";
  const rest = minutes % 60;
  return `GMT${offset < 0 ? "-" : "+"}${Math.floor(minutes / 60)}${rest ? `:${String(rest).padStart(2, "0")}` : ""}`;
}

export interface Tick {
  ms: number;
  label: string;
  /** The date under the label, where the day changes. */
  date?: string;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Widths at 11 px, with the space between two labels. */
const WIDE = { seconds: 66, minutes: 50, day: 84, month: 64, year: 44, date: 78 };
type Step = { unit: "time" | "day" | "month"; n: number; about: number; min: number };
const STEPS: Step[] = [
  ...[1, 2, 5, 10, 15, 30].map((n): Step => ({ unit: "time", n: n * SECOND, about: n * SECOND, min: WIDE.seconds })),
  ...[1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720].map((n): Step => ({ unit: "time", n: n * MINUTE, about: n * MINUTE, min: WIDE.minutes })),
  ...[1, 2, 7, 14].map((n): Step => ({ unit: "day", n, about: n * DAY, min: WIDE.day })),
  ...[1, 2, 3, 6].map((n): Step => ({ unit: "month", n, about: n * 30.4 * DAY, min: WIDE.month })),
  ...[1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].map((n): Step => ({ unit: "month", n: n * 12, about: n * 365 * DAY, min: WIDE.year })),
];

/** The clock's own reading of a moment, as if it were UTC, and back; a reading the clock skips has no moment. */
const reading = (at: number, offset: Offset): number => at + offset(at);
function moment(read: number, offset: Offset): number | undefined {
  let at = read - offset(read);
  at = read - offset(at);
  return reading(at, offset) === read ? at : undefined;
}
const iso = (read: number): string => new Date(read).toISOString().replace(/^\+0*(?=\d{4})/, "");

/** The marks between two moments for an axis of `width` px. */
export function timeTicks(from: number, to: number, width: number, offset: Offset): Tick[] {
  const first = reading(from, offset);
  const last = reading(to, offset);
  const seconds = (at: number): Tick => ({ ms: at, label: iso(reading(at, offset)).slice(11, 19) });
  const step = to > from ? STEPS.find((s) => (width * s.about) / (to - from) >= s.min) : undefined;
  const ticks: Tick[] = [];
  const add = (read: number, label: string): void => {
    const at = moment(read, offset);
    if (at !== undefined && at >= from && at <= to && at > (ticks.at(-1)?.ms ?? -Infinity)) ticks.push({ ms: at, label });
  };
  if (step?.unit === "time") {
    const end = step.n < MINUTE ? 19 : 16;
    for (let r = Math.ceil(first / step.n) * step.n; r <= last; r += step.n) add(r, iso(r).slice(11, end));
  } else if (step?.unit === "day") {
    // Weeks begin on a Monday; day 0 was a Thursday.
    const shift = step.n >= 7 ? 4 : 0;
    for (let d = Math.ceil((first / DAY - shift) / step.n) * step.n + shift; d * DAY <= last; d += step.n) add(d * DAY, iso(d * DAY).slice(0, 10));
  } else if (step) {
    const month = (r: number): number => new Date(r).getUTCFullYear() * 12 + new Date(r).getUTCMonth();
    for (let m = Math.ceil(month(first) / step.n) * step.n; m <= month(last); m += step.n) {
      const read = new Date(0).setUTCFullYear(Math.floor(m / 12), m % 12, 1);
      add(read, iso(read).slice(0, step.n % 12 ? 7 : 4));
    }
  }
  // Too short for two marks: the two ends themselves.
  const few = ticks.length < 2;
  const out = few ? (to > from && width >= WIDE.seconds ? [seconds(from), seconds(to)] : [seconds(from)]) : ticks;
  if ((few || step?.unit === "time") && iso(first).slice(0, 10) !== iso(last).slice(0, 10)) {
    const day = (tick: Tick): string => iso(reading(tick.ms, offset)).slice(0, 10);
    const dated = out.filter((tick, i) => i === 0 || day(tick) !== day(out[i - 1]!));
    const px = (a: Tick, b: Tick): number => ((b.ms - a.ms) / (to - from)) * width;
    // The day change matters more than the day the axis begins in.
    if (dated.length > 1 && px(dated[0]!, dated[1]!) < WIDE.date) dated.shift();
    for (const tick of dated) tick.date = day(tick);
  }
  return out;
}
