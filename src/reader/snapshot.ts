/**
 * Aggregates over a snapshot's scans (contract section 6; D28). Nothing is
 * stored in the file; everything here is computed from the scans: from fresh
 * samples, or from every listed scan when the file's times are delivery times
 * (D63).
 */
import type { BundleScan, NetworkRecord, ScanRecord, SnapshotBundle } from "./types";

/** One BSS in one scan. */
export interface Sample {
  scanIndex: number;
  warmup: boolean;
  network: NetworkRecord;
  signal: number | undefined;
  /**
   * Section 6: fresh, a repeat (the value did not advance), or undecidable
   * (last_seen_boottime_s missing). "listed" when the values are delivery
   * times: then no sample is told fresh or repeated.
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
  /** Non-warm-up valid scans that returned this BSS (cache repeats included): presence with delivery times. */
  returned: number;
  /**
   * Presence without delivery times (section 6; addendum R2): non-warm-up
   * scans in which this BSS was reported as fresh. A BSS missing from a scan
   * is never "gone"; a repeat is not a sample.
   */
  freshScans: number;
  /** Fresh samples with a signal, outside warm-up. */
  fresh: number[];
  /** Samples outside warm-up whose freshness could not be decided. */
  undecided: number;
  /** The signals min / mean / max are taken over: the fresh ones, or with delivery times every listed scan's. */
  values: number[];
  min: number | undefined;
  /** Section 6: min / max / mean, over `values`. */
  mean: number | undefined;
  max: number | undefined;
}

export interface SnapshotSummary {
  /** Section 6: last_seen_boottime_s says when the list was delivered, not when a network was heard. */
  deliveryTimes: boolean;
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
 * Section 6, the delivery-time test: every scan of the bundle has two or more
 * records with a usable value, and within each scan those values lie within
 * 10 ms. Told from the values only, never from the platform. A scan that could
 * not be read is skipped (section 7); warm-up scans count (D63). The spread
 * is compared in whole microseconds, the finest step a producer writes, so
 * the binary fraction of a value never decides at the limit.
 */
export function hasDeliveryTimes(bundle: SnapshotBundle): boolean {
  const scans = okScans(bundle);
  return (
    scans.length > 0 &&
    scans.every(({ record }) => {
      const times = record.networks.map((n) => num(n.lastSeenBoottimeS)).filter((v): v is number => v !== undefined);
      if (times.length < 2) return false;
      let lo = Infinity;
      let hi = -Infinity;
      for (const v of times) {
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      return Math.round((hi - lo) * 1e6) <= DELIVERY_LIMIT_US;
    })
  );
}

/** Section 6 for one BSS, over its samples outside warm-up; with none of those, nothing is counted and there is no value (D86). */
export function statsOf(s: NetworkSeries, deliveryTimes: boolean): NetworkStats {
  const counting = s.samples.filter((x) => !x.warmup);
  const signals = (list: Sample[]): number[] => list.filter((x) => x.signal !== undefined).map((x) => x.signal!);
  const fresh = signals(counting.filter((x) => x.freshness === "fresh"));
  const values = deliveryTimes ? signals(counting) : fresh;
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
  const deliveryTimes = hasDeliveryTimes(bundle);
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
      if (deliveryTimes) freshness = "listed";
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
  const stats = series.filter((s) => s.samples.some((x) => !x.warmup)).map((s) => statsOf(s, deliveryTimes));
  return {
    deliveryTimes,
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
