import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, checkSize, readDocument, readScan } from "../../src/reader/read";
import { ScanReadError, type ReadError } from "../../src/reader/types";
import { fixture, scanFixture } from "./helpers";

function failure(text: string): ReadError {
  try {
    readDocument(text);
  } catch (err) {
    if (err instanceof ScanReadError) return err.error;
    throw err;
  }
  throw new Error("expected the file to be refused");
}

const minimal = (extra: Record<string, unknown>, net: Record<string, unknown> = {}) =>
  JSON.stringify({ schema_version: 3, scanned_at: "2026-10-06T00:00:00+00:00", source_platform: "android", ...extra, networks: [{ bssid: "02:00:00:00:00:01", ...net }] });

describe("a schema-3 Linux record (D23)", () => {
  const record = scanFixture("v3-linux.json");

  it("reads the header as written and is a Linux 0.1.0 file", () => {
    expect(record.schemaVersion).toBe(3);
    expect(record.sourcePlatform).toEqual({ code: "linux", recognised: true });
    expect(record.interface).toEqual({ kind: "value", value: "wlan0" });
    expect(record.networks).toHaveLength(8);
    expect(record.linux010).toBe(true);
  });

  it("keeps null (unread) apart from absent (not recorded)", () => {
    const printer = record.networks.find((n) => n.bssid === "de:ad:be:ef:00:08")!;
    expect(printer.widthMhz).toEqual({ kind: "unread" });
    expect(printer.generation).toEqual({ kind: "unread" });
    expect(printer.security).toEqual({ kind: "unread" });
    expect(printer.encrypted).toEqual({ kind: "value", value: true });
  });

  it("reads Linux 0.1.0's center_freq2_mhz: null as no claim (L9-4)", () => {
    for (const n of record.networks) expect(n.centerFreq2Mhz.kind).toBe("not_recorded");
  });

  it("reads codes as recognised and 0 as a real count", () => {
    const n = record.networks.find((n) => n.bssid === "02:00:01:aa:bb:03")!;
    expect(n.stationCount).toEqual({ kind: "value", value: 0 });
    expect(n.mfp).toEqual({ kind: "value", value: { code: "required", recognised: true } });
    expect(n.security.kind === "value" && n.security.value.recognised).toBe(true);
  });
});

describe("the two lists of section 4", () => {
  it("a listed field that carries a value makes the file invalid, in either list and either scope", () => {
    expect(failure(fixture("v3-not-available-conflict.json")).problems).toEqual(["networks[0].station_count is listed in the record's not_available_fields but carries a value"]);
    expect(failure(minimal({ not_applicable_fields: ["interface"], interface: "wlan0" })).problems).toEqual(["interface is listed in not_applicable_fields but carries a value"]);
    expect(failure(minimal({}, { not_applicable_fields: ["center_freq2_mhz"], center_freq2_mhz: 5775 })).problems).toEqual(["networks[0].center_freq2_mhz is listed in its not_applicable_fields but carries a value"]);
  });

  it("null beside a listing is the listing, not a conflict", () => {
    const n = readScan(minimal({}, { not_applicable_fields: ["center_freq2_mhz"], center_freq2_mhz: null })).networks[0]!;
    expect(n.centerFreq2Mhz).toEqual({ kind: "not_applicable" });
  });

  it("a prototype name in a list is not a conflict", () => {
    expect(() => readScan(minimal({ not_available_fields: ["constructor", "toString", "__proto__"] }))).not.toThrow();
  });

  it("4.3: a not_applicable MLD claim needs a BSS in the record carrying mld_address; without one it is no claim", () => {
    const without = readScan(minimal({}, { not_applicable_fields: ["mld_address", "mlo_link_id", "center_freq2_mhz"] })).networks[0]!;
    expect(without.mldAddress).toEqual({ kind: "not_recorded" });
    expect(without.mloLinkId).toEqual({ kind: "not_recorded" });
    // The dropped claim is gone from the list the notes read too; other claims stay.
    expect(without.notApplicable).toEqual(["center_freq2_mhz"]);
    const recordLevel = readScan(minimal({ not_applicable_fields: ["mld_address", "interface"] }));
    expect(recordLevel.notApplicable).toEqual(["interface"]);
    expect(recordLevel.networks[0]!.mldAddress).toEqual({ kind: "not_recorded" });
    const text = JSON.stringify({
      schema_version: 3, scanned_at: "2026-10-06T00:00:00+00:00", source_platform: "android",
      networks: [{ bssid: "02:00:00:00:00:01", mld_address: null }, { bssid: "02:00:00:00:00:02", not_applicable_fields: ["mld_address", "mlo_link_id"] }],
    });
    const [first, second] = readScan(text).networks;
    expect(first!.mldAddress).toEqual({ kind: "unread" });
    expect(second!.mldAddress).toEqual({ kind: "not_applicable" });
    expect(second!.mloLinkId).toEqual({ kind: "not_applicable" });
  });
});

describe("closed lists (principle 4)", () => {
  const record = scanFixture("v3-unknown-codes.json");
  const n = record.networks[0]!;

  it("are kept, flagged, and never rejected", () => {
    expect(record.sourcePlatform).toEqual({ code: "ios", recognised: false });
    expect(n.band).toEqual({ kind: "value", value: { code: "60", recognised: false } });
    expect(n.centerSource).toEqual({ kind: "value", value: { code: "crystal-ball", recognised: false } });
    expect(n.mfp).toEqual({ kind: "value", value: { code: "maybe", recognised: false } });
    expect(n.akmSuites).toEqual({ kind: "value", value: [{ code: "00-0F-AC:21", recognised: false }] });
  });

  it("security labels: the 5.3 list with WPA/<label>, anything else unknown", () => {
    const label = (s: string) => {
      const f = readScan(minimal({}, { security: s })).networks[0]!.security;
      return f.kind === "value" && f.value.recognised;
    };
    for (const ok of ["Open", "WPA", "WPA2", "WPA3", "WPA2/WPA3", "OWE", "WPA2-Enterprise", "WPA/WPA2", "WPA/WPA2/WPA3", "WPA/OWE"]) expect(label(ok), ok).toBe(true);
    for (const bad of ["WPA4", "WEP", "WPA/WPA", "wpa2"]) expect(label(bad), bad).toBe(false);
  });

  it("generation outside 4..7 is out of range: unknown (3.6)", () => {
    expect(readScan(minimal({}, { generation: 8 })).networks[0]!.generation).toEqual({ kind: "unusable" });
  });
});

describe("names (3.3)", () => {
  it("keeps ssid_hex, and a null name without it as unread", () => {
    const n = readScan(minimal({}, { ssid: null, hidden: false, ssid_hex: "48e46d" })).networks[0]!;
    expect(n.ssid).toEqual({ kind: "unread" });
    expect(n.ssidHex).toBe("48e46d");
    // Upper case is the same bytes (D72, rule 3).
    expect(readScan(minimal({}, { ssid: null, hidden: false, ssid_hex: "48E46D" })).networks[0]).toEqual(n);
    // Not hex: unknown, no longer a reason to refuse the file (D70, rules 1 and 2).
    const bad = readScan(minimal({}, { ssid: null, hidden: false, ssid_hex: "48E46" })).networks[0]!;
    expect([bad.ssidHex, bad.ssid, bad.unusable]).toEqual([undefined, { kind: "unusable" }, ["ssid_hex"]]);
  });
});

describe("unknown keys", () => {
  it("are kept by name and do not refuse the file", () => {
    const record = readScan(minimal({ future: 1 }, { later: true }));
    expect(record.unknownKeys).toEqual(["future"]);
    expect(record.networks[0]!.unknownKeys).toEqual(["later"]);
  });
});

describe("refusals", () => {
  it("versions below the floor and above the current", () => {
    expect(failure(fixture("v2-unsupported.json"))).toEqual({ code: "schema_too_old", version: 2 });
    expect(failure(fixture("v4-newer.json"))).toEqual({ code: "schema_too_new", version: 4 });
  });

  it("a missing version, a non-object, non-JSON", () => {
    expect(failure(fixture("no-schema-version.json")).code).toBe("schema_missing");
    expect(failure(fixture("not-an-object.json")).code).toBe("not_object");
    expect(failure(fixture("not-json.txt")).code).toBe("not_json");
    expect(failure('{"schema_version": "3"}').code).toBe("schema_missing");
    expect(failure('{"schema_version": 3.5}').code).toBe("schema_missing");
  });

  it("a malformed shape, with every problem listed", () => {
    const error = failure(fixture("invalid-shape.json"));
    expect(error.code).toBe("invalid");
    expect(error.problems).toEqual([
      "missing scanned_at",
      "source_platform has the wrong type: 7",
      "networks[0] missing bssid",
      "networks[1] is not an object",
    ]);
  });

  it("an oversized file, before it is read", () => {
    expect(() => checkSize(MAX_FILE_BYTES)).not.toThrow();
    try {
      checkSize(MAX_FILE_BYTES + 1);
      throw new Error("not refused");
    } catch (err) {
      expect((err as ScanReadError).error.code).toBe("too_large");
    }
  });

  it("the malicious fixture is a valid file - the defence is in rendering, not in refusing it", () => {
    expect(() => readScan(fixture("v3-malicious-ssid.json"))).not.toThrow();
  });
});

describe("bundles (section 7, D27)", () => {
  const bundle = (meta: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    JSON.stringify({ kind: "snapshot", bundle_version: 1, meta: { site: { id: "default", name: "Home" }, started_at: "a", ended_at: "b", warmup_scans: 0, ...meta }, scans: [JSON.parse(minimal({}))], ...extra });

  it("an object with a kind key is a bundle; other kinds and versions are refused by name", () => {
    expect(readDocument(bundle({})).kind).toBe("snapshot");
    expect(failure(JSON.stringify({ kind: "walktest", bundle_version: 1 }))).toEqual({ code: "other_kind", reason: "walktest" });
    expect(failure(JSON.stringify({ kind: "site-survey", bundle_version: 1 }))).toEqual({ code: "bundle_kind", found: '"site-survey"' });
    expect(failure(bundle({}, { bundle_version: 2 }))).toEqual({ code: "bundle_version", found: "2", version: 2 });
    expect(failure(bundle({}, { bundle_version: "1" }))).toEqual({ code: "bundle_version", found: '"1"' });
  });

  it("checks the required meta fields", () => {
    const error = failure(bundle({ site: { id: "x" }, warmup_scans: -1, area: "Kitchen" }));
    expect(error.code).toBe("bundle_invalid");
    expect(error.problems).toEqual(['meta.site needs an id and a name: {"id":"x"}', 'meta.area needs an id and a name: "Kitchen"', "meta.warmup_scans is not a whole number >= 0: -1"]);
  });

  it("refuses a bundle whose every scan is invalid", () => {
    expect(failure(bundle({}, { scans: [{ schema_version: 9 }] })).code).toBe("bundle_no_valid_scan");
    expect(failure(bundle({}, { scans: [] })).code).toBe("bundle_no_valid_scan");
  });
});
