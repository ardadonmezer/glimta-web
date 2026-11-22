/**
 * Aggregates over a snapshot's scans (contract section 6; D28). Nothing is
 * stored in the file; everything here is computed from the scans, and only
 * from fresh samples.
 */
import type { BundleScan, NetworkRecord, ScanRecord, SnapshotBundle } from "./types";

/** One BSS in one scan. */
export interface Sample {
  scanIndex: number;
  warmup: boolean;
  network: NetworkRecord;
  signal: number | undefined;
  /** Section 6: fresh, a repeat (cache), or undecidable (last_seen_boottime_s missing). */
  freshness: "fresh" | "repeat" | "undecided";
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
  /** Non-warm-up valid scans that returned this BSS (cache repeats included). */
  returned: number;
  /**
   * Presence (section 6; addendum R2): non-warm-up scans with a fresh sample
   * of this BSS. A BSS missing from a scan is never "gone"; a repeat is not
   * a sample.
   */
  freshScans: number;
  /** Fresh samples with a signal, outside warm-up. */
  fresh: number[];
  /** Samples outside warm-up whose freshness could not be decided. */
  undecided: number;
  min: number | undefined;
  /** Section 6: min / max / mean, over fresh samples only. */
  mean: number | undefined;
  max: number | undefined;
}

export interface SnapshotSummary {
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

/**
 * Freshness (section 6): fresh when the BSS was absent from the previous scan
 * or its last_seen_boottime_s grew. The previous scan is the bundle's previous
 * entry, warm-up included. After an invalid entry, a sample is fresh only when
 * its last_seen_boottime_s grew since the last valid scan, otherwise undecided.
 */
export function summarise(bundle: SnapshotBundle): SnapshotSummary {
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
      if (afterGap) {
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
  const stats = series.filter((s) => s.samples.some((x) => !x.warmup)).map((s): NetworkStats => {
    const counting = s.samples.filter((x) => !x.warmup);
    const fresh = counting.filter((x) => x.freshness === "fresh" && x.signal !== undefined).map((x) => x.signal!);
    return {
      bssid: s.bssid,
      first: s.first,
      returned: counting.length,
      freshScans: counting.filter((x) => x.freshness === "fresh").length,
      fresh,
      undecided: counting.filter((x) => x.freshness === "undecided").length,
      min: fresh.length ? Math.min(...fresh) : undefined,
      mean: mean(fresh),
      max: fresh.length ? Math.max(...fresh) : undefined,
    };
  });
  return {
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
