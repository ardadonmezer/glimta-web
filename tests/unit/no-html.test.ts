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
const FORBIDDEN = [
  /\binnerHTML\b/, /\bouterHTML\b/, /\binsertAdjacentHTML\b/, /\bdocument\.write\b/, /\bDOMParser\b/,
  /\bsetHTMLUnsafe\b/, /\bparseHTMLUnsafe\b/, /\bcreateContextualFragment\b/, /\beval\(/, /new Function\(/,
];
// The two modules allowed to set href/src: bundled assets, site.json and the sponsor config, never scan data.
const LINK_FILES = new Set(["src/ui/app.ts", "src/ui/sponsor.ts"]);

describe("rendering", () => {
  it("has no way to parse a string as HTML", () => {
    const offenders: string[] = [];
    for (const file of walk(join(ROOT, "src"))) {
      const text = readFileSync(file, "utf8");
      for (const re of FORBIDDEN) if (re.test(text)) offenders.push(`${relative(ROOT, file)}: ${re}`);
    }
    expect(offenders).toEqual([]);
  });

  it("never puts a scan value into an href or a src, anywhere in src/", () => {
    for (const file of walk(join(ROOT, "src"))) {
      const rel = relative(ROOT, file);
      const attrs = [...readFileSync(file, "utf8").matchAll(/\b(href|src|xlink:href|action|formaction|style):\s*([^,}]+)/g)];
      if (!LINK_FILES.has(rel)) expect(attrs, rel).toEqual([]);
      for (const m of attrs) expect(m[2]!.trim(), rel).toMatch(/^(wordmarkLight|wordmarkDark|url|image|f\.url|links\.source|mailto)$/);
    }
  });
});
