/** The Windows app's own samples (fixtures/handoff/windows/, docs/DECISIONS.md, D73). */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..", "fixtures");
export const WINDOWS_MULTI_LINK = "handoff/windows/a-scan-multi-link/glimta-20300301-090008.json";
export const WINDOWS_SINGLE_LINK = "handoff/windows/e-scan-single-link/glimta-20300301-090008.json";
const FOLDER = "handoff/windows/c-snapshot-multi-link/2030-03-01_09-00-05";
export const WINDOWS_SNAPSHOT_META = `${FOLDER}/snapshot-meta.json`;

const json = (name: string): Record<string, unknown> => JSON.parse(readFileSync(resolve(ROOT, name), "utf8")) as Record<string, unknown>;

/**
 * ASSEMBLED HERE: a section 7 bundle made from the scans of the Windows
 * snapshot folder. The Windows app does not write a bundle, and the viewer
 * does not open its folder. The scans are the app's own, unchanged and in the
 * order of their names; the site's name is made up, as the folder has its id only.
 */
export function assembledWindowsBundle(): Record<string, unknown> {
  const meta = json(WINDOWS_SNAPSHOT_META);
  return {
    kind: "snapshot",
    bundle_version: 1,
    source_platform: meta["source_platform"],
    meta: {
      site: { id: meta["site_id"], name: "Assembled site" },
      area: { id: meta["area_id"], name: meta["area_name"] },
      started_at: meta["started_at"],
      ended_at: meta["ended_at"],
      warmup_scans: meta["warmup_scans"],
    },
    scans: Array.from({ length: 11 }, (_, i) => json(`${FOLDER}/scan_${String(i).padStart(2, "0")}.json`)),
  };
}
