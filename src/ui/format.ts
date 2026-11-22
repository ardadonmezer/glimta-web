/** Turning fields into words. Every sentence comes from the locale file. */
import { t } from "../i18n";
import type { Coded } from "../reader/enums";
import type { Field, MissingKind } from "../reader/types";

/**
 * The shared words for "no value" (design tokens `shared_words`; D25):
 * null -> "unread", absent -> "not recorded", not_available -> "not
 * collected", not_applicable -> "not applicable".
 */
export function missingText(kind: MissingKind): string {
  return t(`value.${kind}`);
}

/** In a dense table, "not recorded" is an em dash with the word as its tooltip and in a legend (D25). */
export const DASH = "—";
export function missingCell(kind: MissingKind): { text: string; title: string | undefined } {
  return kind === "not_recorded" ? { text: DASH, title: missingText(kind) } : { text: missingText(kind), title: undefined };
}

export function fieldText<T>(field: Field<T>, format: (value: T) => string): string {
  return field.kind === "value" ? format(field.value) : missingText(field.kind);
}

/** A code from a closed list: as written when known, "unknown" otherwise (principle 4). */
export function codeText(code: Coded): string {
  return code.recognised ? code.code : t("value.unknown");
}

/** 5.4: a suite name, or "unknown suite (<raw>)" for one the list does not hold. */
export function suiteText(code: Coded): string {
  return code.recognised ? code.code : t("value.unknown_suite", { code: code.code });
}

export const mhz = (v: number): string => t("unit.mhz", { value: v });
export const dbm = (v: number): string => t("unit.dbm", { value: Number.isInteger(v) ? v : v.toFixed(1) });
export const yesNo = (v: boolean): string => t(v ? "value.yes" : "value.no");
export const generationText = (g: { n: number; recognised: boolean }): string => (g.recognised ? t("unit.generation", { n: g.n }) : t("value.unknown"));

/** iw reports channel utilisation as N/255; the page shows a percentage and keeps N in the title. */
export function utilisationPercent(raw: number): number {
  return Math.round((raw / 255) * 100);
}

/**
 * The shared signal class (tokens `signal.shared_class`; D26): >= -60 4 bars
 * ok, >= -70 3 bars ok, >= -77 2 bars warn, else 1 bar bad. The number is
 * always shown beside it; the bar count is the second cue to the colour.
 */
export interface SignalClass {
  bars: 1 | 2 | 3 | 4;
  tone: "ok" | "warn" | "bad";
}
export function signalClass(dbmValue: number): SignalClass {
  if (dbmValue >= -60) return { bars: 4, tone: "ok" };
  if (dbmValue >= -70) return { bars: 3, tone: "ok" };
  if (dbmValue >= -77) return { bars: 2, tone: "warn" };
  return { bars: 1, tone: "bad" };
}
export const barsText = (c: SignalClass): string => t("signal.bars", { n: c.bars });

/**
 * SSID display (tokens `ssid_display`; 3.3): these characters are never
 * shown raw - Unicode Cc, the bidi controls, the line and paragraph
 * separators, the direction marks and the Arabic letter mark.
 */
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u2028\u2029\u200e\u200f\u061c]/u;
export const hasControl = (text: string): boolean => CONTROL_RE.test(text);
const codePoint = (ch: string): string => `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;

export type NamePart = { kind: "text"; text: string } | { kind: "code"; code: string } | { kind: "edge_space" };

/** A name split into text runs, boxed codes and faint edge spaces; the stored value is untouched. */
export function nameParts(name: string): NamePart[] {
  const parts: NamePart[] = [];
  const chars = Array.from(name);
  chars.forEach((ch, i) => {
    if (CONTROL_RE.test(ch)) parts.push({ kind: "code", code: codePoint(ch) });
    else if (ch === " " && (i === 0 || i === chars.length - 1)) parts.push({ kind: "edge_space" });
    else {
      const last = parts[parts.length - 1];
      if (last?.kind === "text") last.text += ch;
      else parts.push({ kind: "text", text: ch });
    }
  });
  return parts;
}

/** The plain-text form for places that cannot draw a box (SVG text, tooltips): `<U+202E>`, edge space as U+2420. */
export function namePlain(name: string): string {
  return nameParts(name)
    .map((p) => (p.kind === "text" ? p.text : p.kind === "code" ? `<${p.code}>` : "␠"))
    .join("");
}

/** ISO date/time as the file wrote it, shown unchanged: the offset is part of the measurement. */
export function scannedAtText(iso: string): string {
  return iso.replace("T", " ");
}

export interface LocalTime {
  /** `YYYY-MM-DD HH:MM:SS GMT+2` in the viewer's zone, or undefined when the stamp does not parse. */
  local: string | undefined;
  /** The date part of `local`, for the report header. */
  date: string | undefined;
  /** `HH:MM:SS` in the viewer's zone. */
  time: string | undefined;
}

/**
 * The file's stamp in the viewer's time zone. Built from formatToParts so
 * the layout is the same whatever the browser locale; the zone is named by
 * its offset. A stamp Date cannot parse gives no local time, and the page
 * shows the stamp as written only - never a guess.
 */
export function localTime(iso: string, timeZone?: string): LocalTime {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return { local: undefined, date: undefined, time: undefined };
  const fmt = new Intl.DateTimeFormat("en-GB", {
    ...(timeZone ? { timeZone } : {}),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "shortOffset",
  });
  const part: Record<string, string> = {};
  for (const p of fmt.formatToParts(new Date(ms))) part[p.type] = p.value;
  const date = `${part["year"]}-${part["month"]}-${part["day"]}`;
  const hour = part["hour"] === "24" ? "00" : part["hour"];
  const time = `${hour}:${part["minute"]}:${part["second"]}`;
  return { local: `${date} ${time} ${part["timeZoneName"] ?? ""}`.trim(), date, time };
}

/** A UTC stamp for a tooltip: `2026-11-20 10:00:00 UTC`, or the stamp as written when it does not parse. */
export function utcText(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

/** A duration in whole seconds as `1 h 2 min 5 s`; undefined when either stamp does not parse. */
export function durationText(fromIso: string, toIso: string): string | undefined {
  const a = Date.parse(fromIso);
  const b = Date.parse(toIso);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return undefined;
  let s = Math.round((b - a) / 1000);
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  const parts: string[] = [];
  if (h) parts.push(t("unit.hours", { value: h }));
  if (m) parts.push(t("unit.minutes", { value: m }));
  if (s || !parts.length) parts.push(t("unit.seconds", { value: s }));
  return parts.join(" ");
}

/** File size in SI units (kB = 1000 bytes), one decimal; bytes are exact. */
export function fileSize(bytes: number): string {
  if (bytes < 1000) return t("unit.bytes", { value: bytes });
  if (bytes < 1000 * 1000) return t("unit.kb", { value: (bytes / 1000).toFixed(1) });
  return t("unit.mb", { value: (bytes / 1000 / 1000).toFixed(1) });
}
