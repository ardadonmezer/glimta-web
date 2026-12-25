/**
 * The manufacturer behind a BSSID (contract 5.5; docs/DECISIONS.md, D24). A
 * vendor written in the file is shown as written, with its basis. A file
 * that carries no vendor (Android omits it, section 8) gets the viewer's own
 * lookup, done for the whole record at once because a locally administered
 * BSSID borrows its name from the global BSSIDs of the same scan.
 */
import type { Coded } from "../reader/enums";
import type { NetworkRecord, ScanRecord } from "../reader/types";
import { isLocallyAdministered, macOctets } from "./mac";
import { ouiVendor } from "./oui";

export type VendorView =
  /** The file names a vendor; `basis` is its vendor_basis as written (if any). */
  | { kind: "file"; name: string; basis: Coded | undefined }
  /** The file lists vendor as not available / not applicable: its claim stands, nothing is derived. */
  | { kind: "file_listed"; state: "not_available" | "not_applicable" }
  /** The file writes vendor: null; its basis (usually "unknown") says why. */
  | { kind: "file_unread"; basis: Coded | undefined }
  /** The file's vendor is of the wrong type: unknown, and nothing is derived in its place (D70). */
  | { kind: "file_unusable" }
  /** Derived by this viewer from the address (5.5); `inferred` when borrowed from a global sibling. */
  | { kind: "derived"; name: string; inferred: boolean }
  /** Derived, no name: no registry entry, a locally administered address with no single sibling name, or not an address. */
  | { kind: "derived_none"; reason: "no_entry" | "local_no_sibling" | "not_an_address" };

/** Section 5.5's sibling key for a locally administered BSSID: octet 4, octet 5, octet 6 & 0xF0. */
export function siblingKey(octets: number[]): string {
  return `${octets[3]}:${octets[4]}:${(octets[5] ?? 0) & 0xf0}`;
}

/**
 * The viewer's own 5.5 lookup over one scan, for every BSS. Exported for the
 * golden test, which runs it on Linux files and compares it with what the
 * Linux writer put in the file.
 */
export function deriveVendors(networks: NetworkRecord[], lookup?: Map<string, string>): Map<NetworkRecord, VendorView> {
  const out = new Map<NetworkRecord, VendorView>();
  // Names of the global BSSIDs, by sibling key.
  const byKey = new Map<string, Set<string>>();
  const globalName = new Map<NetworkRecord, string | undefined>();
  for (const n of networks) {
    const octets = macOctets(n.bssid);
    if (!octets || isLocallyAdministered(n.bssid)) continue;
    const name = ouiVendor(n.bssid, lookup);
    globalName.set(n, name);
    if (name === undefined) continue;
    const key = siblingKey(octets);
    if (!byKey.has(key)) byKey.set(key, new Set());
    byKey.get(key)!.add(name);
  }
  for (const n of networks) {
    const octets = macOctets(n.bssid);
    if (!octets) {
      out.set(n, { kind: "derived_none", reason: "not_an_address" });
    } else if (!isLocallyAdministered(n.bssid)) {
      const name = globalName.get(n);
      out.set(n, name === undefined ? { kind: "derived_none", reason: "no_entry" } : { kind: "derived", name, inferred: false });
    } else {
      // Its own prefix is never looked up; exactly one distinct sibling name, or none.
      const names = byKey.get(siblingKey(octets));
      out.set(n, names?.size === 1 ? { kind: "derived", name: [...names][0]!, inferred: true } : { kind: "derived_none", reason: "local_no_sibling" });
    }
  }
  return out;
}

/** What the page shows for every BSS of a record: the file's claim where it made one, else the 5.5 lookup. */
export function resolveVendors(record: ScanRecord, lookup?: Map<string, string>): Map<NetworkRecord, VendorView> {
  const derived = deriveVendors(record.networks, lookup);
  const out = new Map<NetworkRecord, VendorView>();
  for (const n of record.networks) {
    const basis = n.vendorBasis.kind === "value" ? n.vendorBasis.value : undefined;
    if (n.vendor.kind === "value") out.set(n, { kind: "file", name: n.vendor.value, basis });
    else if (n.vendor.kind === "unread") out.set(n, { kind: "file_unread", basis });
    else if (n.vendor.kind === "unusable") out.set(n, { kind: "file_unusable" });
    else if (n.vendor.kind === "not_available" || n.vendor.kind === "not_applicable") out.set(n, { kind: "file_listed", state: n.vendor.kind });
    // Key absent (Android omits it, section 8): the viewer derives it by 5.5.
    else out.set(n, derived.get(n)!);
  }
  return out;
}

/** The name, if any - for places that only need the text. */
export function vendorName(view: VendorView): string | undefined {
  return view.kind === "file" || view.kind === "derived" ? view.name : undefined;
}
