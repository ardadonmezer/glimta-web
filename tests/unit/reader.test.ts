import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, checkSize, readScan } from "../../src/reader/read";
import { ScanReadError, type ReadError } from "../../src/reader/types";
import { fixture } from "./helpers";

function failure(text: string): ReadError {
  try {
    readScan(text);
  } catch (err) {
    if (err instanceof ScanReadError) return err.error;
    throw err;
  }
  throw new Error("expected the file to be refused");
}

describe("a schema-3 Linux record", () => {
  const record = readScan(fixture("v3-linux.json"));

  it("reads the header as written", () => {
    expect(record.schemaVersion).toBe(3);
    expect(record.originalSchemaVersion).toBe(3);
    expect(record.sourcePlatform).toEqual({ code: "linux", recognised: true });
    expect(record.interface).toEqual({ kind: "value", value: "wlan0" });
    expect(record.networks).toHaveLength(8);
  });

  it("keeps a hidden network's ssid null and hidden true", () => {
    const hidden = record.networks.find((n) => n.bssid === "02:00:01:aa:bb:03");
    expect(hidden?.hidden).toBe(true);
    expect(hidden?.ssid).toEqual({ kind: "unknown" });
  });

  it("keeps null (measured, unknown) apart from absent (not recorded)", () => {
    const printer = record.networks.find((n) => n.bssid === "de:ad:be:ef:00:08")!;
    expect(printer.widthMhz).toEqual({ kind: "unknown" });
    expect(printer.generation).toEqual({ kind: "unknown" });
    expect(printer.security).toEqual({ kind: "unknown" });
    expect(printer.encrypted).toEqual({ kind: "value", value: true });
    expect(printer.stationCount).toEqual({ kind: "unknown" });
    expect(printer.centerSource).toEqual({ kind: "unknown" });
  });

  it("reads the vendor and its basis from the file", () => {
    const inferred = record.networks.find((n) => n.bssid === "02:00:01:aa:bb:03")!;
    expect(inferred.vendor).toEqual({ kind: "value", value: "XEROX CORPORATION" });
    expect(inferred.vendorBasis).toEqual({ kind: "value", value: { code: "inferred-from-bssid", recognised: true } });
  });

  it("reads 0 as a real count and codes as recognised", () => {
    const n = record.networks.find((n) => n.bssid === "02:00:01:aa:bb:03")!;
    expect(n.stationCount).toEqual({ kind: "value", value: 0 });
    expect(n.mfp).toEqual({ kind: "value", value: { code: "required", recognised: true } });
    const six = record.networks.find((n) => n.bssid === "00:1b:c5:00:0a:09")!;
    expect(six.centerSource).toEqual({ kind: "value", value: { code: "he-6ghz-inferred", recognised: true } });
    expect(six.generationIe).toEqual({ kind: "value", value: { code: "he", recognised: true } });
    expect(six.generationIgnored).toEqual({ kind: "unknown" });
  });
});

describe("a schema-3 Android record", () => {
  const record = readScan(fixture("v3-android.json"));

  it("marks not_available fields as such on every network", () => {
    expect(record.notAvailable).toEqual(["last_seen_boottime_s", "station_count", "channel_utilisation"]);
    for (const n of record.networks) {
      expect(n.stationCount).toEqual({ kind: "not_available" });
      expect(n.lastSeenBoottimeS).toEqual({ kind: "not_available" });
    }
  });

  it("marks a record-level not_applicable field", () => {
    expect(record.interface).toEqual({ kind: "not_applicable" });
    expect(record.source).toEqual({ kind: "value", value: "wifimanager:api34" });
  });

  it("leaves vendor not recorded when the writer did not claim one", () => {
    for (const n of record.networks) {
      expect(n.vendor).toEqual({ kind: "not_recorded" });
      expect(n.vendorBasis).toEqual({ kind: "not_recorded" });
    }
  });

  it("keeps BSS-level not_applicable lists and ignores draft keys it does not know", () => {
    const bakery = record.networks.find((n) => n.bssid === "00:55:da:01:00:03")!;
    expect(bakery.notApplicable).toEqual(["mld_address", "mlo_link_id"]);
    expect(bakery.centerSource).toEqual({ kind: "value", value: { code: "android-framework", recognised: true } });
  });
});

describe("unrecognised codes", () => {
  const record = readScan(fixture("v3-unknown-codes.json"));
  const n = record.networks[0]!;

  it("are kept, flagged, and never rejected", () => {
    expect(record.sourcePlatform).toEqual({ code: "ios", recognised: false });
    expect(n.band).toEqual({ kind: "value", value: { code: "60", recognised: false } });
    expect(n.channelSource).toEqual({ kind: "value", value: { code: "satellite", recognised: false } });
    expect(n.centerSource).toEqual({ kind: "value", value: { code: "crystal-ball", recognised: false } });
    expect(n.vendorBasis).toEqual({ kind: "value", value: { code: "guess", recognised: false } });
    expect(n.generationIe).toEqual({ kind: "value", value: { code: "tea-leaves", recognised: false } });
    expect(n.generationIgnored).toEqual({ kind: "value", value: { code: "moon-phase", recognised: false } });
    expect(n.mfp).toEqual({ kind: "value", value: { code: "maybe", recognised: false } });
    expect(n.akmSuites).toEqual({ kind: "value", value: ["00-0F-AC:21"] });
  });
});

describe("the minimal record", () => {
  const record = readScan(fixture("v3-minimal.json"));

  it("reports every absent key as not recorded, and null ssid without hidden as unknown", () => {
    const [first, second] = record.networks;
    expect(first!.ssid).toEqual({ kind: "not_recorded" });
    expect(first!.signalDbm).toEqual({ kind: "not_recorded" });
    expect(first!.hidden).toBe(false);
    expect(second!.ssid).toEqual({ kind: "unknown" });
    expect(record.interface).toEqual({ kind: "not_recorded" });
  });
});

describe("refusals", () => {
  it("a field listed as not available that carries a value", () => {
    const error = failure(fixture("v3-not-available-conflict.json"));
    expect(error.code).toBe("invalid");
    expect(error.problems).toEqual(["networks[0].station_count is listed in not_available_fields but carries a value"]);
  });

  it("a prototype name in not_available_fields is not a conflict", () => {
    const text = fixture("v3-minimal.json").replace('"networks"', '"not_available_fields": ["constructor", "toString", "__proto__"], "networks"');
    expect(() => readScan(text)).not.toThrow();
  });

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
      'networks[2].signal_dbm has the wrong type: "loud"',
      "networks[2].akm_suites has the wrong type: [1]",
    ]);
  });

  it("an oversized file, before it is read", () => {
    expect(() => checkSize(MAX_FILE_BYTES)).not.toThrow();
    expect(() => checkSize(MAX_FILE_BYTES + 1)).toThrow(ScanReadError);
    try {
      checkSize(MAX_FILE_BYTES + 1);
    } catch (err) {
      expect((err as ScanReadError).error.code).toBe("too_large");
    }
  });

  it("the malicious fixture is a valid file - the defence is in rendering, not in refusing it", () => {
    expect(() => readScan(fixture("v3-malicious-ssid.json"))).not.toThrow();
  });
});
