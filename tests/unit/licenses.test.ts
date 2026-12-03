import { describe, expect, it } from "vitest";
import { source } from "./helpers";

/** HTML text of a block of NOTICE, as the licenses page prints it inside <pre>. */
const escape = (t: string): string => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const notice = source("NOTICE");
const page = source("public/licenses.html");

/** A licence text in NOTICE: the block between a heading line and the next one, indented by two spaces. */
function block(startsWith: string, endsBefore: string): string {
  const start = notice.indexOf(startsWith);
  const end = notice.indexOf(endsBefore, start);
  expect(start, startsWith).toBeGreaterThan(-1);
  expect(end, endsBefore).toBeGreaterThan(start);
  return notice
    .slice(start, end)
    .split("\n")
    .map((l) => l.replace(/^ {2}/, ""))
    .join("\n")
    .trim();
}

describe("third-party notices (D48)", () => {
  it("NOTICE and /licenses.html carry the same licence texts", () => {
    const dejavu = block("  Copyright (c) 2003 by Bitstream", "\n\nLogo: Figtree");
    const ofl = block("  Copyright 2022 The Figtree Project Authors (https", "\n\nBuild tool: Vite");
    const mit = block("  MIT License", "\n\nNot shipped with the viewer");
    for (const text of [dejavu, ofl, mit]) expect(page).toContain(escape(text));
  });

  it("names every item that is bundled", () => {
    for (const needle of ["IEEE Registration Authority", "DejaVu Sans", "Figtree", "SIL Open Font License", "Vite", "MIT"]) {
      expect(notice, needle).toContain(needle);
      expect(page, needle).toContain(needle);
    }
  });

  it("the viewer stays Apache-2.0: NOTICE keeps the licence paragraph and the name and logo sentence, the page says the same", () => {
    expect(notice.startsWith("Glimta Web\nCopyright 2026 Glimta contributors\n\nLicensed under the Apache License, Version 2.0")).toBe(true);
    expect(notice).toContain("The Glimta name and logo are not licensed under the Apache License.");
    expect(page).toContain("licensed under the Apache License, Version 2.0");
    expect(page).toContain("The Glimta name and logo are not licensed under the Apache License.");
  });

  it("the page is a plain document: no script, no inline style", () => {
    expect(page).not.toMatch(/<script/i);
    expect(page).not.toMatch(/\sstyle=/i);
    expect(page).not.toMatch(/<style/i);
  });
});
