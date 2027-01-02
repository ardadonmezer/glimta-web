/**
 * The closed value lists of the shared contract rev 17
 * (schema/shared-export-schema-v1-rev17.md, sections 3.1, 3.2, 5). A value
 * outside its list is shown as "unknown" and the file is kept (principle 4):
 * a newer writer may add one, and a reader never refuses a file over a label.
 */
export const PLATFORMS = ["linux", "windows", "android"] as const;
/** 3.1: the part of `source` before the first colon. */
export const SOURCE_ORIGINS = ["iw", "nl80211", "wifimanager", "wlanapi", "mock"] as const;
/** 6: origins whose writer knows that it has hearing times. */
export const HEARING_ORIGINS: readonly string[] = ["iw", "nl80211", "wlanapi"];
/** 3.1, 7b: which kind of time last_seen_boottime_s is. */
export const HEARD_BASIS = ["heard", "delivered"] as const;
/** 7b, a session: closed lists. Any other value is read as "unknown" and never shown as written. */
export const SESSION_STATES = ["completed", "stopped", "aborted", "interrupted"] as const;
export const END_CODES = ["scan_failed", "scan_in_progress", "write_denied", "disk_full", "write_failed", "internal_error"] as const;
export const SKIP_CODES = ["scan_in_progress", "scan_failed"] as const;
export const UNREAD_CODES = ["record_missing", "record_unreadable", "record_schema", "record_invalid"] as const;
export const BANDS = ["2.4", "5", "6"] as const;
export const CHANNEL_SOURCES = ["ds", "ht", "freq"] as const;
/** 5.1. */
export const CENTER_SOURCES = ["primary", "ht", "vht", "he-6ghz", "he-6ghz-inferred", "eht-6ghz", "android-framework"] as const;
/** 5.2. */
export const GENERATION_IE = ["eht", "he", "vht", "ht", "legacy-rates", "no-generation-ie", "android-framework"] as const;
export const GENERATION_IGNORED = ["vht-on-2.4", "vht-band-unknown"] as const;
export const VENDOR_BASIS = ["oui", "inferred-from-bssid", "unknown"] as const;
export const MFP = ["required", "capable", "none", "no_rsn"] as const;

/** 5.3: the labels rsn_label() can return, and the full list with the WPA/<label> forms. */
export const RSN_LABELS = ["WPA2/WPA3", "WPA3", "OWE", "WPA2-Enterprise", "WPA2"] as const;
export const SECURITY_LABELS: readonly string[] = ["Open", "WPA", ...RSN_LABELS, ...RSN_LABELS.map((l) => `WPA/${l}`)];

/** 5.4: AKM suite names (00-0F-AC:N; 21-23 stay raw). */
export const AKM_SUITES = [
  "802.1X", "PSK", "FT-802.1X", "FT-PSK", "802.1X-SHA256", "PSK-SHA256", "TDLS", "SAE", "FT-SAE", "APPEERKEY",
  "802.1X-SUITE-B", "802.1X-SUITE-B-192", "FT-802.1X-SHA384", "FILS-SHA256", "FILS-SHA384", "FT-FILS-SHA256",
  "FT-FILS-SHA384", "OWE", "FT-PSK-SHA384", "PSK-SHA384", "SAE-EXT-KEY", "FT-SAE-EXT-KEY",
] as const;
/** 5.4: cipher suite names. */
export const CIPHER_SUITES = ["WEP-40", "TKIP", "CCMP-128", "WEP-104", "BIP-CMAC-128", "GCMP-128", "GCMP-256", "CCMP-256", "BIP-GMAC-128", "BIP-GMAC-256", "BIP-CMAC-256"] as const;
export const GROUP_CIPHERS: readonly string[] = [...CIPHER_SUITES, "no_rsn"];

/** A code read from the file, and whether this reader knows it. */
export interface Coded {
  code: string;
  recognised: boolean;
}

export function coded(code: string, list: readonly string[]): Coded {
  return { code, recognised: list.includes(code) };
}

/** 3.1: `<origin>:<detail>`. The detail is text and is never parsed for meaning. */
export function sourceOf(source: string): { origin: Coded; detail: string | undefined } {
  const colon = source.indexOf(":");
  return { origin: coded(colon < 0 ? source : source.slice(0, colon), SOURCE_ORIGINS), detail: colon < 0 ? undefined : source.slice(colon + 1) };
}
