/**
 * Contract 3.6: which numbers a reader may use. A number outside its range,
 * or anything that is not a number where one belongs, is unknown; the file
 * still opens and nothing is clamped (D65).
 */
const WIDTHS = [20, 40, 80, 160, 320];

const int =
  (lo: number, hi: number) =>
  (v: unknown): boolean =>
    Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const num =
  (lo: number, hi: number) =>
  (v: unknown): boolean =>
    typeof v === "number" && v >= lo && v <= hi;

/** The numeric per-BSS fields, limits included. `generation` has no range in 3.6: an int outside 4..7 is an unknown code. */
export const NUMERIC_FIELDS: Record<string, (v: unknown) => boolean> = {
  freq_mhz: int(100, 100000),
  center_freq_mhz: int(100, 100000),
  center_freq2_mhz: int(100, 100000),
  channel: int(0, 255),
  width_mhz: (v) => WIDTHS.includes(v as number),
  signal_dbm: num(-130, 30),
  last_seen_boottime_s: num(0, 9999999999),
  age_s: num(0, 9999999999), // not in rev 16 (D76)
  station_count: int(0, 65535),
  channel_utilisation: int(0, 255),
  mlo_link_id: int(0, 14), // 3.2, 4.3
  generation: Number.isInteger,
};

/** Whether `key` is a numeric field whose value (not null) cannot be used. */
export const isUnusable = (key: string, value: unknown): boolean => Object.hasOwn(NUMERIC_FIELDS, key) && value !== null && !NUMERIC_FIELDS[key]!(value);

/** Contract 3.7: accepted and ignored, whatever they hold (D67). */
export const OBSERVATION_FIELDS: readonly string[] = ["element_ids", "element_ids_truncated", "elements_source", "beacon_interval_tu", "capability", "country"];
