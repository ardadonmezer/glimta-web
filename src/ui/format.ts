/** Turning fields into words. Every sentence comes from the locale file. */
import { t } from "../i18n";
import type { Coded } from "../reader/enums";
import type { Field, MissingKind } from "../reader/types";
import { isStamp } from "../reader/stamp";
import { codePoint, hasControl } from "./control";

export { isStamp };

/**
 * The shared words for "no value" (design tokens `shared_words`; D25):
 * null -> "unread", absent -> "not recorded", not_available -> "not
 * collected", not_applicable -> "not applicable"; an unusable value (3.6,
 * D70) -> "unknown".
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

/** 5.4: a suite name, or "unknown suite (<raw>)" for one the list does not hold; masked, without the code (D79). */
export function suiteText(code: Coded, masked = false): string {
  return code.recognised ? code.code : masked ? t("value.unknown_suite_masked") : t("value.unknown_suite", { code: code.code });
}

export const mhz = (v: number): string => t("unit.mhz", { value: v });
export const dbm = (v: number): string => t("unit.dbm", { value: Number.isInteger(v) ? v : v.toFixed(1) });
export const yesNo = (v: boolean): string => t(v ? "value.yes" : "value.no");
export const generationText = (n: number): string => t("unit.generation", { n });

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

export type NamePart = { kind: "text"; text: string } | { kind: "code"; code: string } | { kind: "edge_space" };

/** A name split into text runs, boxed codes and faint edge spaces; the stored value is untouched. */
export function nameParts(name: string): NamePart[] {
  const parts: NamePart[] = [];
  const chars = Array.from(name);
  chars.forEach((ch, i) => {
    if (hasControl(ch)) parts.push({ kind: "code", code: codePoint(ch) });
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

/** A time as a masked report prints it: as written, or "unknown" when it is not one (D79). */
export const maskedStamp = (iso: string | undefined): string => (iso !== undefined && isStamp(iso) ? iso : t("value.unknown"));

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

/** A time span in words: days from 48 hours on (without seconds), else `1 h 2 min 5 s`; a fraction keeps one decimal, or two digits below one second. */
export function spanText(seconds: number): string {
  if (seconds > 0 && seconds < 1) return t("unit.seconds", { value: Number(seconds.toPrecision(2)) });
  let s = Math.round(seconds * 10) / 10;
  const parts: string[] = [];
  const days = s >= 2 * 86400 ? Math.floor(s / 86400) : 0;
  if (days) parts.push(t("unit.days", { value: days }));
  s -= days * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s = Math.round((s - m * 60) * 10) / 10;
  if (h) parts.push(t("unit.hours", { value: h }));
  if (m) parts.push(t("unit.minutes", { value: m }));
  if ((s && !days) || !parts.length) parts.push(t("unit.seconds", { value: s }));
  return parts.join(" ");
}

/** File size in SI units (kB = 1000 bytes), one decimal; bytes are exact. */
export function fileSize(bytes: number): string {
  if (bytes < 1000) return t("unit.bytes", { value: bytes });
  if (bytes < 1000 * 1000) return t("unit.kb", { value: (bytes / 1000).toFixed(1) });
  return t("unit.mb", { value: (bytes / 1000 / 1000).toFixed(1) });
}
