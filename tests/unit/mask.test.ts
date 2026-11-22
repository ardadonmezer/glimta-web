import { describe, expect, it } from "vitest";
import { createMasker, unmasked } from "../../src/mask";
import { readScan } from "../../src/reader/read";
import { bundleFixture } from "./helpers";

const record = (networks: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) =>
  readScan(JSON.stringify({ schema_version: 3, scanned_at: "2026-10-06T00:00:00+00:00", source_platform: "linux", ...extra, networks }));

describe("masking mirrors glimta/core/anonymise.py (D30)", () => {
  it("SSIDs and hidden BSSes share one counter; hidden ones are per BSSID; BSSIDs are ap_<n>", () => {
    const r = record([
      { bssid: "aa:00:00:00:00:01", ssid: "zpd" },
      { bssid: "aa:00:00:00:00:02", ssid: null, hidden: true },
      { bssid: "aa:00:00:00:00:03", ssid: "zpd" },
      { bssid: "aa:00:00:00:00:04", ssid: null, hidden: true },
      { bssid: "aa:00:00:00:00:05", ssid: "bvj" },
      { bssid: "aa:00:00:00:00:06", ssid: null, hidden: false },
    ]);
    const m = createMasker();
    m.seedRecord(r);
    expect(r.networks.map((n) => m.network(n))).toEqual(["network_1", "network_2", "network_1", "network_3", "network_4", "network_5"]);
    expect(r.networks.map((n) => m.ap(n.bssid))).toEqual(["ap_1", "ap_2", "ap_3", "ap_4", "ap_5", "ap_6"]);
    // Asked again in another order (a table sorted by signal): the same tokens.
    expect(m.network(r.networks[3]!)).toBe("network_3");
  });

  it("ssid_hex is a name like ssid (3.3); MLD addresses are mld_<n> (4.3)", () => {
    const r = record([
      { bssid: "02:00:00:00:00:01", ssid: null, ssid_hex: "48e46d", mld_address: "02:00:00:00:02:01" },
      { bssid: "02:00:00:00:00:02", ssid: null, ssid_hex: "48e46d", mld_address: "02:00:00:00:02:01" },
      { bssid: "02:00:00:00:00:03", ssid: "lab", mld_address: "06:00:00:00:02:01" },
    ]);
    const m = createMasker();
    m.seedRecord(r);
    expect(r.networks.map((n) => m.network(n))).toEqual(["network_1", "network_1", "network_2"]);
    expect(m.mld("02:00:00:00:02:01")).toBe("mld_1");
    expect(m.mld("06:00:00:00:02:01")).toBe("mld_2");
  });

  it("interface names are card_<n>; source is its kind; site and area names are area_<n>", () => {
    const m = createMasker();
    m.seedRecord(record([], { interface: "wlx04421a68474f" }));
    expect(m.card("wlx04421a68474f")).toBe("card_1");
    expect(m.card("wlp2s0")).toBe("card_2");
    expect(m.source("mock:fixtures/ax210-scan-paired.txt")).toBe("mock");
    expect(m.source("iw:wlx04421a68474f")).toBe("iw");
    expect(m.source("wifimanager:api37")).toBe("wifimanager");
    expect(m.text("bssid 00:1b:c5:00:0a:09 seen")).toBe("bssid  seen");
  });

  it("one masker per bundle: site and area first, then every scan in file order, warm-up included", () => {
    const bundle = bundleFixture("handoff/linux/contract-snapshot.json");
    const m = createMasker();
    m.seedBundle(bundle);
    expect(m.area("Default")).toBe("area_1");
    expect(m.area("Area 1")).toBe("area_2");
    const first = bundle.scans[0]!.ok ? bundle.scans[0]!.record.networks : [];
    expect(m.network(first[0]!)).toBe("network_1"); // zpd
    expect(m.ap(first[0]!.bssid)).toBe("ap_1");
    expect(m.card("wlp2s0")).toBe("card_1");
  });

  it("the identity masker changes nothing", () => {
    expect(unmasked.masked).toBe(false);
    expect(unmasked.ap("00:00:00:00:00:00")).toBe("00:00:00:00:00:00");
    expect(unmasked.source("iw:wlan0")).toBe("iw:wlan0");
  });
});
