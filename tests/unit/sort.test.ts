import { describe, expect, it } from "vitest";
import { readScan } from "../../src/reader/read";
import { sortNetworks } from "../../src/ui/table";
import { fixture } from "./helpers";

describe("sorting", () => {
  const record = readScan(fixture("v3-linux.json"));

  it("by signal, strongest first", () => {
    const signals = sortNetworks(record.networks, "signal").map((n) => (n.signalDbm.kind === "value" ? n.signalDbm.value : null));
    expect(signals).toEqual([-48, -50, -55, -58, -61, -72, -79, -83]);
  });

  it("by SSID with hidden networks last, by frequency, by BSSID", () => {
    const names = sortNetworks(record.networks, "ssid").map((n) => (n.hidden ? "(hidden)" : n.ssid.kind === "value" ? n.ssid.value : "?"));
    expect(names.at(-1)).toBe("(hidden)");
    expect(names.slice(0, 2)).toEqual(["Atelier-7", "Cafe-Guest"]);
    const freqs = sortNetworks(record.networks, "channel").map((n) => (n.freqMhz.kind === "value" ? n.freqMhz.value : null));
    expect(freqs).toEqual([...freqs].sort((a, b) => a! - b!));
    const bssids = sortNetworks(record.networks, "bssid").map((n) => n.bssid);
    expect(bssids[0]).toBe("00:00:01:aa:bb:01");
  });

  it("puts unknown values last", () => {
    const minimal = readScan(fixture("v3-minimal.json"));
    expect(sortNetworks([...minimal.networks, ...record.networks], "signal").at(-1)?.signalDbm.kind).toBe("not_recorded");
  });
});
