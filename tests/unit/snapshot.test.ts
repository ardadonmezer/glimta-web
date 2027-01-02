import { describe, expect, it } from "vitest";
import { readDocument } from "../../src/reader/read";
import { mean, statsOf, summarise } from "../../src/reader/snapshot";
import type { SnapshotBundle } from "../../src/reader/types";

const scan = (t: number, nets: Array<[string, number | null, number | undefined]>) => ({
  schema_version: 3,
  scanned_at: `2026-10-06T00:00:${String(t).padStart(2, "0")}+00:00`,
  source_platform: "android",
  // Rev 17: one value in a scan tells nothing by itself (D89); these scans say that their times are hearing times.
  last_heard_basis: "heard",
  networks: nets.map(([bssid, signal, seen]) => ({ bssid, signal_dbm: signal, ...(seen === undefined ? {} : { last_seen_boottime_s: seen }) })),
});

function bundle(scans: unknown[], warmup = 0): SnapshotBundle {
  const doc = readDocument(JSON.stringify({ kind: "snapshot", bundle_version: 1, meta: { site: { id: "s", name: "S" }, started_at: "a", ended_at: "b", warmup_scans: warmup }, scans }));
  if (doc.kind !== "snapshot") throw new Error("not a bundle");
  return doc.bundle;
}

describe("section 6 freshness and statistics (D28)", () => {
  it("a repeat from a cache is not a sample; absence from the previous scan makes the next one fresh", () => {
    const b = bundle([
      scan(0, [["02:00:00:00:00:01", -60, 100]]),
      scan(5, [["02:00:00:00:00:01", -61, 100]]), // same last_seen: a repeat
      scan(10, []),
      scan(15, [["02:00:00:00:00:01", -70, 100]]), // absent before: fresh even with an old last_seen
      scan(20, [["02:00:00:00:00:01", -66, 120]]),
    ]);
    const s = summarise(b).stats[0]!;
    expect(s.returned).toBe(4);
    expect(s.freshScans).toBe(3);
    expect(s.fresh).toEqual([-60, -70, -66]);
    expect([s.min, s.mean, s.max]).toEqual([-70, -65.3, -60]);
  });

  it("warm-up scans are the reference, never a sample, and not part of N", () => {
    const b = bundle([scan(0, [["02:00:00:00:00:01", -50, 100]]), scan(5, [["02:00:00:00:00:01", -60, 100]]), scan(10, [["02:00:00:00:00:01", -62, 110]])], 1);
    const summary = summarise(b);
    expect(summary.counted).toBe(2);
    expect(summary.stats[0]).toMatchObject({ returned: 2, freshScans: 1, fresh: [-62] });
  });

  it("without last_seen_boottime_s a repeat cannot be told from a sample: undecided, not used", () => {
    const b = bundle([scan(0, [["02:00:00:00:00:01", -60, undefined]]), scan(5, [["02:00:00:00:00:01", -61, undefined]])]);
    expect(summarise(b).stats[0]).toMatchObject({ returned: 2, freshScans: 1, fresh: [-60], undecided: 1 });
  });

  it("a fresh sample with no signal adds no value", () => {
    const b = bundle([scan(0, [["02:00:00:00:00:01", null, 1]])]);
    expect(summarise(b).stats[0]).toMatchObject({ returned: 1, freshScans: 1, fresh: [], min: undefined, mean: undefined, max: undefined });
  });

  it("across an invalid scan a repeat is not a sample: fresh only when last_seen grew, else undecided; out-of-order scans are reported, not re-sorted", () => {
    const b = bundle([scan(10, [["02:00:00:00:00:01", -60, 1], ["02:00:00:00:00:02", -70, 1]]), { schema_version: 3 }, scan(5, [["02:00:00:00:00:01", -61, 1], ["02:00:00:00:00:02", -72, 9], ["02:00:00:00:00:03", -80, 9]])]);
    const summary = summarise(b);
    expect(summary.invalid).toBe(1);
    expect(summary.counted).toBe(2);
    const by = new Map(summary.stats.map((s) => [s.bssid, s]));
    expect(by.get("02:00:00:00:00:01")).toMatchObject({ fresh: [-60], freshScans: 1, undecided: 1 });
    expect(by.get("02:00:00:00:00:02")).toMatchObject({ fresh: [-70, -72], freshScans: 2 });
    // New after the gap: it may have been in the invalid scan, so it cannot be told.
    expect(by.get("02:00:00:00:00:03")).toMatchObject({ fresh: [], freshScans: 0, undecided: 1 });
    expect(summary.outOfOrder).toEqual([2]);
  });

  it("a network seen only in warm-up has no statistics row", () => {
    const b = bundle([scan(0, [["02:00:00:00:00:01", -60, 1], ["02:00:00:00:00:02", -70, 1]]), scan(5, [["02:00:00:00:00:01", -61, 2]])], 1);
    const summary = summarise(b);
    expect(summary.stats.map((s) => s.bssid)).toEqual(["02:00:00:00:00:01"]);
    expect(summary.series).toHaveLength(2);
  });
  it("its own figures count nothing and hold no value (D86)", () => {
    const b = bundle([scan(0, [["02:00:00:00:00:02", -70, 1]]), scan(5, [])], 1);
    expect(statsOf(summarise(b).series[0]!, "heard")).toMatchObject({ returned: 0, freshScans: 0, undecided: 0, values: [], min: undefined, mean: undefined, max: undefined });
  });

  it("warmup_scans beyond the scan count is reported", () => {
    expect(summarise(bundle([scan(0, [])], 3)).warmupExceeds).toBe(true);
  });

  it("the mean is over the values given, to 0.1 dB; none gives none", () => {
    expect(mean([-75, -73, -76, -74])).toBe(-74.5);
    expect(mean([-70, -66, -60])).toBe(-65.3);
    expect(mean([])).toBeUndefined();
  });
});
