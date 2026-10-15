/** The vendor cell's words, shared by the table and the chart tooltip. */
import { t } from "../i18n";
import type { NetworkRecord } from "../reader/types";
import { resolveVendor } from "../vendor/resolve";

export interface VendorWords {
  /** Name and qualifier together, for one-line places (tooltip). */
  text: string;
  /** The name alone. */
  name: string;
  /** "inferred" or "*", shown as its own chip beside the name; undefined when there is none. */
  qualifier: string | undefined;
  title: string | undefined;
  /** The viewer looked it up (not in the file). */
  lookedUp: boolean;
}

export function vendorWords(n: NetworkRecord): VendorWords {
  const vendor = resolveVendor(n);
  switch (vendor.kind) {
    case "name": {
      if (!vendor.fromFile) return { text: `${vendor.name} *`, name: vendor.name, qualifier: "*", title: t("vendor.basis.viewer"), lookedUp: true };
      if (!vendor.basis.recognised) return { text: vendor.name, name: vendor.name, qualifier: undefined, title: t("value.unknown_source"), lookedUp: false };
      if (vendor.basis.code === "inferred-from-bssid") return { text: `${vendor.name} (${t("vendor.inferred")})`, name: vendor.name, qualifier: t("vendor.inferred"), title: t("vendor.basis.inferred"), lookedUp: false };
      return { text: vendor.name, name: vendor.name, qualifier: undefined, title: t("vendor.basis.oui"), lookedUp: false };
    }
    case "local":
      return { text: t("vendor.local"), name: t("vendor.local"), qualifier: undefined, title: undefined, lookedUp: false };
    case "unknown":
      return { text: t("value.unknown"), name: t("value.unknown"), qualifier: undefined, title: undefined, lookedUp: false };
  }
}
