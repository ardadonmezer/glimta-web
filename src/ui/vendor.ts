/** The vendor cell's words, shared by the table and the chart tooltip (contract 5.5; D24, D25). */
import { t } from "../i18n";
import type { VendorView } from "../vendor/resolve";
import { DASH, missingText } from "./format";

export interface VendorWords {
  /** The name, or the word / dash for none. */
  text: string;
  /** Whether `text` is a name. */
  named: boolean;
  /** Chips beside the name: "from address", "inferred". */
  qualifiers: string[];
  title: string | undefined;
  /** The viewer derived it (the file carried no vendor). */
  derived: boolean;
}

export function vendorWords(view: VendorView): VendorWords {
  switch (view.kind) {
    case "file": {
      const basis = view.basis;
      if (basis && !basis.recognised) return { text: view.name, named: true, qualifiers: [], title: t("vendor.basis_unknown_code", { code: basis.code }), derived: false };
      if (basis?.code === "inferred-from-bssid") return { text: view.name, named: true, qualifiers: [t("vendor.inferred")], title: t("vendor.basis.inferred"), derived: false };
      if (!basis) return { text: view.name, named: true, qualifiers: [], title: t("vendor.basis_not_recorded"), derived: false };
      return { text: view.name, named: true, qualifiers: [], title: t("vendor.basis.oui"), derived: false };
    }
    case "file_listed":
      return { text: missingText(view.state), named: false, qualifiers: [], title: undefined, derived: false };
    case "file_unread":
      return { text: missingText("unread"), named: false, qualifiers: [], title: view.basis?.code === "unknown" ? t("vendor.basis.unknown") : undefined, derived: false };
    case "file_unusable":
      return { text: missingText("unusable"), named: false, qualifiers: [], title: undefined, derived: false };
    case "derived":
      return {
        text: view.name,
        named: true,
        qualifiers: view.inferred ? [t("vendor.from_address"), t("vendor.inferred")] : [t("vendor.from_address")],
        title: view.inferred ? t("vendor.derived_inferred") : t("vendor.derived"),
        derived: true,
      };
    case "derived_none":
      return { text: DASH, named: false, qualifiers: [], title: `${missingText("not_recorded")}; ${t(`vendor.none.${view.reason}`)}`, derived: true };
  }
}

/** One line for a tooltip. */
export function vendorLine(view: VendorView): string {
  const w = vendorWords(view);
  if (!w.named) return w.derived ? t(`vendor.none.${(view as Extract<VendorView, { kind: "derived_none" }>).reason}`) : w.text;
  return w.qualifiers.length ? `${w.text} (${w.qualifiers.join(", ")})` : w.text;
}
