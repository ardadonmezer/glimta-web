/**
 * Golden tests: every handoff sample (fixtures/handoff/, sha256 checked by
 * provenance.test.ts) and the reading contract rev 16 gives it (D35).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { readDocument, readDocumentBytes } from "../../src/reader/read";
import { nullLabelReason, securityConsistency } from "../../src/reader/security";
import { summarise } from "../../src/reader/snapshot";
import { ScanReadError, type ReadError, type SnapshotBundle } from "../../src/reader/types";
import { deriveVendors, resolveVendors } from "../../src/vendor/resolve";
import { bundleFixture, fixture, ROOT, scanFixture } from "./helpers";

const L = (name: string) => `handoff/linux/${name}`;
const A = (name: string) => `handoff/android/${name}`;
const IE_ONLY = ["mld_address", "mlo_link_id", "mfp", "group_cipher", "pairwise_ciphers", "akm_suites", "wps", "rm_neighbor_report", "bss_transition", "ft", "station_count", "channel_utilisation"];

const zipBytes = (name: string) => new Uint8Array(readFileSync(resolve(ROOT, "fixtures", name)));

async function openZip(name: string): Promise<SnapshotBundle> {
  const doc = await readDocumentBytes(zipBytes(name));
  if (doc.kind !== "snapshot") throw new Error(`${name} is not a snapshot`);
  return doc.bundle;
}

async function zipRefusal(name: string): Promise<ReadError> {
  try {
    await readDocumentBytes(zipBytes(name));
  } catch (err) {
    if (err instanceof ScanReadError) return err.error;
    throw err;
  }
  throw new Error(`${name} was not refused`);
}

function refusal(name: string): ReadError {
  try {
    readDocument(fixture(name));
  } catch (err) {
    if (err instanceof ScanReadError) return err.error;
    throw err;
  }
  throw new Error(`${name} was not refused`);
}

describe("linux/linux-scan.json", () => {
  const record = scanFixture(L("linux-scan.json"));

  it("is a Linux 0.1.0 single scan: 8 BSS, 3 hidden, one associated on 6 GHz", () => {
    expect(record.linux010).toBe(true);
    expect(record.networks).toHaveLength(8);
    expect(record.networks.filter((n) => n.hidden)).toHaveLength(3);
    const connected = record.networks.filter((n) => n.associated.kind === "value" && n.associated.value);
    expect(connected.map((n) => n.bssid)).toEqual(["36:c5:99:e1:4a:a6"]);
    expect(connected[0]!.band).toEqual({ kind: "value", value: { code: "6", recognised: true } });
  });

  it("carries group S and last_seen_boottime_s on every BSS; no not_* claims", () => {
    for (const n of record.networks) {
      expect(n.mfp.kind).toBe("value");
      expect(n.lastSeenBoottimeS.kind).toBe("value");
      expect(n.mldAddress.kind).toBe("not_recorded");
      expect(n.centerFreq2Mhz.kind).toBe("not_recorded"); // L9-4
    }
    expect(record.notAvailable).toEqual([]);
  });

  it("5.5: the viewer's own lookup gives exactly the vendor and basis Linux wrote", () => {
    const derived = deriveVendors(record.networks);
    for (const n of record.networks) {
      const view = derived.get(n)!;
      const file = n.vendor.kind === "value" ? n.vendor.value : null;
      const basis = n.vendorBasis.kind === "value" ? n.vendorBasis.value.code : undefined;
      if (basis === "oui") expect(view, n.bssid).toEqual({ kind: "derived", name: file, inferred: false });
      else if (basis === "inferred-from-bssid") expect(view, n.bssid).toEqual({ kind: "derived", name: file, inferred: true });
      else {
        expect(file, n.bssid).toBeNull();
        expect(view.kind, n.bssid).toBe("derived_none");
      }
    }
    expect(new Set(record.networks.map((n) => (n.vendorBasis.kind === "value" ? n.vendorBasis.value.code : "")))).toEqual(new Set(["oui", "inferred-from-bssid", "unknown"]));
  });

  it("5.3c: the own network (zpd) holds WPA2/WPA3 on 2.4 and 5 and WPA3 on 6 GHz: expected for 6 GHz", () => {
    expect(securityConsistency(record).result).toBe("expected_6ghz");
  });
});

describe("linux/contract-scan-not-available.json (4.1)", () => {
  const record = scanFixture(L("contract-scan-not-available.json"));
  it("lists the 12 IE-only fields and every BSS reads them as not collected", () => {
    expect([...record.notAvailable].sort()).toEqual([...IE_ONLY].sort());
    for (const n of record.networks) {
      for (const f of [n.mldAddress, n.mloLinkId, n.mfp, n.groupCipher, n.pairwiseCiphers, n.akmSuites, n.wps, n.rmNeighborReport, n.bssTransition, n.ft, n.stationCount, n.channelUtilisation]) expect(f.kind).toBe("not_available");
    }
    expect(record.linux010).toBe(false);
  });
});

describe("linux snapshot bundles (section 7, 6)", () => {
  it("contract-snapshot.json: site and area, 5 scans, one warm-up, one BSS missing from scan 4", () => {
    const bundle = bundleFixture(L("contract-snapshot.json"));
    expect(bundle.site).toEqual({ id: "default", name: "Default" });
    expect(bundle.area).toEqual({ id: "area-1", name: "Area 1" });
    expect(bundle.warmupScans).toBe(1);
    expect(bundle.scans.map((s) => [s.ok, s.warmup])).toEqual([[true, true], [true, false], [true, false], [true, false], [true, false]]);
    const summary = summarise(bundle);
    expect(summary.counted).toBe(4);
    expect(summary.outOfOrder).toEqual([]);
    const stats = new Map(summary.stats.map((s) => [s.bssid, s]));
    // Signals as written: -74 (warm-up), -75, -73, -76, -74; every sample fresh (last_seen grows 5 s).
    expect(stats.get("04:d9:f5:a5:cb:81")).toMatchObject({ returned: 4, freshScans: 4, fresh: [-75, -73, -76, -74], min: -76, mean: -74.5, max: -73, undecided: 0 });
    // Absent from scan 4 (index 3): seen in 3 of 4; back in scan 5, fresh again.
    expect(stats.get("62:45:b7:81:f6:60")).toMatchObject({ returned: 3, freshScans: 3 });
    expect(stats.get("62:45:b7:81:f6:60")!.fresh).toHaveLength(3);
  });

  it("contract-snapshot-one-scan.json: one scan, no warm-up, started == ended", () => {
    const bundle = bundleFixture(L("contract-snapshot-one-scan.json"));
    expect(bundle.scans).toHaveLength(1);
    expect(bundle.warmupScans).toBe(0);
    expect(bundle.startedAt).toBe(bundle.endedAt);
    const summary = summarise(bundle);
    expect(summary.counted).toBe(1);
    // One fresh sample is one value, never a range.
    for (const s of summary.stats) expect(s.fresh.length <= 1).toBe(true);
  });

  it("contract-snapshot-no-area.json: no area, 3 scans", () => {
    const bundle = bundleFixture(L("contract-snapshot-no-area.json"));
    expect(bundle.area).toBeUndefined();
    expect(bundle.scans).toHaveLength(3);
  });

  it("edge-snapshot-bad-scan.json: scans[1] is invalid with the reason; the others stay usable (D27)", () => {
    const bundle = bundleFixture(L("edge-snapshot-bad-scan.json"));
    expect(bundle.scans.map((s) => s.ok)).toEqual([true, false, true]);
    const bad = bundle.scans[1]!;
    expect(bad.ok === false && bad.error).toEqual({ code: "invalid", problems: ["networks[0] missing bssid"] });
    expect(bad.ok === false && bad.scannedAt).toBe("2026-11-20T10:00:05+00:00");
    expect(summarise(bundle).counted).toBe(2);
  });
});

describe("linux edge files", () => {
  it("edge-unsupported-version.json is refused as written by a newer Glimta", () => {
    expect(refusal(L("edge-unsupported-version.json"))).toEqual({ code: "schema_too_new", version: 4 });
  });

  it("edge-unknown-enum.json is kept, its unknown center_source flagged", () => {
    const record = scanFixture(L("edge-unknown-enum.json"));
    expect(record.networks[0]!.centerSource).toEqual({ kind: "value", value: { code: "future-value", recognised: false } });
  });
});

describe("linux/android-snapshot-synthetic-v1.json (5.5, 6, 7; D71)", () => {
  const bundle = bundleFixture(L("android-snapshot-synthetic-v1.json"));
  const records = bundle.scans.map((s) => {
    if (!s.ok) throw new Error(`scan ${s.index} was not read`);
    return s.record;
  });

  it("4 scans with 14, 11, 14 and 14 networks, two associated in each", () => {
    expect(records.map((r) => r.networks.length)).toEqual([14, 11, 14, 14]);
    for (const r of records) expect(r.networks.filter((n) => n.associated.kind === "value" && n.associated.value).map((n) => n.bssid)).toEqual(["3a:1a:11:56:78:b5", "3a:1a:11:56:78:b4"]);
    for (const r of records) for (const n of r.networks) expect([n.vendor.kind, n.vendorBasis.kind, n.unusable, n.unknownKeys]).toEqual(["not_recorded", "not_recorded", [], []]);
  });

  it("meets the delivery-time test: each scan's values lie within 0.13 ms", () => {
    const summary = summarise(bundle);
    expect(summary.deliveryTimes).toBe(true);
    const spread = (r: (typeof records)[number]) => {
      const times = r.networks.map((n) => (n.lastSeenBoottimeS.kind === "value" ? n.lastSeenBoottimeS.value : NaN));
      return Math.round((Math.max(...times) - Math.min(...times)) * 1e6);
    };
    expect(records.map(spread)).toEqual([117, 62, 125, 111]);
    // Listed in how many of the 4 scans, and min / mean / max over every one of them.
    expect(Object.fromEntries(summary.stats.map((s) => [s.bssid, [s.returned, s.min, s.mean, s.max]]))).toEqual({
      "00:03:7f:12:34:a1": [4, -66, -64.2, -61],
      "00:03:7f:12:34:a4": [4, -69, -68.2, -67],
      "00:03:7f:12:34:a8": [3, -66, -65, -63],
      "62:03:7f:12:34:a3": [4, -67, -64.7, -61],
      "00:1a:11:56:78:b4": [1, -77, -77, -77],
      "00:1a:11:56:78:b5": [2, -89, -88, -87],
      "36:1a:11:56:78:b4": [4, -78, -76, -74],
      "36:1a:11:56:78:b5": [4, -89, -86.7, -85],
      "3a:1a:11:56:78:b4": [4, -77, -76.5, -75],
      "3a:1a:11:56:78:b5": [4, -89, -86.7, -85],
      "3a:1a:11:56:78:b6": [2, -90, -89.5, -89],
      "3e:1a:11:56:78:b4": [4, -78, -76.7, -75],
      "3e:1a:11:56:78:b5": [4, -89, -86.7, -85],
      "42:1a:11:56:78:b4": [1, -77, -77, -77],
      "00:24:d7:9a:bc:3a": [2, -94, -92, -90],
      "be:00:5e:00:55:aa": [4, -71, -68.5, -63],
      "62:00:5e:00:53:63": [1, -83, -83, -83],
      "62:00:5e:00:54:20": [1, -83, -83, -83],
    });
  });

  // The Linux side's result per scan, as handed over: O = oui, B = inferred-from-bssid,
  // ? = unknown, - = not in that scan; A, G, I = the name. Never edited to fit the code.
  const LINUX: Record<string, string> = {
    "00:03:7f:12:34:a1": "OA OA OA OA",
    "00:03:7f:12:34:a4": "OA OA OA OA",
    "00:03:7f:12:34:a8": "OA - OA OA",
    "62:03:7f:12:34:a3": "BA BA BA BA",
    "00:1a:11:56:78:b4": "OG - - -",
    "00:1a:11:56:78:b5": "- - OG OG",
    "36:1a:11:56:78:b4": "BG ? BG BG",
    "36:1a:11:56:78:b5": "BG ? BG BG",
    "3a:1a:11:56:78:b4": "BG ? BG BG",
    "3a:1a:11:56:78:b5": "BG ? BG BG",
    "3e:1a:11:56:78:b4": "BG ? BG BG",
    "3e:1a:11:56:78:b5": "BG ? BG BG",
    "42:1a:11:56:78:b4": "BG - - -",
    "3a:1a:11:56:78:b6": "- - BG BG",
    "00:24:d7:9a:bc:3a": "- - OI OI",
    "be:00:5e:00:55:aa": "? ? ? ?",
    "62:00:5e:00:53:63": "? - - -",
    "62:00:5e:00:54:20": "- ? - -",
  };
  const NAMES: Record<string, string> = { "Atheros Communications, Inc.": "A", "Google, Inc.": "G", "Intel Corporate": "I" };

  it("5.5: the viewer's own lookup gives the Linux result in every cell, and no other address is in the file", () => {
    const cells = records.map((r) => new Map([...resolveVendors(r)].map(([n, v]) => [n.bssid, v.kind === "derived" ? `${v.inferred ? "B" : "O"}${NAMES[v.name] ?? v.name}` : v.kind === "derived_none" ? "?" : v.kind])));
    const seen = [...new Set(cells.flatMap((c) => [...c.keys()]))].sort();
    expect(Object.fromEntries(seen.map((b) => [b, cells.map((c) => c.get(b) ?? "-").join(" ")]))).toEqual(LINUX);
  });
});

describe("android/01-single-scan-no-ies.json (4.1, 8)", () => {
  const record = scanFixture(A("01-single-scan-no-ies.json"));
  it("reads the Android-only claims", () => {
    expect(record.interface).toEqual({ kind: "not_applicable" });
    expect(record.source).toEqual({ kind: "value", value: "wifimanager:api37" });
    expect([...record.notAvailable].sort()).toEqual([...IE_ONLY].sort());
    for (const n of record.networks) {
      expect(n.centerFreq2Mhz).toEqual({ kind: "not_applicable" });
      expect(n.stationCount).toEqual({ kind: "not_available" });
      expect(n.vendor).toEqual({ kind: "not_recorded" });
    }
    const framework = record.networks[0]!;
    expect(framework.centerSource).toEqual({ kind: "value", value: { code: "android-framework", recognised: true } });
    expect(framework.generationIe).toEqual({ kind: "value", value: { code: "android-framework", recognised: true } });
    const guest = record.networks.find((n) => n.bssid === "02:00:00:00:00:02")!;
    expect(guest.encrypted).toEqual({ kind: "value", value: true });
    expect(guest.security).toEqual({ kind: "unread" });
  });

  it("5.5: locally administered addresses with no global sibling give no vendor", () => {
    for (const view of resolveVendors(record).values()) expect(view).toEqual({ kind: "derived_none", reason: "local_no_sibling" });
  });
});

describe("android/02-single-scan-with-ies.json (3.2, 4.3)", () => {
  const record = scanFixture(A("02-single-scan-with-ies.json"));
  it("reads MLD fields, 320 MHz on 6 GHz, BSS Load, and not_applicable MLD claims backed by evidence", () => {
    expect(record.networks).toHaveLength(20);
    const mlds = new Set(record.networks.flatMap((n) => (n.mldAddress.kind === "value" ? [n.mldAddress.value] : [])));
    expect(mlds.size).toBe(2);
    expect(record.networks.some((n) => n.widthMhz.kind === "value" && n.widthMhz.value === 320 && n.centerSource.kind === "value" && n.centerSource.value.code === "eht-6ghz")).toBe(true);
    expect(record.networks.filter((n) => n.mldAddress.kind === "not_applicable").length).toBeGreaterThan(0);
    expect(record.networks.some((n) => n.stationCount.kind === "value" && n.stationCount.value === 0)).toBe(true);
    const bare = record.networks.find((n) => n.bssid === "02:00:00:00:01:0b")!;
    expect(bare.widthMhz).toEqual({ kind: "unread" });
    // IEs were read and carry no BSS Load element: null, not absent (4.1).
    expect(bare.stationCount).toEqual({ kind: "unread" });
    // Encrypted, no label, no RSN element: the Privacy bit alone (5.3a).
    expect(bare.security).toEqual({ kind: "unread" });
    expect(nullLabelReason(bare)).toBe("no_rsn");
    for (const n of record.networks) for (const f of [n.centerSource, n.band, n.channelSource, n.security, n.generationIe]) if (f.kind === "value") expect(f.value.recognised).toBe(true);
  });
});

describe("android/03-edge-single-scan.json (1.4, 3.3)", () => {
  const record = scanFixture(A("03-edge-single-scan.json"));
  const [lab, guest, hex] = record.networks;
  it("keeps unknown closed-list values as unrecognised", () => {
    expect(lab!.centerSource).toEqual({ kind: "value", value: { code: "eht-5ghz", recognised: false } });
    expect(lab!.security).toEqual({ kind: "value", value: { code: "WPA4", recognised: false } });
    expect(lab!.generationIe).toEqual({ kind: "value", value: { code: "uhr", recognised: false } });
  });
  it("reads the absent keys as not recorded", () => {
    for (const f of [guest!.channel, guest!.channelSource, guest!.widthMhz, guest!.centerFreqMhz, guest!.centerSource, guest!.lastSeenBoottimeS, guest!.encrypted, guest!.security]) expect(f).toEqual({ kind: "not_recorded" });
    expect(guest!.associated).toEqual({ kind: "value", value: true });
  });
  it("keeps ssid_hex and the unknown keys", () => {
    expect(hex!.ssid).toEqual({ kind: "unread" });
    expect(hex!.ssidHex).toBe("48e46d");
    expect(hex!.hidden).toBe(false);
    expect(record.unknownKeys).toEqual(["future_record_key"]);
    expect(hex!.unknownKeys).toEqual(["future_key"]);
  });
});

describe("android snapshot bundles", () => {
  it("glimta-snapshot-*.json: site and area, 3 scans, no warm-up", () => {
    const bundle = bundleFixture(A("glimta-snapshot-20261114T210005Z.json"));
    expect(bundle.site).toEqual({ id: "default", name: "Home" });
    expect(bundle.area?.name).toBe("Area 1");
    expect(bundle.warmupScans).toBe(0);
    expect(bundle.scans.every((s) => s.ok)).toBe(true);
    expect(summarise(bundle).counted).toBe(3);
  });

  it("04-edge-snapshot-no-area.json: no area, a UUID site id and a non-ASCII name", () => {
    const bundle = bundleFixture(A("04-edge-snapshot-no-area.json"));
    expect(bundle.area).toBeUndefined();
    expect(bundle.site).toEqual({ id: "0f3c2a10-0000-4000-8000-00000000abcd", name: "Kafé · 2:a våningen" });
  });

  it("the pre-7a zip of single scans (no manifest) is rejected", async () => {
    expect(await zipRefusal(A("glimta-scans-20261114T210005Z.zip"))).toMatchObject({ code: "zip", reason: "manifest_missing" });
    // Read as text it is not JSON.
    expect(refusal(A("glimta-scans-20261114T210005Z.zip"))).toEqual({ code: "not_json" });
  });
});

describe("android phone zips, Glimta for Android 0.1.10 (7a, D46)", () => {
  // The times in the scan_files names: scan-NN-<scanned_at>.json.
  const TIMES = ["2026-11-14T21:00:09+00:00", "2026-11-14T21:00:20+00:00", "2026-11-14T21:00:40+00:00"];
  const phones: Array<[string, number]> = [
    ["glimta-scans-20261114T210005Z-pixel.zip", 3], // Pixel 8 Pro: flags 0x0808, no extra field
    ["glimta-scans-20261114T210005Z-xperia.zip", 1], // Xperia 1 IV: flags 0x0808, 9-byte UT extra field
  ];
  for (const [name, count] of phones) {
    describe(name, () => {
      it("opens; the scans come in scan_files order, none skipped, no warm-up", async () => {
        const bundle = await openZip(A(name));
        expect(bundle.bundleVersion).toBe(1);
        expect(bundle.sourcePlatform).toEqual({ code: "android", recognised: true });
        expect(bundle.site).toEqual({ id: "default", name: "Home" });
        expect(bundle.area).toEqual({ id: "a1b2c3d4-0000-4000-8000-000000000001", name: "Area 1" });
        expect(bundle.warmupScans).toBe(0);
        expect(bundle.scans.map((s) => [s.ok, s.warmup])).toEqual(Array.from({ length: count }, () => [true, false]));
        expect(bundle.scans.map((s) => (s.ok ? s.record.scannedAt : null))).toEqual(TIMES.slice(0, count));
        const summary = summarise(bundle);
        expect(summary.counted).toBe(count);
        expect(summary.invalid).toBe(0);
        expect(summary.outOfOrder).toEqual([]);
      });

      it("carries the same scans as the snapshot bundle of the same measurement", async () => {
        const zip = await openZip(A(name));
        const json = bundleFixture(A("glimta-snapshot-20261114T210005Z.json"));
        const view = (b: SnapshotBundle) => b.scans.map((s) => (s.ok ? [s.record.scannedAt, s.record.networks.map((n) => n.bssid)] : null));
        expect(view(zip)).toEqual(view(json).slice(0, count));
        expect([zip.startedAt, zip.endedAt]).toEqual([json.startedAt, json.endedAt]);
      });

      it("5.5: locally administered addresses with no global sibling give no vendor", async () => {
        const bundle = await openZip(A(name));
        let seen = 0;
        for (const s of bundle.scans) {
          if (!s.ok) continue;
          for (const n of s.record.networks) expect(n.vendor).toEqual({ kind: "not_recorded" });
          for (const view of resolveVendors(s.record).values()) {
            expect(view).toEqual({ kind: "derived_none", reason: "local_no_sibling" });
            seen += 1;
          }
        }
        expect(seen).toBe([2, 1, 3].slice(0, count).reduce((a, b) => a + b, 0));
      });
    });
  }
});
