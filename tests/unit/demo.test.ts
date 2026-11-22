/** The demo (addendum 2, L6; D38): generated, invented, contract-valid, read by the reader. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import site from "../../site.json";
import { demoText } from "../../scripts/make-demo.mjs";
import { readDocument } from "../../src/reader/read";
import { summarise } from "../../src/reader/snapshot";
import { isLocallyAdministered } from "../../src/vendor/mac";
import { resolveVendors } from "../../src/vendor/resolve";
import { ROOT } from "./helpers";

const file = readFileSync(resolve(ROOT, "public", site.demo.path.replace(/^\//, "")), "utf8");

describe("the demo snapshot", () => {
  it("is what scripts/make-demo.mjs builds (regenerate with node scripts/make-demo.mjs)", () => {
    expect(file).toBe(demoText());
  });

  it("reads as a valid section 7 snapshot: at least 4 scans, one warm-up, every scan valid", () => {
    const doc = readDocument(file);
    if (doc.kind !== "snapshot") throw new Error("not a snapshot");
    const b = doc.bundle;
    expect(b.scans.length).toBeGreaterThanOrEqual(4);
    expect(b.warmupScans).toBe(1);
    expect(b.scans.every((s) => s.ok)).toBe(true);
    expect(b.site.name).toBe("Demo site");
    expect(b.area?.name).toBe("Room A");
    const records = b.scans.flatMap((s) => (s.ok ? [s.record] : []));
    const nets = records.flatMap((r) => r.networks);
    expect(new Set(nets.map((n) => (n.hidden ? "(hidden)" : n.ssid.kind === "value" ? n.ssid.value : "?")))).toEqual(new Set(["office", "lab", "guest", "(hidden)"]));
    expect(new Set(nets.map((n) => (n.band.kind === "value" ? n.band.value.code : "")))).toEqual(new Set(["2.4", "5", "6"]));
    for (const n of nets) {
      expect(n.bssid).toMatch(/^02:00:00:00:00:[0-9a-f]{2}$/);
      expect(isLocallyAdministered(n.bssid)).toBe(true);
    }
    // No real vendor prefix: the 5.5 lookup finds nothing.
    for (const r of records) for (const v of resolveVendors(r).values()) expect(v.kind).toBe("derived_none");
    // No closed-list value the reader does not know.
    for (const n of nets) for (const f of [n.band, n.centerSource, n.channelSource, n.security, n.generationIe, n.mfp, n.groupCipher]) if (f.kind === "value") expect(f.value.recognised).toBe(true);
    // Section 6 shows: a BSS absent from one scan, and a cache repeat that is not a sample.
    const stats = new Map(summarise(b).stats.map((s) => [s.bssid, s]));
    expect(stats.get("02:00:00:00:00:08")).toMatchObject({ returned: 3, freshScans: 3 });
    expect(stats.get("02:00:00:00:00:07")).toMatchObject({ returned: 4, freshScans: 3 });
  });
});
