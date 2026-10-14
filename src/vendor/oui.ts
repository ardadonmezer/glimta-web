/**
 * Manufacturer lookup from the vendored IEEE table (schema/oui.tsv). The
 * table is inlined into the bundle rather than fetched: no request after
 * page load, nothing to allow in the CSP (docs/DECISIONS.md, D2).
 */
import table from "../../schema/oui.tsv?raw";

/** Prefix lengths in hex digits, most specific first: 36, 28, 24 bits. */
const PREFIX_HEXLEN = [9, 7, 6] as const;
const MULTI_OWNER_JOIN = " / ";

/** Parse the TSV into prefix -> name. Multi-owner prefixes join in file order. */
export function parseOuiTable(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split("\n")) {
    if (!line) continue;
    const tab1 = line.indexOf("\t");
    const tab2 = line.indexOf("\t", tab1 + 1);
    if (tab1 < 0 || tab2 < 0) continue;
    const prefix = line.slice(0, tab1);
    const name = line.slice(tab2 + 1);
    const existing = out.get(prefix);
    out.set(prefix, existing === undefined ? name : existing + MULTI_OWNER_JOIN + name);
  }
  return out;
}

let cached: Map<string, string> | undefined;

/** The bundled table, parsed once on first use. */
export function ouiTable(): Map<string, string> {
  if (!cached) cached = parseOuiTable(table);
  return cached;
}

/** The registered organisation for a BSSID's prefix, or undefined. Longest prefix wins. */
export function ouiVendor(bssid: string, lookup: Map<string, string> = ouiTable()): string | undefined {
  const digits = bssid.replace(/[:-]/g, "").toUpperCase();
  if (!/^[0-9A-F]{12}$/.test(digits)) return undefined;
  for (const len of PREFIX_HEXLEN) {
    const name = lookup.get(digits.slice(0, len));
    if (name !== undefined) return name;
  }
  return undefined;
}
