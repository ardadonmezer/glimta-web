import { describe, expect, it } from "vitest";
import { readScan } from "../../src/reader/read";
import { MIN_HEIGHT, PRINT_WIDTH, channelOf, chartLayout, visibleIntervals, yRange } from "../../src/ui/charts";
import { fixture } from "./helpers";

describe("chart layout (D18)", () => {
  it("is 16:7 at the card's full width on wide screens (D54), 4:3 below 600 px, page width in print", () => {
    expect(chartLayout(1216, false)).toEqual({ width: 1216, height: 532 });
    expect(chartLayout(700, false)).toEqual({ width: 700, height: Math.round((700 * 7) / 16) });
    expect(chartLayout(358, false)).toEqual({ width: 358, height: Math.round(358 * 0.75) });
    expect(chartLayout(100, false).height).toBeGreaterThanOrEqual(MIN_HEIGHT);
    expect(chartLayout(390, true)).toEqual({ width: PRINT_WIDTH, height: 301 });
  });

  it("numbers channels from the band's base frequency", () => {
    expect(channelOf("2.4", 2412)).toBe(1);
    expect(channelOf("2.4", 2484)).toBe(14);
    expect(channelOf("5", 5180)).toBe(36);
    expect(channelOf("6", 5955)).toBe(1);
    expect(channelOf("6", 5935)).toBe(2); // 5.1a's special case
  });

  it("fits the y axis to the data with round padding, not a fixed window", () => {
    expect(yRange([-48, -50, -55])).toEqual({ lo: -60, hi: -40, step: 10 });
    expect(yRange([-83, -45])).toEqual({ lo: -90, hi: -40, step: 10 });
    expect(yRange([])).toEqual({ lo: -90, hi: -30, step: 10 });
  });

  it("keeps 2.4 GHz fixed and follows the data in 5 and 6 GHz with a break over a long gap", () => {
    const record = readScan(fixture("v3-linux.json"));
    const drawnFor = (band: string) =>
      record.networks
        .filter((n) => n.band.kind === "value" && n.band.value.code === band)
        .map((n) => ({
          network: n,
          segments: n.centerFreqMhz.kind === "value" && n.widthMhz.kind === "value" ? [{ from: n.centerFreqMhz.value - n.widthMhz.value / 2, to: n.centerFreqMhz.value + n.widthMhz.value / 2 }] : [],
          signal: -60,
        }));
    expect(visibleIntervals("2.4", drawnFor("2.4"))).toEqual([{ from: 2400, to: 2485 }]);
    // 5180/80 MHz (5170-5250) and 5510/40 MHz (5490-5530): 240 MHz apart, so two intervals.
    const five = visibleIntervals("5", drawnFor("5"));
    expect(five).toHaveLength(2);
    expect(five[0]).toEqual({ from: 5150, to: 5270 });
    expect(five[1]).toEqual({ from: 5470, to: 5550 });
    // 6 GHz: a 320 MHz network sets the span; the range starts inside the band.
    const six = visibleIntervals("6", drawnFor("6"));
    expect(six).toHaveLength(1);
    expect(six[0]!.from).toBeGreaterThanOrEqual(5925);
    expect(six[0]!.to - six[0]!.from).toBeGreaterThanOrEqual(160);
  });

  it("can start the 6 GHz range at 5925 MHz and never drops below 120 MHz", () => {
    const n = readScan(fixture("v3-linux.json")).networks[0]!;
    const one = visibleIntervals("6", [{ network: n, segments: [{ from: 5945, to: 5965 }], signal: -60 }]);
    expect(one[0]!.from).toBe(5925);
    expect(one[0]!.to - one[0]!.from).toBeGreaterThanOrEqual(120);
    const empty = visibleIntervals("5", []);
    expect(empty[0]!.to - empty[0]!.from).toBe(120);
  });
});

describe("bands (5.1a)", () => {
  it("falls back to the frequency with the contract's inclusive limits", async () => {
    const { bandOf } = await import("../../src/ui/charts");
    const at = (freq_mhz: number) => bandOf(readScan(JSON.stringify({ schema_version: 3, scanned_at: "x", source_platform: "linux", networks: [{ bssid: "02:00:00:00:00:01", freq_mhz }] })).networks[0]!);
    expect([at(2401), at(2495), at(2400), at(4920), at(5150), at(5924), at(5925), at(7125), at(7126)]).toEqual(["2.4", "2.4", undefined, undefined, "5", "5", "6", "6", undefined]);
  });
});
