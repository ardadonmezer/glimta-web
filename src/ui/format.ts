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
