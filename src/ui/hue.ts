/**
 * The shared spectrum colour rule (design tokens revision 2,
 * `literal_colours.spectrum_bssid_hue`; docs/DECISIONS.md, D26). A colour
 * identifies a BSSID; it never says anything about the signal. In a masked
 * report the rule is applied to the token instead of the address (D78).
 */
import { tokenNumber, type Masker } from "../mask";

/** SHA-1 of a UTF-8 string, as lower-case hex. Synchronous: the render is. */
export function sha1Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLength = bytes.length * 8;
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLength / 2 ** 32));
  view.setUint32(padded.length - 4, bitLength >>> 0);
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);
  const rotl = (x: number, n: number): number => (x << n) | (x >>> (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + 4 * i);
    for (let i = 16; i < 80; i++) w[i] = rotl(w[i - 3]! ^ w[i - 8]! ^ w[i - 14]! ^ w[i - 16]!, 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      const [f, k] = i < 20 ? [(b & c) | (~b & d), 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6];
      const temp = (rotl(a, 5) + f + e + k + w[i]!) >>> 0;
      e = d;
      d = c;
      c = rotl(b, 30) >>> 0;
      b = a;
      a = temp;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }
  return [h0, h1, h2, h3, h4].map((x) => x.toString(16).padStart(8, "0")).join("");
}

/** `hue = int(sha1(utf8(bssid)).hexdigest()[0:4], 16) mod 360`, on the BSSID exactly as given. */
export function bssidHue(bssid: string): number {
  return parseInt(sha1Hex(bssid).slice(0, 4), 16) % 360;
}

/**
 * The BSSID as the rule wants it: lower case with colons (3.2). The reader
 * already gives it so (D70); an address from anywhere else is brought to it.
 */
export function normalBssid(bssid: string): string {
  const digits = bssid.replace(/[:-]/g, "").toLowerCase();
  return /^[0-9a-f]{12}$/.test(digits) ? digits.match(/../g)!.join(":") : bssid;
}

/** What a network's colour and its place in an overlap group follow: its address, or its token when masked (D78). */
export interface ColourRule {
  hue(bssid: string): number;
  compare(a: string, b: string): number;
}

const byAddress: ColourRule = {
  hue: (bssid) => bssidHue(normalBssid(bssid)),
  compare: (a, b) => (a < b ? -1 : a > b ? 1 : 0),
};

export function colourRule(masker: Masker): ColourRule {
  if (!masker.masked) return byAddress;
  return {
    hue: (bssid) => bssidHue(masker.ap(bssid)),
    compare: (a, b) => tokenNumber(masker.ap(a)) - tokenNumber(masker.ap(b)),
  };
}

export interface Spread {
  hue: number;
  /** Set for members of an overlap group: [u, u*(n-1)] with offset u*i, u = 9. */
  dash: { array: string; offset: number } | undefined;
}

/** One drawn bell: its edges in MHz and its signal. Stems are never spread. */
export interface BellKey {
  id: number;
  bssid: string;
  low: number;
  high: number;
  signal: number;
}

/**
 * The overlap spread, per band panel: bells with exactly equal (low edge,
 * high edge, signal) form a group; members in the order of `rule` (ordinal BSSID order) take
 * `base + i * (360 div n)` from the first member's own hue, and a dash. No
 * chaining; partial overlap or touching edges is not a group.
 */
export function spreadBells(bells: BellKey[], rule: ColourRule = byAddress): Map<number, Spread> {
  const out = new Map<number, Spread>();
  const groups = new Map<string, BellKey[]>();
  for (const b of bells) {
    const key = `${b.low}|${b.high}|${b.signal}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(b);
  }
  const U = 9;
  for (const members of groups.values()) {
    if (members.length === 1) {
      const b = members[0]!;
      out.set(b.id, { hue: rule.hue(b.bssid), dash: undefined });
      continue;
    }
    const sorted = [...members].sort((a, b) => rule.compare(a.bssid, b.bssid));
    const n = sorted.length;
    const base = rule.hue(sorted[0]!.bssid);
    const step = Math.floor(360 / n);
    sorted.forEach((b, i) => out.set(b.id, { hue: (base + i * step) % 360, dash: { array: `${U} ${U * (n - 1)}`, offset: U * i } }));
  }
  return out;
}

/** The token colours as SVG presentation values (attributes, so the CSP stays as it is). */
export const hueColours = {
  bellFill: (h: number) => `hsl(${h}, 70%, 55%)`,
  bellFillOpacity: (overlapped: boolean) => (overlapped ? "0.06" : "0.13"),
  bellStroke: (h: number, print: boolean) => (print ? `hsl(${h}, 75%, 38%)` : `hsl(${h}, 75%, 66%)`),
  stemRing: (h: number, print: boolean) => (print ? `hsl(${h}, 70%, 38%)` : `hsl(${h}, 70%, 66%)`),
  swatch: (h: number, print: boolean) => (print ? `hsl(${h}, 70%, 38%)` : `hsl(${h}, 70%, 62%)`),
};
