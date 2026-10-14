import { describe, expect, it } from "vitest";
import { source } from "./helpers";

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const channel = (c: number): number => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrastOnWhite(hex: string): number {
  return (1 + 0.05) / (luminance(hex) + 0.05);
}

const tokens = source("src/styles/print-tokens.css");
const inks = [...tokens.matchAll(/--print-ink-[\w-]+:\s*(#[0-9a-fA-F]{6})/g)].map((m) => m[1]!);

describe("the print theme", () => {
  it("has text and line tokens to check", () => {
    expect(inks.length).toBeGreaterThanOrEqual(6);
  });

  it("every text/line token meets 4.5:1 on white", () => {
    for (const hex of inks) expect(contrastOnWhite(hex), hex).toBeGreaterThanOrEqual(4.5);
  });

  it("the background is white and brand teal is not an ink", () => {
    expect(tokens).toMatch(/--print-bg:\s*#ffffff/);
    expect(inks.map((h) => h.toLowerCase())).not.toContain("#30d5c8");
    expect(contrastOnWhite("#30d5c8")).toBeLessThan(4.5);
  });

  it("the print stylesheet uses tokens only, no colour literals", () => {
    const css = source("src/styles/print.css");
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
    expect(css.match(/\brgb\(|\bhsl\(/g) ?? []).toEqual([]);
  });

  it("carries signal strength by line style, not colour alone", () => {
    const css = source("src/styles/print.css");
    expect(css).toMatch(/swatch-fair\s*\{[^}]*dashed/);
    expect(css).toMatch(/swatch-weak\s*\{[^}]*dotted/);
  });
});
