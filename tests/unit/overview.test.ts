import { describe, expect, it } from "vitest";
import { readScan } from "../../src/reader/read";
import { fileSize, localTime } from "../../src/ui/format";
import { generationSegments, securitySegments } from "../../src/ui/overview";
import { planColumns } from "../../src/ui/table";
import { resolveVendors } from "../../src/vendor/resolve";
import { fixture } from "./helpers";

describe("the overview counts (D17)", () => {
  const record = readScan(fixture("v3-linux.json"));

  it("groups by generation in order, with unknown last", () => {
    expect(generationSegments(record.networks)).toEqual([
      { label: "Wi-Fi 4", count: 2 },
      { label: "Wi-Fi 5", count: 1 },
      { label: "Wi-Fi 6", count: 3 },
      { label: "Wi-Fi 7", count: 1 },
      { label: "unread", count: 1 },
    ]);
  });

  it("groups security exactly as the file writes it", () => {
    const labels = securitySegments(record.networks).map((s) => `${s.label}: ${s.count}`);
    expect(labels).toEqual(["WPA3: 3", "encrypted, type unknown: 1", "Open: 1", "WPA2: 1", "WPA2-Enterprise: 1", "WPA2/WPA3: 1"]);
  });

  it("names a never-recorded generation as not recorded, not as a number", () => {
    const minimal = readScan(fixture("v3-minimal.json"));
    expect(generationSegments(minimal.networks)).toEqual([{ label: "not recorded", count: 2 }]);
  });
});

describe("the scan details (D16)", () => {
  it("shows the stamp in the viewer's zone and keeps the date", () => {
    expect(localTime("2026-10-03T14:21:48+00:00", "Europe/Berlin")).toEqual({ local: "2026-10-03 16:21:48 GMT+2", date: "2026-10-03", time: "16:21:48" });
    expect(localTime("2026-01-03T23:30:00+00:00", "America/New_York")).toEqual({ local: "2026-01-03 18:30:00 GMT-5", date: "2026-01-03", time: "18:30:00" });
  });

  it("gives no local time for a stamp it cannot parse", () => {
    expect(localTime("yesterday-ish")).toEqual({ local: undefined, date: undefined, time: undefined });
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
    const plan = (name: string, masked = false) => {
      const r = readScan(fixture(name));
      return planColumns(r.networks, resolveVendors(r), masked);
    };
    expect(plan("v3-minimal.json").shown).toEqual(["ssid", "bssid", "vendor"]);
    expect(plan("v3-android.json").hidden).toEqual(["stations", "utilisation"]);
    expect(plan("v3-android.json").shown).toContain("mld");
    expect(plan("v3-linux.json").hidden).toEqual(["mld"]);
  });

  it("a masked report has no vendor column at all (D30)", () => {
    const r = readScan(fixture("v3-linux.json"));
    expect(planColumns(r.networks, resolveVendors(r), true).shown).not.toContain("vendor");
    expect(planColumns(r.networks, resolveVendors(r), true).hidden).not.toContain("vendor");
  });
});

describe("the shared words (D25) and signal classes (D26)", () => {
  it("are the tokens' words", async () => {
    const { missingText, missingCell, signalClass, nameParts, namePlain } = await import("../../src/ui/format");
    expect(["unread", "not_recorded", "not_available", "not_applicable"].map((k) => missingText(k as never))).toEqual(["unread", "not recorded", "not collected", "not applicable"]);
    expect(missingCell("not_recorded")).toEqual({ text: "\u2014", title: "not recorded" });
    expect(missingCell("unread")).toEqual({ text: "unread", title: undefined });
    expect([-60, -60.5, -70, -71, -77, -77.5, -90].map((v) => signalClass(v))).toEqual([
      { bars: 4, tone: "ok" }, { bars: 3, tone: "ok" }, { bars: 3, tone: "ok" }, { bars: 2, tone: "warn" }, { bars: 2, tone: "warn" }, { bars: 1, tone: "bad" }, { bars: 1, tone: "bad" },
    ]);
    expect(nameParts(" Caf\u202Ee\u0007 ")).toEqual([{ kind: "edge_space" }, { kind: "text", text: "Caf" }, { kind: "code", code: "U+202E" }, { kind: "text", text: "e" }, { kind: "code", code: "U+0007" }, { kind: "edge_space" }]);
    expect(namePlain("a\u200db\u2066")).toBe("a\u200db<U+2066>"); // ZWJ is shown as it is
  });
});
