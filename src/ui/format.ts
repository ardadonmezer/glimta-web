/** Turning fields into words. Every sentence comes from the locale file. */
import { t } from "../i18n";
import type { Coded } from "../reader/enums";
import type { Field } from "../reader/types";

/** The four missing states, worded. */
export function missingText(kind: Exclude<Field<unknown>["kind"], "value">): string {
  return t(`value.${kind}`);
}

export function fieldText<T>(field: Field<T>, format: (value: T) => string): string {
  return field.kind === "value" ? format(field.value) : missingText(field.kind);
}

/** A code from a closed list: as written when known, "unknown source" otherwise. */
export function codeText(code: Coded): string {
  return code.recognised ? code.code : t("value.unknown_source");
}

export const mhz = (v: number): string => t("unit.mhz", { value: v });
export const dbm = (v: number): string => t("unit.dbm", { value: v });
export const yesNo = (v: boolean): string => t(v ? "value.yes" : "value.no");
export const generationText = (n: number): string => t("unit.generation", { n });

/** iw reports channel utilisation as N/255; the page shows a percentage and keeps N in the title. */
export function utilisationPercent(raw: number): number {
  return Math.round((raw / 255) * 100);
}

/** Signal classes used by the chart legend and the table, by label never by colour alone. */
export type SignalClass = "strong" | "fair" | "weak";

export function signalClass(dbmValue: number): SignalClass {
  if (dbmValue >= -60) return "strong";
  if (dbmValue >= -75) return "fair";
  return "weak";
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
}

/**
 * The file's stamp in the viewer's time zone. Built from formatToParts so
 * the layout is the same whatever the browser locale; the zone is named by
 * its offset. A stamp Date cannot parse gives no local time, and the page
 * shows the stamp as written only - never a guess.
 */
export function localTime(iso: string, timeZone?: string): LocalTime {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return { local: undefined, date: undefined };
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
  return { local: `${date} ${hour}:${part["minute"]}:${part["second"]} ${part["timeZoneName"] ?? ""}`.trim(), date };
}

/** File size in SI units (kB = 1000 bytes), one decimal; bytes are exact. */
export function fileSize(bytes: number): string {
  if (bytes < 1000) return t("unit.bytes", { value: bytes });
  if (bytes < 1000 * 1000) return t("unit.kb", { value: (bytes / 1000).toFixed(1) });
  return t("unit.mb", { value: (bytes / 1000 / 1000).toFixed(1) });
}
