/**
 * Security, derived when reading (contract 5.3, 5.3a, 5.3c; D23). Nothing
 * here changes what the file says: the label is shown as written; this module
 * explains a null label and judges the user's own network for consistency.
 */
import type { NetworkRecord, ScanRecord } from "./types";

/** 5.3c: the derived consistency of the user's own network. */
export type Consistency =
  | { result: "consistent"; group: NetworkRecord[]; own: NetworkRecord }
  /** `differing`: the 6 GHz BSSes step 2 leaves out. */
  | { result: "expected_6ghz"; group: NetworkRecord[]; own: NetworkRecord; differing: NetworkRecord[] }
  | { result: "inconsistent"; group: NetworkRecord[]; own: NetworkRecord; common: string | null; differing: NetworkRecord[] }
  | { result: "unknown"; reason: "own_network_hidden" | "no_own_network" };

/** A BSS's label as 5.3c compares it: the string, or null (a label of its own). */
const labelOf = (n: NetworkRecord): string | null => (n.security.kind === "value" ? n.security.value.code : null);
/** A null band is never 6 (5.3c). */
const isSix = (n: NetworkRecord): boolean => n.band.kind === "value" && n.band.value.code === "6";

/**
 * 5.3c: the group is every BSS whose SSID equals the SSID of the connected
 * BSS (the first `associated: true` in record order; MLO links share it).
 */
export function securityConsistency(record: ScanRecord): Consistency {
  const own = record.networks.find((n) => n.associated.kind === "value" && n.associated.value);
  if (!own) return { result: "unknown", reason: "no_own_network" };
  if (own.hidden || own.ssid.kind !== "value") return { result: "unknown", reason: "own_network_hidden" };
  const ssid = own.ssid.value;
  const group = record.networks.filter((n) => !n.hidden && n.ssid.kind === "value" && n.ssid.value === ssid);
  const distinct = (list: NetworkRecord[]): Set<string | null> => new Set(list.map(labelOf));
  // 1. One distinct label -> consistent (a single BSS too).
  if (distinct(group).size === 1) return { result: "consistent", group, own };
  // 2. Drop 6 GHz BSSes labelled WPA3 or OWE; exactly one distinct label left -> expected_6ghz.
  const rest = group.filter((n) => !(isSix(n) && (labelOf(n) === "WPA3" || labelOf(n) === "OWE")));
  if (rest.length && distinct(rest).size === 1) return { result: "expected_6ghz", group, own, differing: group.filter((n) => !rest.includes(n)) };
  // 3. Otherwise inconsistent; the common label is the most frequent, ties to the first in record order.
  const counts = new Map<string | null, number>();
  for (const n of group) counts.set(labelOf(n), (counts.get(labelOf(n)) ?? 0) + 1);
  let common: string | null = labelOf(group[0]!);
  for (const n of group) if ((counts.get(labelOf(n)) ?? 0) > (counts.get(common) ?? 0)) common = labelOf(n);
  return { result: "inconsistent", group, own, common, differing: group.filter((n) => labelOf(n) !== common) };
}

/**
 * 5.3 / 5.3a: why an encrypted BSS has no label, from what the file says.
 * "no_rsn": no RSN element (`akm_suites` is []) - the Privacy bit without RSN
 * or WPA; "akm": an RSN AKM set none of PSK / SAE / OWE / 802.1X falls in;
 * undefined when the file does not say (no group S fields).
 */
export function nullLabelReason(n: NetworkRecord): "no_rsn" | "akm" | undefined {
  if (n.akmSuites.kind !== "value") return undefined;
  return n.akmSuites.value.length ? "akm" : "no_rsn";
}
