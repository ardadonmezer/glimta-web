/**
 * The closed value lists of schema version 3 (schema/export-schema-v3.md,
 * section 3). A code outside its list is shown as "unknown source", never
 * rejected: a newer writer may add one, and a reader must not refuse a file
 * over a label.
 */
export const PLATFORMS = ["linux", "windows", "android"] as const;
export const BANDS = ["2.4", "5", "6"] as const;
export const CHANNEL_SOURCES = ["ds", "ht", "freq"] as const;
export const CENTER_SOURCES = [
  "vht",
  "ht",
  "primary",
  "he-6ghz",
  "he-6ghz-inferred",
  "eht-6ghz",
  "android-framework",
] as const;
export const GENERATION_IE = [
  "eht",
  "he",
  "vht",
  "ht",
  "legacy-rates",
  "no-generation-ie",
  "android-framework",
] as const;
export const GENERATION_IGNORED = ["vht-on-2.4", "vht-band-unknown"] as const;
export const VENDOR_BASIS = ["oui", "inferred-from-bssid", "unknown"] as const;
export const MFP = ["required", "capable", "none", "no_rsn"] as const;

/** A code read from the file, and whether this reader knows it. */
export interface Coded {
  code: string;
  recognised: boolean;
}

export function coded(code: string, list: readonly string[]): Coded {
  return { code, recognised: list.includes(code) };
}
