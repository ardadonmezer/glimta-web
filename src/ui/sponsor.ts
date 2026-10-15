/**
 * The sponsor slot (docs/DECISIONS.md, D9): one block in the footer, from a
 * JSON file in the repository, images from this origin only, labelled
 * "Sponsor", never in the printed page. With no sponsor active on the
 * viewer's date, a Glimta block takes its place.
 */
import config from "../../sponsors.json";
import { t } from "../i18n";
import { h } from "./dom";

export interface Sponsor {
  image: string;
  url: string;
  label: string;
  start: string;
  end: string;
}

export interface SponsorConfig {
  sponsors: Sponsor[];
  fallback: { image: string; url: string; label: string; text: string };
}

/** Same-origin image path (no protocol-relative `//`) and an https link. */
export function wellFormed(s: { image: string; url: string }): boolean {
  return /^\/(?!\/)/.test(s.image) && /^https:\/\//.test(s.url);
}

/** The first well-formed sponsor whose inclusive date window contains `today` (YYYY-MM-DD). */
export function activeSponsor(sponsors: Sponsor[], today: string): Sponsor | undefined {
  return sponsors.find((s) => s.start <= today && today <= s.end && wellFormed(s));
}

function isoToday(): string {
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function sponsorBlock(cfg: SponsorConfig = config as SponsorConfig): HTMLElement {
  const sponsor = activeSponsor(cfg.sponsors, isoToday());
  const link = (url: string, label: string, image: string): HTMLAnchorElement =>
    h(
      "a",
      { href: url, rel: "sponsored noopener noreferrer", target: "_blank", class: "sponsor-link" },
      h("img", { src: image, alt: label, class: "sponsor-image", width: "62", height: "24" }),
    );
  if (sponsor) {
    return h(
      "aside",
      { class: "sponsor no-print", "aria-label": t("sponsor.label") },
      h("p", { class: "sponsor-label" }, t("sponsor.label")),
      link(sponsor.url, sponsor.label, sponsor.image),
    );
  }
  const f = cfg.fallback;
  if (!wellFormed(f)) return h("aside", { class: "sponsor no-print", hidden: true });
  return h(
    "aside",
    { class: "sponsor sponsor-fallback no-print", "aria-label": t("sponsor.fallback_label") },
    h("p", { class: "sponsor-label" }, t("sponsor.fallback_label")),
    link(f.url, f.label, f.image),
    h("p", { class: "sponsor-text" }, f.text),
    h("a", { href: f.url, rel: "sponsored noopener noreferrer", target: "_blank", class: "sponsor-button" }, t("app.get_glimta")),
  );
}
