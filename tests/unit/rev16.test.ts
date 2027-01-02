/** Contract rev 16, the reader side (docs/DECISIONS.md, D62-D68). Fixtures: scripts/make-rev16-fixtures.mjs. */
import { describe, expect, it } from "vitest";
import { fixtureText, rev16Fixtures } from "../../scripts/make-rev16-fixtures.mjs";
import { buildZip, bundleEntries } from "../../scripts/make-zip-fixtures.mjs";
import { readDocument, readDocumentBytes, readScan } from "../../src/reader/read";
import { summarise, timesOf } from "../../src/reader/snapshot";
import { securityConsistency } from "../../src/reader/security";
import { sourceOf } from "../../src/reader/enums";
import type { NetworkRecord, SnapshotBundle } from "../../src/reader/types";
import { hasControl, neutral } from "../../src/ui/control";
import { noteItems, unknownCodes } from "../../src/ui/notes";
import { generationSegments, securitySegments } from "../../src/ui/overview";
import { presenceText, rangeText, snapshotNoteItems } from "../../src/ui/snapshot";
import { sortNetworks } from "../../src/ui/table";
import { bundleFixture, fixture, scanFixture } from "./helpers";

const R = (name: string): string => `rev16/${name}`;

type Seen = number | string | boolean | null | undefined;
/** A bundle whose scans hold one BSS per value; undefined leaves the key out. */
function timed(scans: Seen[][], warmup = 0): SnapshotBundle {
  const doc = readDocument(
    JSON.stringify({
      kind: "snapshot",
      bundle_version: 1,
      meta: { site: { id: "s", name: "S" }, started_at: "a", ended_at: "b", warmup_scans: warmup },
      scans: scans.map((values, i) => ({
        schema_version: 3,
        scanned_at: `2026-12-20T10:00:0${i}+00:00`,
        source_platform: "linux",
        networks: values.map((v, k) => ({ bssid: `02:00:00:16:00:0${k}`, signal_dbm: -50 - i - k, ...(v === undefined ? {} : { last_seen_boottime_s: v }) })),
      })),
    }),
  );
  if (doc.kind !== "snapshot") throw new Error("not a bundle");
  return doc.bundle;
}
const record = (networks: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) =>
  readScan(JSON.stringify({ schema_version: 3, scanned_at: "2026-12-20T10:00:00+00:00", source_platform: "android", ...extra, networks: networks.map((n, i) => ({ bssid: `02:00:00:16:00:0${i}`, ...n })) }));
const one = (net: Record<string, unknown>): NetworkRecord => record([net]).networks[0]!;

describe("the fixtures", () => {
  for (const [name, value] of Object.entries(rev16Fixtures()))
    it(`${name} is what the script builds, and opens`, () => {
      expect(fixture(R(name))).toBe(fixtureText(value));
      const doc = readDocument(fixture(R(name)));
      if (doc.kind === "snapshot") expect(doc.bundle.scans.every((s) => s.ok)).toBe(true);
    });
});

describe("delivery times (6, D63)", () => {
  const delivered = (b: SnapshotBundle): boolean => timesOf(b) === "delivered";
  it("the limit: just under, at and just over 10 ms", () => {
    for (const base of [0, 1.1, 86400.7, 500000.123456, 31536000.3]) {
      const near = (d: number) => delivered(timed([[base, base + d], [base + 8, base + 8 + d]]));
      expect(near(0.009999), `${base} under`).toBe(true);
      expect(near(0.01), `${base} at`).toBe(true);
      expect(near(0.010001), `${base} over`).toBe(false);
    }
    // At the limit the plain difference can come out above 0.01; that must not decide.
    expect(1.11 - 1.1).toBeGreaterThan(0.01);
    expect(delivered(timed([[1.1, 1.11]]))).toBe(true);
  });

  it("one scan that breaks the pattern is enough", () => {
    expect(delivered(timed([[1, 1.001], [9, 9.001], [17, 17.001]]))).toBe(true);
    expect(delivered(timed([[1, 1.001], [9, 9.5], [17, 17.001]]))).toBe(false);
    // Rev 17: a scan with fewer than two values is not judged and breaks nothing (D89).
    expect(delivered(timed([[1, 1.001], [9]]))).toBe(true);
    expect(delivered(timed([[1, 1.001], []]))).toBe(true);
    // A warm-up scan is a scan of the bundle.
    expect(delivered(timed([[1, 2], [9, 9.001]], 1))).toBe(false);
  });

  it("two usable values are needed; a missing, null or unusable one is not counted", () => {
    expect(delivered(timed([[1, 1.001, undefined, null, "9", true, 1e10]]))).toBe(true);
    expect(delivered(timed([[1, undefined]]))).toBe(false);
    expect(delivered(timed([[1, "1"]]))).toBe(false);
    expect(delivered(timed([[undefined, undefined]]))).toBe(false);
  });

  it("a scan that cannot be read is skipped, as section 7 skips it", () => {
    const b = timed([[1, 1.001], [9, 9.001]]);
    b.scans.push({ index: 2, ok: false, error: { code: "invalid" }, warmup: false, scannedAt: undefined, networkCount: undefined });
    expect(delivered(b)).toBe(true);
  });

  const delivery = bundleFixture(R("android-delivery-snapshot.json"));
  const check = (b: SnapshotBundle): void => {
    const s = summarise(b);
    expect(s.times).toBe("delivered");
    expect(s.series.flatMap((x) => x.samples.map((y) => y.freshness)).every((f) => f === "listed")).toBe(true);
    const by = new Map(s.stats.map((st) => [st.bssid.slice(-2), st]));
    expect(presenceText(by.get("01")!, s)).toBe("listed in 4 of 4 scans");
    expect(presenceText(by.get("05")!, s)).toBe("listed in 3 of 4 scans");
    // Every listed scan: -52 + 0, -2, +1, -1.
    expect(by.get("01")!.values).toEqual([-52, -54, -51, -53]);
    expect(rangeText(by.get("01")!, s)).toBe("-54 dBm / -52.5 dBm / -51 dBm");
    expect(snapshotNoteItems(b, s)[0]).toBe("This file records when the scan list was delivered, not when each network was heard.");
    expect(snapshotNoteItems(b, s).join(" ")).not.toMatch(/fresh|repeat/i);
  };
  it("met: listed in N of M, statistics over every listed scan, the one note", () => check(delivery));
  it("the same as a zip", async () => {
    const doc = await readDocumentBytes(new Uint8Array(buildZip(bundleEntries(rev16Fixtures()["android-delivery-snapshot.json"], { descriptor: true, utf8: true }))));
    if (doc.kind !== "snapshot") throw new Error("not a snapshot");
    check(doc.bundle);
  });

  it("a listed scan without a signal gives no number; warm-up scans stay out of M", () => {
    const b = timed([[1, 1.001], [9, 9.001], [17, 17.001]], 1);
    const first = b.scans[1]!;
    if (first.ok) first.record.networks[0]!.signalDbm = { kind: "unread" };
    const s = summarise(b);
    expect(presenceText(s.stats[0]!, s)).toBe("listed in 2 of 2 scans");
    expect(rangeText(s.stats[0]!, s)).toBe("-52 dBm (one scan)");
  });

  it("a BSS without a usable value in a delivery-time file is listed like the others, never undecided", () => {
    const b = timed([[1, 1.001, undefined, null, 1e10], [9, 9.001, 9.002, 9.003, "9"]]);
    const s = summarise(b);
    expect(s.times).toBe("delivered");
    expect(s.stats.map((st) => [st.undecided, st.values.length, presenceText(st, s)])).toEqual(Array(5).fill([0, 2, "listed in 2 of 2 scans"]));
    expect(s.series.flatMap((x) => x.samples.map((y) => y.freshness)).every((f) => f === "listed")).toBe(true);
    expect([...s.stats.map((st) => rangeText(st, s)), ...snapshotNoteItems(b, s)].join(" ")).not.toMatch(/fresh|repeat/i);
  });

  it("not met: the values decide, not the platform", () => {
    const heard = summarise(bundleFixture(R("android-heard-snapshot.json")));
    expect(heard.times).toBe("heard");
    expect(presenceText(heard.stats[0]!, heard)).toBe("reported as fresh in 4 of 4 scans");
    expect(summarise(bundleFixture(R("linux-card-snapshot.json"))).times).toBe("heard");
    expect(delivered(timed([[5, 5]]))).toBe(true); // source_platform linux
  });

  it("a Windows value held over two scans is a repeat (3.2)", () => {
    const s = summarise(bundleFixture(R("windows-snapshot.json")));
    expect(s.times).toBe("heard");
    const held = s.stats.find((st) => st.bssid.endsWith("14"))!;
    expect(held).toMatchObject({ returned: 3, freshScans: 2 });
    expect(presenceText(held, s)).toBe("reported as fresh in 2 of 3 scans");
    expect(s.series.find((x) => x.bssid.endsWith("14"))!.samples.map((x) => x.freshness)).toEqual(["fresh", "repeat", "fresh"]);
  });
});

describe("associated (3.2, D64)", () => {
  const states = (nets: NetworkRecord[]) => nets.map((n) => (n.associated.kind === "value" ? n.associated.value : n.associated.kind));
  it("several true, a false MLD member, and a missing key", () => {
    const scan = bundleFixture(R("android-delivery-snapshot.json")).scans[0]!;
    expect(scan.ok && states(scan.record.networks)).toEqual([true, true, false, false, false]);
    expect(states(scanFixture(R("associated-missing.json")).networks)).toEqual([true, true, "not_recorded", "not_recorded"]);
  });
  it("a missing key is named in the notes as not recorded", () => {
    expect(noteItems(scanFixture(R("associated-missing.json")))).toContain("Not recorded for 2 of 4 networks (field name): associated.");
    expect(noteItems(record([{ ssid: "a" }])).join(" ")).toMatch(/Not recorded in this file \(field names\): associated,/);
    expect(noteItems(record([{ ssid: "a", associated: false }])).join(" ")).not.toContain("associated");
  });
});

describe("an incomplete element list (4.4, D64)", () => {
  const n = (() => {
    const scan = bundleFixture(R("android-delivery-snapshot.json")).scans[0]!;
    return scan.ok ? scan.record.networks[3]! : undefined;
  })()!;
  it("a partial security block reads key by key", () => {
    expect([n.mfp.kind, n.rmNeighborReport.kind]).toEqual(["value", "value"]);
    for (const f of [n.wps, n.bssTransition, n.ft, n.stationCount, n.channelUtilisation, n.mldAddress, n.mloLinkId]) expect(f).toEqual({ kind: "not_recorded" });
    expect([n.generation, n.generationIe, n.generationIgnored]).toEqual([{ kind: "unread" }, { kind: "unread" }, { kind: "unread" }]);
    expect(generationSegments([n])).toEqual([{ label: "unread", count: 1 }]);
  });
  it("encrypted and security both missing are not recorded, not Open", () => {
    expect(securitySegments([one({ ssid: "a" })])).toEqual([{ label: "not recorded", count: 1 }]);
  });
  it("contradictory values of an older Android file are kept as written", () => {
    const old = one({ encrypted: true, security: null, mfp: "no_rsn", group_cipher: "no_rsn", pairwise_ciphers: [], akm_suites: [] });
    expect(old.encrypted).toEqual({ kind: "value", value: true });
    expect(old.mfp).toEqual({ kind: "value", value: { code: "no_rsn", recognised: true } });
  });

  const own = (...labels: Array<string | null | undefined>) =>
    securityConsistency(record(labels.map((l, i) => ({ ssid: "own", hidden: false, band: i === 2 ? "6" : "5", associated: i === 0, ...(l === undefined ? {} : { security: l }) }))));
  it("5.3c: a missing label is left out, a null label stays one", () => {
    const partial = own("WPA2", "WPA2", undefined);
    expect(partial.result === "consistent" && [partial.compared.length, partial.group.length]).toEqual([2, 3]);
    expect(own("WPA2", null).result).toBe("inconsistent");
    expect(own(undefined, "WPA2", "WPA3").result).toBe("expected_6ghz");
    expect(own(undefined, undefined)).toMatchObject({ result: "unknown", reason: "no_label" });
    expect(own(null, null).result).toBe("consistent");
  });
});

describe("numeric ranges (3.6, D65)", () => {
  const GET: Record<string, (n: NetworkRecord) => { kind: string }> = {
    signal_dbm: (n) => n.signalDbm, freq_mhz: (n) => n.freqMhz, center_freq_mhz: (n) => n.centerFreqMhz, center_freq2_mhz: (n) => n.centerFreq2Mhz, channel: (n) => n.channel,
    channel_utilisation: (n) => n.channelUtilisation, station_count: (n) => n.stationCount, width_mhz: (n) => n.widthMhz, last_seen_boottime_s: (n) => n.lastSeenBoottimeS, mlo_link_id: (n) => n.mloLinkId,
  };
  const RANGES: Array<[string, number[], number[]]> = [
    ["signal_dbm", [-130, 30, -55.5], [-130.1, 30.1]],
    ["freq_mhz", [100, 100000], [99, 100001]],
    ["center_freq_mhz", [100, 100000], [99, 100001]],
    ["center_freq2_mhz", [100, 100000], [99, 100001]],
    ["channel", [0, 255], [-1, 256, 6.5]],
    ["channel_utilisation", [0, 255], [-1, 256]],
    ["station_count", [0, 65535], [-1, 65536]],
    ["width_mhz", [20, 40, 80, 160, 320], [0, 10, 21, 640]],
    ["last_seen_boottime_s", [0, 9999999999], [-0.001, 10000000000]],
    ["mlo_link_id", [0, 14], [-1, 15]],
  ];
  for (const [key, good, bad] of RANGES)
    it(`${key}: the limits are in, the rest is unknown and never clamped`, () => {
      for (const v of good) expect(GET[key]!(one({ [key]: v })), String(v)).toEqual({ kind: "value", value: v });
      for (const v of [...bad, true, false, "5", [5], { v: 5 }]) expect(GET[key]!(one({ [key]: v })), JSON.stringify(v)).toEqual({ kind: "unusable" });
      expect(GET[key]!(one({ [key]: null }))).toEqual({ kind: "unread" });
    });

  it("an infinity is unknown (JSON writes one as 1e999)", () => {
    const n = readScan('{"schema_version":3,"scanned_at":"x","source_platform":"linux","networks":[{"bssid":"02:00:00:16:00:00","signal_dbm":1e999,"last_seen_boottime_s":1e999}]}').networks[0]!;
    expect([n.signalDbm.kind, n.lastSeenBoottimeS.kind]).toEqual(["unusable", "unusable"]);
  });

  it("an unusable number beside a listing carries no value: no contradiction", () => {
    expect(one({ not_applicable_fields: ["center_freq2_mhz"], center_freq2_mhz: 1 }).centerFreq2Mhz).toEqual({ kind: "not_applicable" });
  });

  it("the file opens, names the fields, sorts them last and keeps them out of the statistics", () => {
    const r = scanFixture(R("numbers-out-of-range.json"));
    expect(noteItems(r).join(" ")).toContain('shown as "unknown" (field names): signal_dbm, last_seen_boottime_s, channel, width_mhz');
    expect(sortNetworks(r.networks, "signal")[0]!.ssid).toEqual({ kind: "value", value: "Orchard" });
    const b = timed([[1, 5], [2, 6]]);
    for (const s of b.scans) if (s.ok) s.record.networks[0]!.signalDbm = { kind: "unusable" };
    expect(summarise(b).stats[0]).toMatchObject({ values: [], min: undefined, mean: undefined });
  });
});

describe("source and interface (3.1, D62)", () => {
  it("the five origins are known; the detail is the text after the first colon", () => {
    for (const o of ["iw", "nl80211", "wifimanager", "wlanapi", "mock"]) expect(sourceOf(`${o}:a:b`)).toEqual({ origin: { code: o, recognised: true }, detail: "a:b" });
    expect(sourceOf("wlanapi")).toEqual({ origin: { code: "wlanapi", recognised: true }, detail: undefined });
  });
  it("an unknown origin keeps the file; a masked report does not repeat it", () => {
    const r = scanFixture(R("unknown-origin.json"));
    expect(unknownCodes(r)).toEqual(["source=carrier-pigeon"]);
    const masked = noteItems(r, { masked: true }).join(" ");
    expect(masked).toContain('1 value(s) this viewer does not recognise are shown as "unknown".');
    expect(masked).not.toContain("carrier-pigeon");
  });
  it("nl80211 is no Linux 0.1.x writer (L9-25, D68)", () => {
    expect(scanFixture(R("unknown-origin.json")).linux010).toBe(false);
    expect(record([{ ssid: "a" }], { source_platform: "linux", source: "nl80211:card 1" }).linux010).toBe(false);
    expect(record([{ ssid: "a" }], { source_platform: "linux", source: "iw:wlan0" }).linux010).toBe(true);
  });
});

describe("observation fields (3.7, D67)", () => {
  it("are accepted, ignored and not named, whatever they hold", () => {
    const r = scanFixture(R("observation-fields.json"));
    expect(r.networks.flatMap((n) => n.unknownKeys)).toEqual([]);
    expect(noteItems(r).join(" ")).not.toMatch(/element_ids|elements_source|beacon_interval|capability|country/);
  });
});

describe("characters never printed raw (3.3, D66)", () => {
  it("each is written as its code", () => {
    for (const [ch, code] of [["\u061c", "U+061C"], ["\u200e", "U+200E"], ["\u200f", "U+200F"], ["\u2028", "U+2028"], ["\u2029", "U+2029"]] as const) {
      expect(hasControl(ch)).toBe(true);
      expect(neutral(`a${ch}b${ch}`)).toBe(`a<${code}>b<${code}>`);
    }
    expect(neutral("Kafé \u200d ok")).toBe("Kafé \u200d ok");
  });
});
