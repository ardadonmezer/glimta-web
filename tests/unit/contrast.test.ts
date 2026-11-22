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

export function contrast(fg: string, bg: string): number {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
const contrastOnWhite = (hex: string): number => contrast(hex, "#ffffff");

const screen = source("src/styles/tokens.css");
const screenTokens = Object.fromEntries([...screen.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [m[1]!, m[2]!.toLowerCase()]));
// The pairs the token file itself declares, one "--fg on --bg --bg ..." line each.
const [textBlock = "", nonTextBlock = ""] = screen.split("non-text-pairs");
const pairsIn = (block: string) => [...block.matchAll(/^\s*\*\s+(--[\w-]+) on ((?:--[\w-]+\s*)+)$/gm)].flatMap((m) => m[2]!.trim().split(/\s+/).map((bg) => [m[1]!, bg] as const));
const pairs = pairsIn(textBlock);
const nonTextPairs = pairsIn(nonTextBlock);

describe("the screen theme (D14)", () => {
  it("declares the pairs it is checked on", () => {
    expect(pairs.length).toBeGreaterThanOrEqual(18);
    for (const [fg, bg] of pairs) {
      expect(screenTokens[fg], fg).toBeDefined();
      expect(screenTokens[bg], bg).toBeDefined();
    }
  });

  it("every declared text/background pair meets WCAG AA (4.5:1)", () => {
    for (const [fg, bg] of pairs) expect(contrast(screenTokens[fg]!, screenTokens[bg]!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it("control boundaries meet 3:1 on every surface (WCAG 1.4.11)", () => {
    expect(nonTextPairs.length).toBeGreaterThanOrEqual(3);
    for (const [fg, bg] of nonTextPairs) expect(contrast(screenTokens[fg]!, screenTokens[bg]!), `${fg} on ${bg}`).toBeGreaterThanOrEqual(3);
  });

  it("uses the design tokens' palette (revision 2) with --accent as the UI accent; no brand teal", () => {
    const tokens = JSON.parse(source("schema/design-tokens-v1.json")).tokens as Record<string, { hex: string }>;
    for (const name of ["bg", "panel", "line", "text", "dim", "accent", "warn", "bad", "ok"]) expect(screenTokens[`--${name}`], name).toBe(tokens[name]!.hex);
    expect(screenTokens["--accent"]).toBe("#6fb3d2");
    for (const file of ["src/styles/tokens.css", "src/styles/app.css", "src/styles/print.css", "src/styles/print-tokens.css"]) expect(source(file).toLowerCase(), file).not.toContain("30d5c8");
  });
});

const tokens = source("src/styles/print-tokens.css");
const inks = [...tokens.matchAll(/--print-ink-[\w-]+:\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => m[1]!);
const declared = (tokens.match(/--print-ink-[\w-]+:/g) ?? []).length;

describe("the print theme (D10, D20)", () => {
  it("checks every declared ink token (six-digit hex only, so none is skipped)", () => {
    expect(inks.length).toBeGreaterThanOrEqual(6);
    expect(inks.length).toBe(declared);
  });

  it("restyles everything app.css colours that can reach the printed page", () => {
    const css = source("src/styles/print.css");
    for (const selector of [".small", ".hidden-ssid", ".site-footer", ".error", ".masked-note", ".chip", ".tile", ".pill", "svg.dist", "svg.spectrum .net-label", ".sig-bars", "td.missing", ".hidden-name", ".ctl-code"]) {
      expect(css, selector).toContain(selector);
    }
  });

  it("every text/line token meets 4.5:1 on white", () => {
    for (const hex of inks) expect(contrastOnWhite(hex), hex).toBeGreaterThanOrEqual(4.5);
  });

  it("the background is white and the screen accent is a rule colour only, never an ink", () => {
    expect(tokens).toMatch(/--print-bg:\s*#ffffff/);
    expect(inks.map((h) => h.toLowerCase())).not.toContain("#6fb3d2");
    expect(contrastOnWhite("#6fb3d2")).toBeLessThan(4.5);
    const css = source("src/styles/print.css");
    for (const line of css.split("\n").filter((l) => l.includes("--print-rule-accent"))) expect(line).toMatch(/border|stroke/);
  });

  it("the print stylesheet uses tokens only, no colour literals", () => {
    const css = source("src/styles/print.css");
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).toEqual([]);
    expect(css.match(/\brgb\(|\bhsl\(/g) ?? []).toEqual([]);
  });

  it("carries the signal class by the bar count, never by colour alone, and never in the accent (D26)", () => {
    const table = source("src/ui/table.ts");
    expect(table).toMatch(/i < c\.bars \? "bar-on" : "bar-off"/);
    expect(table).toMatch(/"aria-label": barsText\(c\)/);
    const app = source("src/styles/app.css");
    for (const tone of ["ok", "warn", "bad"]) expect(app).toMatch(new RegExp(`\\.sig-${tone} \\.bar-on \\{\\s*fill: var\\(--${tone}\\)`));
    expect(app).not.toMatch(/\.sig-\w+ \.bar-on \{\s*fill: var\(--accent\)/);
  });
});
