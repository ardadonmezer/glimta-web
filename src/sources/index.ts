import { dropboxSource } from "./dropbox";
import { driveEnabled, driveSource } from "./gdrive";
import { localSource } from "./local";
import type { FileSource } from "./types";

/** The sources the page offers, in button order. A new provider is one more entry. */
export const sources: FileSource[] = [localSource, dropboxSource, driveSource];

/** The sources shown on this page load: Google Drive only behind its flag (D50). */
export function activeSources(search = location.search): FileSource[] {
  return sources.filter((source) => source.id !== "gdrive" || driveEnabled(search));
}
