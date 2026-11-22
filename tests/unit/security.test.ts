import { describe, expect, it } from "vitest";
import { readScan } from "../../src/reader/read";
import { securityConsistency } from "../../src/reader/security";

/** A record from "band:label" pairs; the first BSS is the connected one, all share one SSID. */
function group(spec: string, extra: Array<Record<string, unknown>> = []) {
  const networks = spec.split(", ").map((pair, i) => {
    const [band, label] = pair.split(":");
    return { bssid: `02:00:00:00:00:${String(i + 1).padStart(2, "0")}`, ssid: "own", hidden: false, band: band === "null" ? null : band, security: label === "null" ? null : label, associated: i === 0 };
  });
  return readScan(JSON.stringify({ schema_version: 3, scanned_at: "2026-10-06T00:00:00+00:00", source_platform: "linux", networks: [...networks, ...extra] }));
}

describe("5.3c security consistency - the contract's own table", () => {
  const rows: Array<[string, string]> = [
    ["2.4:WPA2/WPA3, 5:WPA2/WPA3, 6:WPA3", "expected_6ghz"],
    ["2.4:WPA2, 5:WPA2", "consistent"],
    ["2.4:WPA2, 5:WPA2/WPA3", "inconsistent"],
    ["2.4:WPA2, 6:WPA3", "expected_6ghz"],
    ["2.4:WPA2/WPA3, 6:OWE", "expected_6ghz"],
    ["2.4:Open, 6:OWE", "expected_6ghz"],
    ["5:WPA3", "consistent"],
    ["2.4:WPA2/WPA3, 5:null", "inconsistent"],
    ["2.4:WPA2/WPA3, null:WPA2", "inconsistent"],
    ["5:WPA2, 5:WPA2/WPA3", "inconsistent"],
    ["2.4:WPA2/WPA3, 5:WPA3, 6:WPA3", "inconsistent"],
    ["6:WPA3, 6:OWE", "inconsistent"],
    ["2.4:WPA2/WPA3, 6:WPA3, 6:OWE", "expected_6ghz"],
    ["6:WPA2/WPA3, 2.4:WPA2/WPA3", "consistent"],
  ];
  for (const [spec, result] of rows) it(`${spec} -> ${result}`, () => expect(securityConsistency(group(spec)).result).toBe(result));

  it("names the common label and the differing BSSes", () => {
    const c = securityConsistency(group("2.4:WPA2, 5:WPA2/WPA3"));
    expect(c.result === "inconsistent" && [c.common, c.differing.map((n) => n.bssid)]).toEqual(["WPA2", ["02:00:00:00:00:02"]]);
    const tie = securityConsistency(group("5:WPA2, 5:WPA2/WPA3"));
    expect(tie.result === "inconsistent" && tie.common).toBe("WPA2");
    const six = securityConsistency(group("2.4:WPA2/WPA3, 5:WPA3, 6:WPA3"));
    expect(six.result === "inconsistent" && [six.common, six.differing.map((n) => n.bssid)]).toEqual(["WPA3", ["02:00:00:00:00:01"]]);
  });

  it("only BSSes with the own SSID are in the group", () => {
    expect(securityConsistency(group("2.4:WPA2", [{ bssid: "02:00:00:00:00:09", ssid: "other", security: "Open" }])).result).toBe("consistent");
  });

  it("no connected network, or a hidden one: cannot be judged, with the reason", () => {
    const none = readScan(JSON.stringify({ schema_version: 3, scanned_at: "x", source_platform: "linux", networks: [{ bssid: "02:00:00:00:00:01", ssid: "a" }] }));
    expect(securityConsistency(none)).toEqual({ result: "unknown", reason: "no_own_network" });
    const hidden = readScan(JSON.stringify({ schema_version: 3, scanned_at: "x", source_platform: "linux", networks: [{ bssid: "02:00:00:00:00:01", ssid: null, hidden: true, associated: true }] }));
    expect(securityConsistency(hidden)).toEqual({ result: "unknown", reason: "own_network_hidden" });
  });
});
