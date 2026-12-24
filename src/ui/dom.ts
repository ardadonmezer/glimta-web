/**
 * The only way this code builds DOM. Children are nodes or strings, and a
 * string always becomes a text node: nothing read from a scan file can be
 * parsed as markup (docs/DECISIONS.md, D8). No property that parses HTML is
 * used anywhere in src/, and a unit test keeps it that way. Control and bidi
 * characters are written in their visible form here (control.ts, D66).
 */
import { neutral } from "./control";

type Attrs = Record<string, string | number | boolean | undefined>;
type Child = Node | string | number | null | undefined | false;

/** Attributes a person reads or hears. The others (data-bssid) carry the value as written, for matching. */
const SPOKEN = new Set(["title", "aria-label", "alt"]);
/** Attribute names that could turn a string into code or a request; never set through here. */
const REFUSED = new Set(["style", "srcdoc", "formaction", "action", "xlink:href"]);

function fill(node: Element, attrs: Attrs | undefined, children: Child[]): void {
  if (attrs) {
    for (const [name, value] of Object.entries(attrs)) {
      if (value === undefined || value === false) continue;
      if (REFUSED.has(name) || name.startsWith("on")) throw new Error(`refused attribute: ${name}`);
      node.setAttribute(name, value === true ? "" : SPOKEN.has(name) ? neutral(String(value)) : String(value));
    }
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === "string" || typeof child === "number" ? document.createTextNode(neutral(String(child))) : child);
  }
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  fill(node, attrs, children);
  return node;
}

const SVG_NS = "http://www.w3.org/2000/svg";

export function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs?: Attrs, ...children: Child[]): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  fill(node, attrs, children);
  return node;
}

export function clear(node: Element): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}
