import { describe, expect, it } from "vitest";
import { readScan } from "../../src/reader/read";
import { isLocallyAdministered } from "../../src/vendor/mac";
import { ouiTable, ouiVendor, parseOuiTable } from "../../src/vendor/oui";
import { resolveVendor } from "../../src/vendor/resolve";
import { fixture } from "./helpers";

describe("the OUI table", () => {
  it("parses prefix, bits and name, joining multi-owner prefixes in file order", () => {
    const table = parseOuiTable("AABBCC\t24\tOne\nAABBCC\t24\tTwo\nAABBCC0\t28\tTwenty-eight\nAABBCC000\t36\tThirty-six\n");
    expect(table.get("AABBCC")).toBe("One / Two");
    expect(ouiVendor("aa:bb:cc:00:00:01", table)).toBe("Thirty-six");
    expect(ouiVendor("aa:bb:cc:0f:00:01", table)).toBe("Twenty-eight");
    expect(ouiVendor("aa:bb:cc:ff:00:01", table)).toBe("One / Two");
    expect(ouiVendor("aa-bb-cc-ff-00-01", table)).toBe("One / Two");
    expect(ouiVendor("11:22:33:44:55:66", table)).toBeUndefined();
    expect(ouiVendor("not a mac", table)).toBeUndefined();
  });

  it("is bundled with the known multi-assignment and the Private marker intact", () => {
    const table = ouiTable();
    expect(table.size).toBeGreaterThan(50_000);
    expect(ouiVendor("08:00:30:12:34:56", table)).toBe("CERN / NETWORK RESEARCH CORPORATION / ROYAL MELBOURNE INST OF TECH");
    expect(ouiVendor("00:01:01:00:00:07", table)).toBe("Private");
    expect(ouiVendor("00:1b:c5:00:0a:02", table)).toBe("Converging Systems Inc.");
    expect(ouiVendor("00:1b:c5:ff:0a:02", table)).toBe("IEEE Registration Authority");
  });
});

describe("locally administered addresses", () => {
  it("are told by bit 1 of the first octet", () => {
    expect(isLocallyAdministered("02:00:00:00:00:00")).toBe(true);
    expect(isLocallyAdministered("de:ad:be:ef:00:08")).toBe(true);
    expect(isLocallyAdministered("00:00:01:00:00:00")).toBe(false);
    expect(isLocallyAdministered("fc:ff:ff:00:00:05")).toBe(false);
    expect(isLocallyAdministered("garbage")).toBe(false);
  });
});

describe("resolving a vendor", () => {
  it("shows the file's claim when it made one", () => {
    const record = readScan(fixture("v3-linux.json"));
    const inferred = resolveVendor(record.networks.find((n) => n.bssid === "02:00:01:aa:bb:03")!);
    expect(inferred).toEqual({ kind: "name", name: "XEROX CORPORATION", basis: { code: "inferred-from-bssid", recognised: true }, fromFile: true });
    const unknown = resolveVendor(record.networks.find((n) => n.bssid === "de:ad:be:ef:00:08")!);
    expect(unknown).toEqual({ kind: "unknown", fromFile: true });
  });

  it("looks the BSSID up when the file carries no vendor, and names a local address as such", () => {
    const record = readScan(fixture("v3-android.json"));
    const by = (bssid: string) => resolveVendor(record.networks.find((n) => n.bssid === bssid)!);
    expect(by("00:00:0c:11:22:01")).toEqual({ kind: "name", name: "Cisco Systems, Inc", basis: { code: "oui", recognised: true }, fromFile: false });
    expect(by("00:1b:c5:00:0a:02").kind).toBe("name");
    expect(by("00:55:da:01:00:03")).toMatchObject({ kind: "name", name: "Shinko Technos co.,ltd.", fromFile: false });
    expect(by("06:00:0c:11:22:04")).toEqual({ kind: "local" });
    expect(by("fc:ff:ff:00:00:05")).toEqual({ kind: "unknown", fromFile: false });
  });

  it("passes an unrecognised basis through as such", () => {
    const record = readScan(fixture("v3-unknown-codes.json"));
    expect(resolveVendor(record.networks[0]!)).toEqual({ kind: "name", name: "Someone Inc.", basis: { code: "guess", recognised: false }, fromFile: true });
  });
});
