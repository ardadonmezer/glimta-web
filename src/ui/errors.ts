/** Why a file was refused, in words, and its problem list (docs/DECISIONS.md, D81). */
import { t } from "../i18n";
import { MAX_DEPTH, MAX_NETWORKS, MAX_PROBLEMS, MAX_SCANS, MAX_TOTAL_NETWORKS, cut } from "../reader/limits";
import { MAX_FILE_BYTES } from "../reader/read";
import type { ReadError } from "../reader/types";
import { h } from "./dom";

/** The input limit in the unit the page names it in. */
export const MAX_MB = Math.round(MAX_FILE_BYTES / 1024 / 1024);
/** An entry name of a zip may be any length; a valid one has at most 100 characters. */
const MAX_FOUND_CHARS = 120;

/** Codes whose words depend on the reason. */
const WITH_REASON: readonly string[] = ["zip", "files", "other_kind", "unread"];

export function errorText(error: ReadError): string {
  const key = WITH_REASON.includes(error.code) ? `error.${error.code}.${error.reason}` : error.code === "bundle_version" && error.version !== undefined ? "error.bundle_version_newer" : `error.${error.code}`;
  return t(key, { version: error.version ?? "", found: cut(error.found ?? "", MAX_FOUND_CHARS), minimum: 3, current: 3, bundle: 1, mb: MAX_MB, networks: MAX_NETWORKS, scans: MAX_SCANS, depth: MAX_DEPTH, entries: MAX_TOTAL_NETWORKS });
}

/** The first `room` problems as list items, then how many are left out. */
export function problemItems(error: ReadError, room = MAX_PROBLEMS): { items: HTMLElement[]; shown: number } {
  const lines = (error.problems ?? []).slice(0, Math.max(0, room));
  const more = (error.problemCount ?? error.problems?.length ?? 0) - lines.length;
  const items = lines.map((p) => h("li", {}, p));
  if (more > 0) items.push(h("li", {}, t("error.more_problems", { count: more })));
  return { items, shown: lines.length };
}
