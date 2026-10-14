import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "./helpers";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith(".ts") ? [path] : [];
  });
}

// D8: scan-derived strings are text, never markup. The simplest proof is
// that nothing in src/ can turn a string into markup at all.
const FORBIDDEN = [/\binnerHTML\b/, /\bouterHTML\b/, /\binsertAdjacentHTML\b/, /\bdocument\.write\b/, /\bDOMParser\b/, /\bsrcdoc\b/, /\beval\(/, /new Function\(/];

describe("rendering", () => {
  it("has no way to parse a string as HTML", () => {
    const offenders: string[] = [];
    for (const file of walk(join(ROOT, "src"))) {
      const text = readFileSync(file, "utf8");
      for (const re of FORBIDDEN) if (re.test(text)) offenders.push(`${relative(ROOT, file)}: ${re}`);
    }
    expect(offenders).toEqual([]);
  });

  it("never puts a scan value into an href or a src", () => {
    // The only href/src attributes in src/ are static (sponsor config, bundled assets).
    const app = readFileSync(join(ROOT, "src/ui/app.ts"), "utf8") + readFileSync(join(ROOT, "src/ui/table.ts"), "utf8");
    const attrs = [...app.matchAll(/\b(href|src):\s*([^,}]+)/g)].map((m) => m[2]!.trim());
    for (const value of attrs) expect(value).toMatch(/^(wordmarkLight|url|image|sponsor\.|f\.)/);
  });
});
