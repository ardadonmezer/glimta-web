/**
 * Aggregates over a snapshot's scans (contract section 6; D28). Nothing is
 * stored in the file; everything here is computed from the scans: from fresh
 * samples, or from every listed scan when the file's times are not known to be
 * hearing times (D63, D89).
 */
import { HEARING_ORIGINS, sourceOf } from "./enums";
import type { BundleScan, HeardBasis, NetworkRecord, ScanRecord, SnapshotBundle } from "./types";

/** One BSS in one scan. */
export interface Sample {
  scanIndex: number;
  warmup: boolean;
  network: NetworkRecord;
  signal: number | undefined;
  /**
   * Section 6: fresh, a repeat (the value did not advance), or undecidable
   * (last_seen_boottime_s missing). "listed" when the values are delivery
   * times or the file does not tell: then no sample is told fresh or repeated.
   */
  freshness: "fresh" | "repeat" | "undecided" | "listed";
}

export interface NetworkSeries {
  bssid: string;
  /** The BSS as first seen, for its name, band and other fixed facts. */
  first: NetworkRecord;
  samples: Sample[];
}

export interface NetworkStats {
  bssid: string;
  first: NetworkRecord;
  /** Non-warm-up valid scans that returned this BSS (cache repeats included): presence when samples are not told apart. */
  returned: number;
  /**
   * Presence with hearing times (section 6; addendum R2): non-warm-up
   * scans in which this BSS was reported as fresh. A BSS missing from a scan
   * is never "gone"; a repeat is not a sample.
   */
  freshScans: number;
  /** Fresh samples with a signal, outside warm-up. */
  fresh: number[];
  /** Samples outside warm-up whose freshness could not be decided. */
  undecided: number;
  /** The signals min / mean / max are taken over: the fresh ones, or every listed scan's when samples are not told apart. */
  values: number[];
  min: number | undefined;
  /** Section 6: min / max / mean, over `values`. */
  mean: number | undefined;
  max: number | undefined;
}

export interface SnapshotSummary {
  /** Section 6: what last_seen_boottime_s says; undefined when no scan can be judged. Only "heard" tells samples fresh or repeated. */
  times: HeardBasis | undefined;
  /** Valid scans outside warm-up: the N of "seen in x of N". */
  counted: number;
  warmup: number;
  invalid: number;
  /** Scans whose scanned_at is earlier than the previous valid scan's (said, not re-sorted). */
  outOfOrder: number[];
  /** warmup_scans larger than the number of scans. */
  warmupExceeds: boolean;
  series: NetworkSeries[];
  stats: NetworkStats[];
}

const okScans = (bundle: SnapshotBundle): Array<Extract<BundleScan, { ok: true }>> => bundle.scans.filter((s): s is Extract<BundleScan, { ok: true }> => s.ok);

/** The mean, rounded to 0.1 dB (Linux rounds its RSSI mean to one decimal too). */
export function mean(values: number[]): number | undefined {
  if (!values.length) return undefined;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

const num = (f: NetworkRecord["signalDbm"]): number | undefined => (f.kind === "value" ? f.value : undefined);

/** Section 6: the values of one scan lie within 10 ms of each other. */
const DELIVERY_LIMIT_US = 10_000;

/**
 * Section 6, one scan: what its times are. Its own key, the bundle's key, an
 * origin that knows, then the spread of the values, which needs two of them;
 * undefined when none of these tells (D89). The spread is compared in whole
 * microseconds, the finest step a producer writes, so the binary fraction of a
 * value never decides at the limit.
 */
function scanBasis(record: ScanRecord, bundleBasis: HeardBasis | undefined): HeardBasis | undefined {
  const named = record.heardBasis ?? bundleBasis;
  if (named) return named;
  if (record.source.kind === "value" && HEARING_ORIGINS.includes(sourceOf(record.source.value).origin.code)) return "heard";
  let count = 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (const n of record.networks) {
    const v = num(n.lastSeenBoottimeS);
    if (v === undefined) continue;
    count += 1;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (count < 2) return undefined;
  return Math.round((hi - lo) * 1e6) <= DELIVERY_LIMIT_US ? "delivered" : "heard";
}

/**
 * Section 6, the whole bundle: delivery times when every scan that can be
 * judged has them, hearing times when one has not, undefined when none can be
 * judged. Warm-up scans are judged; scans that could not be read are not.
 */
export function timesOf(bundle: SnapshotBundle): HeardBasis | undefined {
  const judged = new Set(okScans(bundle).map((s) => scanBasis(s.record, bundle.heardBasis)));
  return judged.has("heard") ? "heard" : judged.has("delivered") ? "delivered" : undefined;
}

/** Section 6 for one BSS, over its samples outside warm-up; with none of those, nothing is counted and there is no value (D86). */
export function statsOf(s: NetworkSeries, times: HeardBasis | undefined): NetworkStats {
  const counting = s.samples.filter((x) => !x.warmup);
  const signals = (list: Sample[]): number[] => list.filter((x) => x.signal !== undefined).map((x) => x.signal!);
  const fresh = signals(counting.filter((x) => x.freshness === "fresh"));
  const values = times === "heard" ? fresh : signals(counting);
  return {
    bssid: s.bssid,
    first: s.first,
    returned: counting.length,
    freshScans: counting.filter((x) => x.freshness === "fresh").length,
    fresh,
    undecided: counting.filter((x) => x.freshness === "undecided").length,
    values,
    min: values.length ? Math.min(...values) : undefined,
    mean: mean(values),
    max: values.length ? Math.max(...values) : undefined,
  };
}

/**
 * Freshness (section 6): fresh when the BSS was absent from the previous scan
 * or its last_seen_boottime_s grew. The previous scan is the bundle's previous
 * entry, warm-up included. After an invalid entry, a sample is fresh only when
 * its last_seen_boottime_s grew since the last valid scan, otherwise undecided.
 */
export function summarise(bundle: SnapshotBundle): SnapshotSummary {
  const times = timesOf(bundle);
  const seriesBy = new Map<string, NetworkSeries>();
  let previous: Map<string, NetworkRecord> | undefined;
  // After an invalid scan, the true previous scan is unknown: only a grown
  // last_seen_boottime_s against the last valid scan still proves a fresh sample.
  let afterGap = false;
  const outOfOrder: number[] = [];
  let lastTime: number | undefined;
  for (const entry of bundle.scans) {
    if (!entry.ok) {
      afterGap = true;
      continue;
    }
    const time = Date.parse(entry.record.scannedAt);
    if (Number.isFinite(time)) {
      if (lastTime !== undefined && time < lastTime) outOfOrder.push(entry.index);
      lastTime = time;
    }
    const current = new Map<string, NetworkRecord>();
    for (const n of entry.record.networks) {
      if (current.has(n.bssid)) continue; // a BSSID twice in one scan: the first counts
      current.set(n.bssid, n);
      const before = previous?.get(n.bssid);
      let freshness: Sample["freshness"];
      if (times !== "heard") freshness = "listed";
      else if (afterGap) {
        const a = before ? num(before.lastSeenBoottimeS) : undefined;
        const b = num(n.lastSeenBoottimeS);
        freshness = a !== undefined && b !== undefined && b > a ? "fresh" : "undecided";
      } else if (!before) freshness = "fresh";
      else {
        const a = num(before.lastSeenBoottimeS);
        const b = num(n.lastSeenBoottimeS);
        freshness = a === undefined || b === undefined ? "undecided" : b > a ? "fresh" : "repeat";
      }
      let series = seriesBy.get(n.bssid);
      if (!series) seriesBy.set(n.bssid, (series = { bssid: n.bssid, first: n, samples: [] }));
      series.samples.push({ scanIndex: entry.index, warmup: entry.warmup, network: n, signal: num(n.signalDbm), freshness });
    }
    previous = current;
    afterGap = false;
  }
  const valid = okScans(bundle);
  const counted = valid.filter((s) => !s.warmup).length;
  const series = [...seriesBy.values()];
  // A network seen only in warm-up scans has no place in the statistics (D28).
  const stats = series.filter((s) => s.samples.some((x) => !x.warmup)).map((s) => statsOf(s, times));
  return {
    times,
    counted,
    warmup: bundle.scans.filter((s) => s.warmup).length,
    invalid: bundle.scans.filter((s) => !s.ok).length,
    outOfOrder,
    warmupExceeds: bundle.warmupScans > bundle.scans.length,
    series,
    stats,
  };
}

/** The scan records of a bundle in file order (valid ones). */
export function bundleRecords(bundle: SnapshotBundle): ScanRecord[] {
  return okScans(bundle).map((s) => s.record);
}
