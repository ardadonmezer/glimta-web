/** age_s, agreed with the Linux side for contract rev 17 (docs/DECISIONS.md, D76). Every case is read as a scan and inside a bundle. */
import { describe, expect, it } from "vitest";
import { readDocument } from "../../src/reader/read";
import type { ScanRecord } from "../../src/reader/types";
import { noteItems } from "../../src/ui/notes";
import { scanFixture } from "./helpers";

type Raw = Record<string, unknown>;
const net = (last: string, extra: Raw = {}): Raw => ({ bssid: `02:00:00:76:00:${last}`, ssid: "Orchard", hidden: false, ...extra });
const scan = (networks: Raw[], platform = "linux"): Raw => ({ schema_version: 3, scanned_at: "2026-12-28T10:00:00+00:00", interface: "card 1", source: "iw:card 1", source_platform: platform, networks });

function both(raw: Raw): [string, ScanRecord][] {
  const single = readDocument(JSON.stringify(raw));
  const bundle = readDocument(JSON.stringify({ kind: "snapshot", bundle_version: 1, meta: { site: { id: "s", name: "S" }, started_at: "a", ended_at: "b", warmup_scans: 0 }, scans: [raw, raw] }));
  if (single.kind !== "scan" || bundle.kind !== "snapshot") throw new Error("not read as a scan and a bundle");
  const inside = bundle.bundle.scans[1]!;
  if (!inside.ok) throw new Error("the scan in the bundle was refused");
  return [["scan", single.record], ["bundle", inside.record]];
}

const LIMIT = 9999999999;
const UNUSABLE = 'Out of range, too long or of the wrong type, and shown as "unknown" (field names): age_s.';

describe("age_s", () => {
  const CASES: Array<[string, unknown, unknown, boolean]> = [
    ["valid", 21.7, { kind: "value", value: 21.7 }, false],
    ["0", 0, { kind: "value", value: 0 }, false],
    ["the upper limit", LIMIT, { kind: "value", value: LIMIT }, false],
    ["above the limit", LIMIT + 1, { kind: "unusable" }, true],
    ["negative", -0.1, { kind: "unusable" }, true],
    ["a string", "5", { kind: "unusable" }, true],
    ["null", null, { kind: "unread" }, false],
  ];
  for (const [name, value, reading, noted] of CASES)
    it(name, () => {
      for (const [where, r] of both(scan([net("01", { age_s: value })]))) {
        expect(r.networks[0]!.ageS, where).toEqual(reading);
        const notes = noteItems(r);
        expect(notes.includes(UNUSABLE), where).toBe(noted);
        expect(notes.filter((n) => n !== UNUSABLE).join(" "), where).not.toContain("age_s");
      }
    });
  it("missing: not recorded, and the notes do not say so", () => {
    for (const platform of ["linux", "android", "windows"])
      for (const [where, r] of both(scan([net("01")], platform))) {
        expect(r.networks[0]!.ageS, where).toEqual({ kind: "not_recorded" });
        expect(noteItems(r).join(" "), where).not.toContain("age_s");
      }
    expect(noteItems(scanFixture("handoff/linux/linux-scan.json")).join(" ")).not.toContain("age_s");
  });
});

describe("a Linux record with the key is not a Linux 0.1.x file (D68)", () => {
  it("one network is enough, whatever the key holds; without it the record reads as before", () => {
    const hidden = net("02", { ssid: null, hidden: true });
    for (const value of [1.5, null, "x"])
      for (const [where, r] of both(scan([hidden, net("01", { age_s: value })]))) {
        expect(r.linux010, where).toBe(false);
        expect(noteItems(r).join(" "), where).not.toContain("0.1.x");
      }
    for (const [where, r] of both(scan([hidden, net("01")]))) {
      expect(r.linux010, where).toBe(true);
      expect(noteItems(r).join(" "), where).toContain("Written by Linux 0.1.x");
    }
  });
});
