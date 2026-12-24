import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import config from "../../sponsors.json";
import { activeSponsor, sponsorBlock, wellFormed, type Sponsor, type SponsorConfig } from "../../src/ui/sponsor";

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

/** The few DOM calls `h` makes, enough to read back what was built; the unit tests run without a DOM. */
class FakeElement {
  attrs: Record<string, string> = {};
  children: (FakeElement | string)[] = [];
  constructor(readonly tag: string) {}
  setAttribute(name: string, value: string): void { this.attrs[name] = value; }
  append(child: FakeElement | string): void { this.children.push(child); }
  all(): FakeElement[] { return [this, ...this.children.flatMap((c) => (typeof c === "string" ? [] : c.all()))]; }
  text(): string { return this.children.map((c) => (typeof c === "string" ? c : c.text())).join("|"); }
}

describe("what the slot renders (D69)", () => {
  beforeEach(() => void vi.stubGlobal("document", { createElement: (tag: string) => new FakeElement(tag), createTextNode: (text: string) => text }));
  afterEach(() => void vi.unstubAllGlobals());
  const render = (today: string) => sponsorBlock({ ...config, sponsors: [sponsor] } as SponsorConfig, today) as unknown as FakeElement;

  it("a real sponsor keeps the sponsor classes, the label and rel=sponsored: a blocker may hide it", () => {
    const block = render("2026-02-10");
    expect(block.all().map((el) => [el.tag, el.attrs.class])).toEqual([
      ["aside", "sponsor no-print"], ["p", "sponsor-label"], ["a", "sponsor-link"], ["img", "sponsor-image"],
    ]);
    expect(block.attrs["aria-label"]).toBe("Sponsor");
    expect(block.text()).toContain("Sponsor");
    const [, , link, image] = block.all();
    expect(link!.attrs).toMatchObject({ href: "https://example.com", rel: "sponsored noopener noreferrer", target: "_blank" });
    expect(image!.attrs).toMatchObject({ src: "/sponsors/x.svg", alt: "Example" });
  });

  it("Glimta's own bar carries nothing of a sponsor", () => {
    const parts = render("2026-03-01").all();
    expect(parts.map((el) => el.attrs.class)).toEqual(["glimta-bar no-print", "glimta-bar-logo", undefined, "glimta-bar-text", "glimta-bar-button"]);
    expect(parts.filter((el) => el.tag === "a").map((el) => el.attrs.rel)).toEqual(Array(2).fill("noopener noreferrer"));
    expect(JSON.stringify(parts.map((el) => el.attrs))).not.toMatch(/sponsor|promo|banner/i);
  });
});
