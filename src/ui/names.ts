/**
 * A network's name on the page (contract 3.3; tokens `ssid_display`; D26,
 * D30). The stored value is never changed: control characters are shown as
 * boxed codes, edge spaces as a faint U+2420, a masked report shows the
 * token.
 */
import { t } from "../i18n";
import type { Masker } from "../mask";
import type { NetworkRecord } from "../reader/types";
import { h } from "./dom";
import { hasControl } from "./control";
import { DASH, missingText, nameParts, namePlain } from "./format";

type Name =
  | { kind: "masked"; token: string; hidden: boolean }
  | { kind: "name"; raw: string }
  | { kind: "hex"; hex: string }
  | { kind: "hidden" }
  | { kind: "not_received" }
  | { kind: "missing"; word: string; absent: boolean };

function nameOf(n: NetworkRecord, masker: Masker): Name {
  if (masker.masked) return { kind: "masked", token: masker.network(n)!, hidden: n.hidden };
  if (n.hidden) return { kind: "hidden" };
  if (n.ssid.kind === "value") return { kind: "name", raw: n.ssid.value };
  if (n.ssidHex !== undefined) return { kind: "hex", hex: n.ssidHex };
  // 3.3: SSID element absent - "name not received" (null, not hidden, no ssid_hex).
  if (n.ssid.kind === "unread" && n.hiddenRecorded) return { kind: "not_received" };
  return { kind: "missing", word: missingText(n.ssid.kind), absent: n.ssid.kind === "not_recorded" };
}

/** The name as plain text: SVG labels, tooltips, aria labels. */
export function nameText(n: NetworkRecord, masker: Masker): string {
  const name = nameOf(n, masker);
  switch (name.kind) {
    case "masked":
      return name.token;
    case "name":
      return namePlain(name.raw);
    case "hex":
      return t("name.hex", { hex: name.hex });
    case "hidden":
      return t("value.hidden");
    case "not_received":
      return t("name.not_received");
    case "missing":
      return name.word;
  }
}

/** Whether a shown name holds characters the display rule boxes (for the notes). */
export const nameHasControl = (n: NetworkRecord): boolean => !n.hidden && n.ssid.kind === "value" && hasControl(n.ssid.value);

/** Linux 0.1.x writes iw's escape text for some names (L9-9, L9-21); it is shown as written. */
export const looksEscaped = (n: NetworkRecord): boolean => n.ssid.kind === "value" && /\\x[0-9a-f]{2}/i.test(n.ssid.value);

/** Text of a file as HTML children: boxed codes for control characters, faint edge spaces (3.3). */
export function markedText(raw: string): Array<string | HTMLElement> {
  return nameParts(raw).map((part) => {
    if (part.kind === "text") return part.text;
    if (part.kind === "code") return h("span", { class: "ctl-code" }, part.code);
    return h("span", { class: "edge-space", title: t("name.edge_space") }, "␠");
  });
}

/**
 * A longer table writes the codes in a name as text, as the charts do, and
 * gives the first 32 characters of a name, the whole name in the tooltip (D80).
 */
export const BOXED_ROWS = 1000;
const NAME_CHARS = 32;
function longTableName(raw: string): HTMLElement {
  const long = raw.length > NAME_CHARS;
  return h("span", { class: "net-name", title: long ? namePlain(raw) : undefined }, long ? `${namePlain(raw.slice(0, NAME_CHARS).replace(/[\ud800-\udbff]$/, ""))}…` : namePlain(raw));
}

/** The name as HTML: boxed codes and faint edge spaces (`boxed` false: as text, see above), a hex chip, the hidden word. */
export function nameNode(n: NetworkRecord, masker: Masker, linux010 = false, boxed = true): HTMLElement {
  const name = nameOf(n, masker);
  switch (name.kind) {
    case "masked":
      return h("span", { class: "net-name" }, name.token, name.hidden ? h("span", { class: "chip chip-hidden" }, t("value.hidden")) : null);
    case "name":
      if (!boxed) return longTableName(name.raw);
      return h("span", { class: "net-name", title: linux010 && looksEscaped(n) ? t("name.escape_text") : undefined }, ...markedText(name.raw));
    case "hex":
      return h("span", { class: "net-name" }, h("span", { class: "mono" }, name.hex), " ", h("span", { class: "chip chip-qualifier", title: t("name.hex_title") }, t("name.hex_chip")));
    case "hidden":
      return h("span", { class: "net-name hidden-name", title: linux010 ? t("name.hidden_linux010") : undefined }, t("value.hidden"));
    case "not_received":
      return h("span", { class: "net-name dim-name" }, t("name.not_received"));
    case "missing":
      // An absent name is the dense table's dash with the word as its tooltip (D25).
      return name.absent ? h("span", { class: "net-name dim-name", title: name.word }, DASH) : h("span", { class: "net-name dim-name" }, name.word);
  }
}

/** Whether the name shown is the "not recorded" dash (for the table legend). */
export const nameIsDash = (n: NetworkRecord, masker: Masker): boolean => !masker.masked && !n.hidden && n.ssidHex === undefined && n.ssid.kind === "not_recorded";
