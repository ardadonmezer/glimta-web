/**
 * The characters a page never prints raw (contract 3.3; tokens
 * `ssid_display`): Unicode Cc, the bidi controls, the line and paragraph
 * separators, the direction marks and the Arabic letter mark. dom.ts passes
 * every string through `neutral`, so no text of a file can reach the page
 * around it (D66).
 */
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u2028\u2029\u200e\u200f\u061c]/u;
const CONTROL_ALL_RE = new RegExp(CONTROL_RE.source, "gu");

export const hasControl = (text: string): boolean => CONTROL_RE.test(text);
export const codePoint = (ch: string): string => `U+${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;
/** The plain visible form: `<U+202E>`. */
export const neutral = (text: string): string => text.replace(CONTROL_ALL_RE, (ch) => `<${codePoint(ch)}>`);
