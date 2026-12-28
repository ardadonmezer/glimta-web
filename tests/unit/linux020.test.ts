/** Linux 0.2.0 files: edge cases built here from the contract (docs/DECISIONS.md, D74), and the samples its own export wrote (D75). */
import { describe, expect, it } from "vitest";
import { unmasked } from "../../src/mask";
import { nameText } from "../../src/ui/names";
import { noteItems } from "../../src/ui/notes";
import { scanFixture } from "./helpers";

const NONE = { kind: "not_recorded" };
const NA = { kind: "not_applicable" };

describe("linux-020-scan.json", () => {
  const r = scanFixture("rev16/linux-020-scan.json");
  const net = (last: string) => r.networks.find((n) => n.bssid === `02:00:00:16:00:${last}`)!;

  it("card 1 in interface and source; not a Linux 0.1.x file, and no note says so", () => {
    expect([r.interface, r.source, r.linux010]).toEqual([{ kind: "value", value: "card 1" }, { kind: "value", value: "nl80211:card 1" }, false]);
    expect(noteItems(r).join(" ")).not.toMatch(/0\.1|escape/);
    expect(r.networks.flatMap((n) => [...n.unusable, ...n.unknownKeys])).toEqual([]);
  });
  it("the names: bytes, hidden, two not received, and a backslash of the name itself", () => {
    expect(r.networks.map((n) => nameText(n, unmasked))).toEqual(["Orchard", "name bytes 48e46d (not UTF-8)", "hidden", "Quarry", "name not received", "Meadow", "Kiosk\\x41"]);
  });
  it("an MLD address without a link id is evidence: the claims beside it hold", () => {
    expect([net("21").mldAddress, net("21").mloLinkId]).toEqual([{ kind: "value", value: "02:00:00:16:01:00" }, { kind: "unread" }]);
    expect([net("22").mldAddress, net("22").mloLinkId]).toEqual([NA, NA]);
  });
  it("center_freq2_mhz: a value on 80+80, else not applicable, and unread where the width is", () => {
    expect(r.networks.map((n) => (n.centerFreq2Mhz.kind === "value" ? n.centerFreq2Mhz.value : n.centerFreq2Mhz.kind))).toEqual(["not_applicable", "not_applicable", "not_applicable", "unread", "not_applicable", 5775, "not_applicable"]);
  });
  it("the incomplete element list makes no claim (4.4)", () => {
    const n = net("24");
    for (const f of [n.wps, n.bssTransition, n.ft, n.stationCount, n.channelUtilisation, n.mldAddress, n.mloLinkId]) expect(f).toEqual(NONE);
  });
});

describe("linux-020-not-available.json", () => {
  const r = scanFixture("rev16/linux-020-not-available.json");
  it("the 12 element-only fields are not collected; no name was received; not 0.1.x, although the origin is iw", () => {
    expect([r.notAvailable.length, r.linux010]).toEqual([12, false]);
    for (const n of r.networks) {
      for (const f of [n.mldAddress, n.mloLinkId, n.mfp, n.groupCipher, n.pairwiseCiphers, n.akmSuites, n.wps, n.rmNeighborReport, n.bssTransition, n.ft, n.stationCount, n.channelUtilisation]) expect(f).toEqual({ kind: "not_available" });
      expect(nameText(n, unmasked)).toBe("name not received");
    }
    expect(noteItems(r).join(" ")).not.toMatch(/0\.1|escape/);
  });
});

describe("the sample linux-0.2.0-scan.json", () => {
  const r = scanFixture("handoff/linux/linux-0.2.0-scan.json");
  const net = (last: string) => r.networks.find((n) => n.bssid === `02:00:00:00:00:${last}`)!;

  it("card 1, seven networks, nothing unknown or unusable, not a 0.1.x file", () => {
    expect([r.interface, r.source, r.linux010]).toEqual([{ kind: "value", value: "card 1" }, { kind: "value", value: "iw:card 1" }, false]);
    expect([r.networks.length, r.unusable, r.unknownKeys, r.notAvailable, r.notApplicable]).toEqual([7, [], [], [], []]);
    for (const n of r.networks) expect([n.unusable, n.unknownKeys, n.nameConflict], n.bssid).toEqual([[], [], false]);
  });
  it("the names: text, bytes, no SSID element, hidden", () => {
    expect(r.networks.map((n) => nameText(n, unmasked))).toEqual(["example-home", "example-mlo", "name bytes 636166e9 (not UTF-8)", "example-mlo", "name not received", "example-cut", "hidden"]);
  });
  it("the MLD fields: a link id, a null one, and not applicable on the BSS (4.3)", () => {
    const mld = { kind: "value", value: "02:00:00:00:00:07" };
    expect([net("03").mldAddress, net("03").mloLinkId]).toEqual([mld, { kind: "value", value: 3 }]);
    expect([net("04").mldAddress, net("04").mloLinkId]).toEqual([mld, { kind: "unread" }]);
    for (const last of ["01", "02", "07"]) expect([net(last).mldAddress, net(last).mloLinkId], last).toEqual([NA, NA]);
  });
  it("an incomplete element list makes no claim (4.4)", () => {
    for (const last of ["05", "06"]) {
      const n = net(last);
      for (const f of [n.mfp, n.groupCipher, n.pairwiseCiphers, n.akmSuites, n.wps, n.rmNeighborReport, n.bssTransition, n.ft, n.stationCount, n.channelUtilisation, n.mldAddress, n.mloLinkId]) expect(f, last).toEqual(NONE);
    }
  });
  it("age_s is read", () => {
    expect(r.networks.map((n) => n.ageS)).toEqual([0.4, 2.5, 1.2, 0.9, 21.7, 3.1, 4].map((value) => ({ kind: "value", value })));
  });
  it("the full notes", () => {
    expect(noteItems(r)).toEqual(["Not applicable here (field names): center_freq2_mhz, mld_address, mlo_link_id."]);
  });
});

describe("the sample linux-0.2.0-scan-no-elements.json", () => {
  const r = scanFixture("handoff/linux/linux-0.2.0-scan-no-elements.json");
  it("card 1, two networks without a name, not a 0.1.x file; age_s is read", () => {
    expect([r.interface, r.source, r.linux010]).toEqual([{ kind: "value", value: "card 1" }, { kind: "value", value: "iw:card 1" }, false]);
    expect(r.networks.map((n) => [nameText(n, unmasked), n.ageS, n.unusable, n.unknownKeys])).toEqual([0.5, 1.5].map((value) => ["name not received", { kind: "value", value }, [], []]));
  });
  it("the 12 element-only fields are not collected (4.1); the full notes", () => {
    expect(r.notAvailable).toHaveLength(12);
    for (const n of r.networks) for (const f of [n.mldAddress, n.mloLinkId, n.mfp, n.groupCipher, n.pairwiseCiphers, n.akmSuites, n.wps, n.rmNeighborReport, n.bssTransition, n.ft, n.stationCount, n.channelUtilisation]) expect(f).toEqual({ kind: "not_available" });
    expect(noteItems(r)).toEqual(["Not collected on this platform for this scan (field names): mld_address, mlo_link_id, mfp, group_cipher, pairwise_ciphers, akm_suites, wps, rm_neighbor_report, bss_transition, ft, station_count, channel_utilisation."]);
  });
});

describe("Linux 0.1.x files keep their wording", () => {
  it("the 0.1.0 sample", () => {
    const r = scanFixture("handoff/linux/linux-scan.json");
    expect(r.linux010).toBe(true);
    expect(noteItems(r).join(" ")).toContain('Written by Linux 0.1.x: "hidden" also covers');
  });
});
