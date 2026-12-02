import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import site from "../../site.json";
import { ROOT, source } from "./helpers";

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

describe("third-party notices (D47)", () => {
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

  it("the viewer is closed source: no licence claim, repository link or contribution call in user-facing files", () => {
    expect(site.links).not.toHaveProperty("source");
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(ts|css|json|html|svg|txt)$/.test(name) || name === "_headers") files.push(path);
      }
    };
    for (const dir of ["src", "public"]) walk(join(ROOT, dir));
    files.push(join(ROOT, "site.json"), join(ROOT, "index.html"));
    const offenders = files.filter((f) => /apache|open[- ]source|contributing|contributions? (are )?(welcome|accepted)/i.test(readFileSync(f, "utf8")));
    expect(offenders.map((f) => f.slice(ROOT.length + 1))).toEqual([]);
  });

  it("the page is a plain document: no script, no inline style", () => {
    expect(page).not.toMatch(/<script/i);
    expect(page).not.toMatch(/\sstyle=/i);
    expect(page).not.toMatch(/<style/i);
  });
});
