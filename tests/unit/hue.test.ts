import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import tokens from "../../schema/design-tokens-v1.json";
import { bssidHue, normalBssid, sha1Hex, spreadBells } from "../../src/ui/hue";

describe("the spectrum hue rule (tokens revision 2, D26)", () => {
  it("SHA-1 matches Node's for ASCII, UTF-8 and block-boundary lengths", () => {
    for (const text of ["", "abc", "02:00:00:00:00:01", "Kafé · 2:a våningen", "x".repeat(55), "y".repeat(56), "z".repeat(64), "w".repeat(119)]) {
      expect(sha1Hex(text), text).toBe(createHash("sha1").update(text, "utf8").digest("hex"));
    }
  });

  it("gives the tokens' own test vectors", () => {
    const vectors = tokens.literal_colours.spectrum_bssid_hue.test_vectors as Record<string, number>;
    expect(Object.keys(vectors)).toHaveLength(6);
    for (const [bssid, hue] of Object.entries(vectors)) expect(bssidHue(bssid), bssid).toBe(hue);
  });

  it("normalises a BSSID that breaks 3.2 before hashing (L9-23)", () => {
    expect(normalBssid("02-00-00-00-00-0A")).toBe("02:00:00:00:00:0a");
    expect(normalBssid("not a mac")).toBe("not a mac");
  });

  it("spreads identical bells: 01, 02, 03 grouped -> 159, 279, 39, with the dash rule", () => {
    const bell = (id: number, bssid: string) => ({ id, bssid, low: 2402, high: 2422, signal: -60 });
    const spread = spreadBells([bell(3, "02:00:00:00:00:03"), bell(1, "02:00:00:00:00:01"), bell(2, "02:00:00:00:00:02")]);
    expect([1, 2, 3].map((id) => spread.get(id)!.hue)).toEqual([159, 279, 39]);
    expect([1, 2, 3].map((id) => spread.get(id)!.dash)).toEqual([
      { array: "9 18", offset: 0 },
      { array: "9 18", offset: 9 },
      { array: "9 18", offset: 18 },
    ]);
  });

  it("does not group partial overlap, touching edges or a different signal; -60 equals -60.0", () => {
    const spread = spreadBells([
      { id: 1, bssid: "02:00:00:00:00:01", low: 2402, high: 2422, signal: -60 },
      { id: 2, bssid: "02:00:00:00:00:02", low: 2422, high: 2442, signal: -60 },
      { id: 3, bssid: "02:00:00:00:00:03", low: 2402, high: 2422, signal: -61 },
      { id: 4, bssid: "02:00:00:00:00:04", low: 2402, high: 2422, signal: -60.0 },
    ]);
    expect(spread.get(2)).toEqual({ hue: 143, dash: undefined });
    expect(spread.get(3)).toEqual({ hue: 131, dash: undefined });
    expect(spread.get(1)!.dash).toBeDefined();
    expect(spread.get(4)!.dash).toBeDefined();
  });
});
