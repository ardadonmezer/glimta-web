/** The Windows app's own samples, read by contract rev 16 (docs/DECISIONS.md, D73). */
import { describe, expect, it } from "vitest";
import { unmasked } from "../../src/mask";
import { readDocument } from "../../src/reader/read";
import { securityConsistency } from "../../src/reader/security";
import { summarise } from "../../src/reader/snapshot";
import { ScanReadError } from "../../src/reader/types";
import { nameText } from "../../src/ui/names";
import { noteItems } from "../../src/ui/notes";
import { presenceText, rangeText } from "../../src/ui/snapshot";
import { assembledWindowsBundle, WINDOWS_MULTI_LINK, WINDOWS_SINGLE_LINK, WINDOWS_SNAPSHOT_META } from "../windows-samples";
import { fixture, scanFixture } from "./helpers";

const at = (last: string): string => `d6:e7:a1:${last}`;

for (const [file, card, links, group] of [
  [WINDOWS_MULTI_LINK, "WLAN 7", ["10:00:01", "10:00:02"], ["10:00:00", "10:00:01", "10:00:02"]],
  [WINDOWS_SINGLE_LINK, "WLAN 3", ["20:00:01"], ["20:00:00", "20:00:01"]],
] as const)
  describe(file, () => {
    const r = scanFixture(file);
    const net = (last: string) => r.networks.find((n) => n.bssid === at(last))!;

    it("platform, interface and source; 14 networks, nothing unusable", () => {
      expect(r.sourcePlatform).toEqual({ code: "windows", recognised: true });
      expect([r.interface, r.source]).toEqual([{ kind: "value", value: card }, { kind: "value", value: `wlanapi:${card}` }]);
      expect([r.networks.length, r.linux010, r.notAvailable, r.unusable]).toEqual([14, false, [], []]);
      for (const n of r.networks) expect([n.unusable, n.nameConflict], n.bssid).toEqual([[], false]);
    });
    it("the links of the connection, and the own network by 5.3c", () => {
      expect(r.networks.filter((n) => n.associated.kind === "value" && n.associated.value).map((n) => n.bssid)).toEqual(links.map(at));
      const c = securityConsistency(r);
      expect(c.result === "consistent" && c.group.map((n) => n.bssid)).toEqual(group.map(at));
    });
    it("one hidden network, one whose name was not received", () => {
      expect(r.networks.filter((n) => n.hidden).map((n) => n.bssid)).toEqual([at("50:00:00")]);
      expect([nameText(net("50:00:00"), unmasked), nameText(net("60:00:00"), unmasked)]).toEqual(["hidden", "name not received"]);
    });
    it("fields that do not apply, and the incomplete element list makes no claim (4.2, 4.3, 4.4)", () => {
      for (const n of r.networks) expect(n.centerFreq2Mhz, n.bssid).toEqual({ kind: "not_applicable" });
      expect([net("20:00:00").mldAddress, net("20:00:00").mloLinkId]).toEqual([{ kind: "not_applicable" }, { kind: "not_applicable" }]);
      expect([net("10:00:00").mldAddress, net("10:00:00").mloLinkId]).toEqual([{ kind: "value", value: at("10:00:0f") }, { kind: "value", value: 0 }]);
      const bare = net("60:00:00");
      for (const f of [bare.mldAddress, bare.mloLinkId, bare.wps, bare.rmNeighborReport, bare.bssTransition, bare.stationCount, bare.channelUtilisation]) expect(f).toEqual({ kind: "not_recorded" });
      expect([bare.generation, bare.generationIe]).toEqual([{ kind: "unread" }, { kind: "unread" }]);
    });
    it("the notes; age_s is read (D76)", () => {
      expect(noteItems(r)).toEqual(["Not applicable here (field names): center_freq2_mhz, mld_address, mlo_link_id."]);
      for (const n of r.networks) expect([n.ageS.kind, n.unknownKeys], n.bssid).toEqual(["value", []]);
    });
  });

describe("the scans of the Windows snapshot folder, in a bundle assembled by this test", () => {
  const doc = readDocument(JSON.stringify(assembledWindowsBundle()));
  if (doc.kind !== "snapshot") throw new Error("not a snapshot");
  const s = summarise(doc.bundle);
  const stat = (last: string) => s.stats.find((x) => x.bssid === at(last))!;

  it("11 scans, one of them warm-up, all read; hearing times, not delivery times", () => {
    expect([doc.bundle.scans.length, s.counted, s.warmup, s.invalid, s.deliveryTimes, s.outOfOrder, s.stats.length]).toEqual([11, 10, 1, 0, false, [], 14]);
  });
  it("a value that did not advance is a repeat (counted from the raw files apart from the viewer)", () => {
    const HELD = [at("60:00:00"), at("90:00:00")];
    for (const st of s.stats) {
      const held = HELD.includes(st.bssid);
      expect([st.returned, st.freshScans, st.undecided], st.bssid).toEqual([10, held ? 6 : 10, 0]);
      expect(presenceText(st, s)).toBe(`reported as fresh in ${held ? 6 : 10} of 10 scans`);
    }
    const marks = s.series.find((x) => x.bssid === at("90:00:00"))!.samples.filter((x) => !x.warmup).map((x) => x.freshness[0]);
    expect(marks.join("")).toBe("rffrffrffr");
  });
  it("min / mean / max over the fresh samples only", () => {
    expect(["10:00:01", "60:00:00", "90:00:00"].map((b) => rangeText(stat(b), s))).toEqual(["-55 dBm / -51.7 dBm / -49 dBm", "-83 dBm / -80.7 dBm / -79 dBm", "-85 dBm / -83.3 dBm / -82 dBm"]);
  });
});

describe("snapshot-meta.json on its own", () => {
  it("is refused as the record of a snapshot folder, not as an old schema version", () => {
    try {
      readDocument(fixture(WINDOWS_SNAPSHOT_META));
    } catch (err) {
      expect(err instanceof ScanReadError && err.error).toEqual({ code: "snapshot_meta" });
      return;
    }
    throw new Error("was not refused");
  });
});
