/**
 * The sponsor slot (docs/DECISIONS.md, D9): one block in the footer, from a
 * JSON file in the repository, images from this origin only, labelled
 * "Sponsor", never in the printed page. With no sponsor active on the
 * viewer's date, Glimta's own bar takes its place. That bar is not an
 * advertisement and carries no sponsor name or rel; a real sponsor always
 * keeps both, so a visitor's ad blocker can still hide it (D69).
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

export function sponsorBlock(cfg: SponsorConfig = config as SponsorConfig, today: string = isoToday()): HTMLElement {
  const sponsor = activeSponsor(cfg.sponsors, today);
  if (sponsor) {
    const { url, label, image } = sponsor;
    return h(
      "aside",
      { class: "sponsor no-print", "aria-label": t("sponsor.label") },
      h("p", { class: "sponsor-label" }, t("sponsor.label")),
      h(
        "a",
        { href: url, rel: "sponsored noopener noreferrer", target: "_blank", class: "sponsor-link" },
        h("img", { src: image, alt: label, class: "sponsor-image", width: "62", height: "24" }),
      ),
    );
  }
  return glimtaBar(cfg.fallback);
}

/** Glimta's own bar: logo, sentence, button. Neutral names on purpose (D69). */
function glimtaBar({ url, label, image, text }: SponsorConfig["fallback"]): HTMLElement {
  if (!wellFormed({ url, image })) return h("aside", { class: "glimta-bar no-print", hidden: true });
  const rel = "noopener noreferrer";
  return h(
    "aside",
    { class: "glimta-bar no-print", "aria-label": label },
    h("a", { href: url, rel, target: "_blank", class: "glimta-bar-logo" }, h("img", { src: image, alt: label, width: "62", height: "24" })),
    h("p", { class: "glimta-bar-text" }, text),
    h("a", { href: url, rel, target: "_blank", class: "glimta-bar-button" }, t("app.get_glimta")),
  );
}
