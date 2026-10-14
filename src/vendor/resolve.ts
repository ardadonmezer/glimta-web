/**
 * What to show for a network's manufacturer: the file's own claim when it
 * made one, a lookup in the vendored table when it did not, and "not a
 * vendor address" for a locally administered BSSID the viewer had to resolve
 * itself (schema/export-schema-v3.md, section 6).
 */
import type { Coded } from "../reader/enums";
import type { NetworkRecord } from "../reader/types";
import { isLocallyAdministered } from "./mac";
import { ouiVendor } from "./oui";

export type VendorView =
  /** A name. `basis` is the file's code (`fromFile`) or "oui" when the viewer looked it up. */
  | { kind: "name"; name: string; basis: Coded; fromFile: boolean }
  /** Looked up (by the writer or the viewer) and not in the registry. */
  | { kind: "unknown"; fromFile: boolean }
  /** Locally administered, and the file borrowed nothing for it. */
  | { kind: "local" };

export function resolveVendor(network: NetworkRecord, lookup?: Map<string, string>): VendorView {
  if (network.vendor.kind === "value") {
    const basis: Coded =
      network.vendorBasis.kind === "value" ? network.vendorBasis.value : { code: "", recognised: false };
    return { kind: "name", name: network.vendor.value, basis, fromFile: true };
  }
  if (network.vendor.kind === "unknown") return { kind: "unknown", fromFile: true };
  // Absent, not available or not applicable: the viewer resolves it.
  if (isLocallyAdministered(network.bssid)) return { kind: "local" };
  const name = ouiVendor(network.bssid, lookup);
  if (name === undefined) return { kind: "unknown", fromFile: false };
  return { kind: "name", name, basis: { code: "oui", recognised: true }, fromFile: false };
}
