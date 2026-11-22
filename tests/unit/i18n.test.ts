import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../src/i18n/en.json";
import { t } from "../../src/i18n";
import { ROOT } from "./helpers";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith(".ts") ? [path] : [];
  });
}

const sources = walk(join(ROOT, "src")).map((p) => readFileSync(p, "utf8")).join("\n");
// Every string literal shaped like a key: t("a.b"), labelKey: "a.b", a ternary of two keys.
const namespaces = new Set(Object.keys(en).map((k) => k.split(".")[0]!));
const literalKeys = [...sources.matchAll(/"([a-z]+\.[a-z0-9_.]+)"/g)].map((m) => m[1]!).filter((k) => namespaces.has(k.split(".")[0]!));
// Keys built at runtime from a closed set: the prefix is in the code, the rest here.
const dynamicPrefixes = ["value.", "sort.", "error.", "table.", "consistency.", "security.", "snapshot.col_", "source.", "vendor.none.", "error.zip."];

describe("the locale file", () => {
  it("has every key the code asks for", () => {
    const missing = literalKeys.filter((k) => !(k in en));
    expect(missing).toEqual([]);
  });

  it("has no key the code never shows", () => {
    const unused = Object.keys(en).filter((k) => !literalKeys.includes(k) && !dynamicPrefixes.some((p) => k.startsWith(p)));
    expect(unused).toEqual([]);
  });

  it("fills placeholders and renders a missing key as itself", () => {
    expect(t("unit.mhz", { value: 80 })).toBe("80 MHz");
    expect(t("no.such.key")).toBe("no.such.key");
    expect(t("app.privacy_long")).toBe("Your file is not sent to Glimta servers; it is read in your browser only.");
  });
});
