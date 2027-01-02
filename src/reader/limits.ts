/** What a file may hold (docs/DECISIONS.md, D80, D81, D90). The byte limits are in read.ts and zip.ts. */
export const MAX_NETWORKS = 5000;
export const MAX_SCANS = 512;
/** Turns of a session: the bound the contract gives `planned_turns` (7b, D97). */
export const MAX_TURNS = 100_000;
/** Network entries of all scans of a snapshot together. */
export const MAX_TOTAL_NETWORKS = 50_000;
export const MAX_STAMP_CHARS = 64;
export const MAX_TEXT_CHARS = 256;
/** Levels of a JSON file, the outermost object being the first (D90). */
export const MAX_DEPTH = 64;
/** Entries kept of a list of codes or field names. */
export const MAX_LIST = 64;
/** Unknown fields or codes a note names, and the length each is cut at. */
export const MAX_NOTED = 20;
export const MAX_NOTED_CHARS = 64;
export const MAX_PROBLEMS = 50;
export const MAX_PROBLEM_CHARS = 200;

/** Whether `text` has more than `max` characters, counted in code points (7b, D90). */
export function longerThan(text: string, max: number): boolean {
  if (text.length <= max) return false;
  if (text.length > 2 * max) return true;
  return [...text].length > max;
}

/** Whether `value` is nested deeper than `max` levels; it never looks further down than that. */
export function deeperThan(value: unknown, max: number): boolean {
  if (typeof value !== "object" || value === null) return false;
  return max === 0 || Object.values(value).some((v) => deeperThan(v, max - 1));
}

/** `text`, or its first `max - 1` characters and an ellipsis. Never ends in half a character. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1).replace(/[\ud800-\udbff]$/, "") + "…";
}

/** The first problems of a file as lines, and how many there are in all. The text is only built for a line that is kept. */
export class Problems {
  readonly lines: string[] = [];
  count = 0;
  add(text: () => string): void {
    this.count += 1;
    if (this.lines.length < MAX_PROBLEMS) this.lines.push(cut(text(), MAX_PROBLEM_CHARS));
  }
  /** What a ReadError carries: the lines, and the total when some are left out. */
  get report(): { problems: string[]; problemCount?: number } {
    return { problems: this.lines, ...(this.count > this.lines.length ? { problemCount: this.count } : {}) };
  }
}
