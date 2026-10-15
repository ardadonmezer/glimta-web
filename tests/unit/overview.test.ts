import { describe, expect, it } from "vitest";
import { readScan } from "../../src/reader/read";
import { fileSize, localTime } from "../../src/ui/format";
import { generationSegments, securitySegments } from "../../src/ui/overview";
import { planColumns } from "../../src/ui/table";
import { fixture } from "./helpers";

describe("the overview counts (D17)", () => {
  const record = readScan(fixture("v3-linux.json"));

  it("groups by generation in order, with unknown last", () => {
    expect(generationSegments(record.networks)).toEqual([
      { label: "Wi-Fi 4", count: 2 },
      { label: "Wi-Fi 5", count: 1 },
      { label: "Wi-Fi 6", count: 3 },
      { label: "Wi-Fi 7", count: 1 },
      { label: "unknown", count: 1 },
    ]);
  });

  it("groups security exactly as the file writes it", () => {
    const labels = securitySegments(record.networks).map((s) => `${s.label}: ${s.count}`);
    expect(labels).toEqual(["WPA3: 3", "encrypted (type unknown): 1", "Open: 1", "WPA2: 1", "WPA2-Enterprise: 1", "WPA2/WPA3: 1"]);
  });

  it("names a never-recorded generation as not recorded, not as a number", () => {
    const minimal = readScan(fixture("v3-minimal.json"));
    expect(generationSegments(minimal.networks)).toEqual([{ label: "not recorded", count: 2 }]);
  });
});

describe("the scan details (D16)", () => {
  it("shows the stamp in the viewer's zone and keeps the date", () => {
    expect(localTime("2026-10-03T14:21:48+00:00", "Europe/Berlin")).toEqual({ local: "2026-10-03 16:21:48 GMT+2", date: "2026-10-03" });
    expect(localTime("2026-01-03T23:30:00+00:00", "America/New_York")).toEqual({ local: "2026-01-03 18:30:00 GMT-5", date: "2026-01-03" });
  });

  it("gives no local time for a stamp it cannot parse", () => {
    expect(localTime("yesterday-ish")).toEqual({ local: undefined, date: undefined });
  });

  it("formats sizes", () => {
    expect(fileSize(900)).toBe("900 bytes");
    expect(fileSize(7828)).toBe("7.8 kB");
    expect(fileSize(3 * 1000 * 1000)).toBe("3.0 MB");
  });
});

describe("the table columns (D19)", () => {
  it("hides a column no row can fill and keeps one that any row fills", () => {
    const minimal = readScan(fixture("v3-minimal.json"));
    expect(planColumns(minimal.networks).shown).toEqual(["ssid", "bssid", "vendor"]);
    const android = readScan(fixture("v3-android.json"));
    const plan = planColumns(android.networks);
    expect(plan.hidden).toEqual(["stations", "utilisation"]);
    expect(plan.shown).toContain("signal");
    const linux = readScan(fixture("v3-linux.json"));
    expect(planColumns(linux.networks).hidden).toEqual([]);
  });
});
