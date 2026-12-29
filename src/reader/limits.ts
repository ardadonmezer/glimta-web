/** What a file may hold (docs/DECISIONS.md, D80, D81). The byte limits are in read.ts and zip.ts. */
export const MAX_NETWORKS = 5000;
export const MAX_SCANS = 512;
/** Network entries of all scans of a snapshot together. */
export const MAX_TOTAL_NETWORKS = 50_000;
export const MAX_STAMP_CHARS = 64;
export const MAX_TEXT_CHARS = 256;
/** The name of a site or an area, the free text of a snapshot's meta. */
export const MAX_NAME_CHARS = 1000;
/** Entries kept of a list of codes or field names. */
export const MAX_LIST = 64;
/** Unknown fields or codes a note names, and the length each is cut at. */
export const MAX_NOTED = 20;
export const MAX_NOTED_CHARS = 64;
export const MAX_PROBLEMS = 50;
export const MAX_PROBLEM_CHARS = 200;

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
