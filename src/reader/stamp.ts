/** Times as the contract writes them (section 3.1). */

const STAMP_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-](\d{2}):(\d{2}))$/;

/**
 * Whether a text is a time as the contract writes it (3.1; D79): a real date
 * and time of day, with a zone. A pattern, because what `Date.parse` accepts
 * beyond it differs between engines.
 */
export function isStamp(text: string): boolean {
  const m = STAMP_RE.exec(text);
  if (!m) return false;
  const [y, mo, d, h, min, sec, zh, zm] = m.slice(1).map((v) => Number(v ?? 0)) as [number, number, number, number, number, number, number, number];
  const date = new Date(Date.UTC(2000, mo - 1, d));
  date.setUTCFullYear(y, mo - 1, d);
  return mo >= 1 && mo <= 12 && d >= 1 && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d && h <= 23 && min <= 59 && sec <= 59 && zh <= 23 && zm <= 59;
}
