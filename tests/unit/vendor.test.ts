import { describe, expect, it } from "vitest";
import { isLocallyAdministered } from "../../src/vendor/mac";
import { ouiTable, ouiVendor, parseOuiTable } from "../../src/vendor/oui";
import { deriveVendors, resolveVendors } from "../../src/vendor/resolve";
import { readScan } from "../../src/reader/read";
import { scanFixture } from "./helpers";

describe("the OUI table (5.5)", () => {
  it("36 -> 28 -> 24 bits, longest wins; several owners joined with ' / '", () => {
    const table = parseOuiTable("AABBCC\t24\tOne\nAABBCC\t24\tTwo\nAABBCC0\t28\tTwenty-eight\nAABBCC000\t36\tThirty-six\n");
    expect(table.get("AABBCC")).toBe("One / Two");
    expect(ouiVendor("aa:bb:cc:00:00:01", table)).toBe("Thirty-six");
    expect(ouiVendor("aa:bb:cc:0f:00:01", table)).toBe("Twenty-eight");
    expect(ouiVendor("aa:bb:cc:ff:00:01", table)).toBe("One / Two");
    expect(ouiVendor("11:22:33:44:55:66", table)).toBeUndefined();
    expect(ouiVendor("not a mac", table)).toBeUndefined();
  });

  it("is the bundled table with its known multi-assignment and the Private marker", () => {
    const table = ouiTable();
    expect(table.size).toBeGreaterThan(50_000);
    expect(ouiVendor("08:00:30:12:34:56", table)).toBe("CERN / NETWORK RESEARCH CORPORATION / ROYAL MELBOURNE INST OF TECH");
    expect(ouiVendor("00:01:01:00:00:07", table)).toBe("Private");
  });
});

describe("locally administered addresses", () => {
  it("are told by bit 1 of the first octet", () => {
    expect(isLocallyAdministered("02:00:00:00:00:00")).toBe(true);
    expect(isLocallyAdministered("de:ad:be:ef:00:08")).toBe(true);
    expect(isLocallyAdministered("00:00:01:00:00:00")).toBe(false);
    expect(isLocallyAdministered("garbage")).toBe(false);
  });
});

describe("the 5.5 rule over a scan (D24)", () => {
  const scan = (bssids: string[]) => readScan(JSON.stringify({ schema_version: 3, scanned_at: "x", source_platform: "android", networks: bssids.map((bssid) => ({ bssid })) }));

  it("an LA BSSID borrows the name of the global BSSIDs with the same (o4, o5, o6 & 0xF0), when exactly one", () => {
    const r = scan(["00:00:0c:11:22:31", "06:aa:bb:11:22:3f", "06:aa:bb:11:22:4f"]);
    const views = [...deriveVendors(r.networks).values()];
    expect(views[0]).toEqual({ kind: "derived", name: "Cisco Systems, Inc", inferred: false });
    expect(views[1]).toEqual({ kind: "derived", name: "Cisco Systems, Inc", inferred: true });
    expect(views[2]).toEqual({ kind: "derived_none", reason: "local_no_sibling" });
  });

  it("two sibling names, or none, give no name", () => {
    const r = scan(["00:00:0c:11:22:31", "08:00:30:11:22:32", "06:aa:bb:11:22:3f"]);
    expect([...deriveVendors(r.networks).values()][2]).toEqual({ kind: "derived_none", reason: "local_no_sibling" });
  });

  it("a global BSSID with no registry entry, and a string that is not an address", () => {
    // The reader refuses a file with such a bssid (D70, rule 5); the lookup itself stays safe.
    const r = scan(["fc:ff:ff:00:00:05", "fc:ff:ff:00:00:06"]);
    const networks = [r.networks[0]!, { ...r.networks[1]!, bssid: "nonsense" }];
    expect([...deriveVendors(networks).values()]).toEqual([
      { kind: "derived_none", reason: "no_entry" },
      { kind: "derived_none", reason: "not_an_address" },
    ]);
  });

  it("a vendor in the file is shown as written; vendor: null keeps its basis", () => {
    const r = scanFixture("v3-linux.json");
    const views = resolveVendors(r);
    expect(views.get(r.networks.find((n) => n.bssid === "02:00:01:aa:bb:03")!)).toEqual({ kind: "file", name: "XEROX CORPORATION", basis: { code: "inferred-from-bssid", recognised: true } });
    expect(views.get(r.networks.find((n) => n.bssid === "de:ad:be:ef:00:08")!)).toEqual({ kind: "file_unread", basis: { code: "unknown", recognised: true } });
  });
});
