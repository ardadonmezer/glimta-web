import { describe, expect, it } from "vitest";
import config from "../../sponsors.json";
import { activeSponsor, wellFormed, type Sponsor } from "../../src/ui/sponsor";

const sponsor: Sponsor = { image: "/sponsors/x.svg", url: "https://example.com", label: "Example", start: "2026-02-01", end: "2026-02-28" };

describe("the sponsor slot", () => {
  it("is active only inside the inclusive date window", () => {
    expect(activeSponsor([sponsor], "2026-01-31")).toBeUndefined();
    expect(activeSponsor([sponsor], "2026-02-01")).toBe(sponsor);
    expect(activeSponsor([sponsor], "2026-02-28")).toBe(sponsor);
    expect(activeSponsor([sponsor], "2026-03-01")).toBeUndefined();
  });

  it("never serves an image from another origin, and links only to https", () => {
    expect(activeSponsor([{ ...sponsor, image: "https://cdn.example.com/x.png" }], "2026-02-10")).toBeUndefined();
    expect(activeSponsor([{ ...sponsor, image: "//cdn.example.com/x.png" }], "2026-02-10")).toBeUndefined();
    expect(activeSponsor([{ ...sponsor, url: "javascript:alert(1)" }], "2026-02-10")).toBeUndefined();
    expect(activeSponsor([{ ...sponsor, url: "http://example.com" }], "2026-02-10")).toBeUndefined();
  });

  it("ships with a same-origin fallback that links to glimta.app", () => {
    expect(config.fallback.url).toBe("https://glimta.app");
    expect(wellFormed(config.fallback)).toBe(true);
    expect(config.fallback.image.startsWith("/")).toBe(true);
    for (const s of config.sponsors as Sponsor[]) expect(s.image.startsWith("/")).toBe(true);
  });
});
