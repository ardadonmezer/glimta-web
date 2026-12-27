/** Linux 0.2.0 files, built here from the contract before its release (docs/DECISIONS.md, D74). */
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

describe("Linux 0.1.x files keep their wording", () => {
  it("the 0.1.0 sample", () => {
    const r = scanFixture("handoff/linux/linux-scan.json");
    expect(r.linux010).toBe(true);
    expect(noteItems(r).join(" ")).toContain('Written by Linux 0.1.x: "hidden" also covers');
  });
});
