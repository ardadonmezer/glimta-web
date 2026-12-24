/**
 * Small inline icons, 16 x 16, stroked in the current colour, built with
 * dom.ts like everything else. Decorative: every icon is aria-hidden and the
 * text beside it carries the meaning.
 */
import { s } from "./dom";

const PATHS = {
  lock: ["M4 7V5a4 4 0 0 1 8 0v2", "M3 7h10v7H3z"],
  clock: ["M8 2a6 6 0 1 1 0 12A6 6 0 0 1 8 2z", "M8 5v3l2 1.5"],
  file: ["M4 2h5l3 3v9H4z", "M9 2v3h3"],
  chip: ["M5 5h6v6H5z", "M8 2v3M8 11v3M2 8h3M11 8h3M5 2v3M11 2v3M5 11v3M11 11v3"],
  radio: ["M8 14V8", "M5 5a4 4 0 0 0 0 6", "M11 5a4 4 0 0 1 0 6", "M3 3a7 7 0 0 0 0 10", "M13 3a7 7 0 0 1 0 10"],
  tag: ["M2 2h6l6 6-6 6-6-6z", "M5 5h.01"],
  hash: ["M6 2 4 14M12 2l-2 12M2 6h12M2 10h12"],
  layers: ["M8 2 2 5l6 3 6-3z", "M2 8l6 3 6-3", "M2 11l6 3 6-3"],
  size: ["M2 12V4h12v8z", "M5 4v8M11 4v8"],
  link: ["M6 10 10 6", "M7 4l1-1a3 3 0 0 1 4 4l-1 1", "M9 12l-1 1a3 3 0 0 1-4-4l1-1"],
  device: ["M2 3h12v8H2z", "M6 14h4M8 11v3"],
  folder: ["M2 4h4l1.5 2H14v7H2z"],
  cloud: ["M4.5 12.5a2.75 2.75 0 0 1-.3-5.5 4 4 0 0 1 7.7.8 2.4 2.4 0 0 1-.4 4.7z"],
  play: ["M5 3l8 5-8 5z"],
  signal: ["M3 12h2V9H3z", "M7 12h2V6H7z", "M11 12h2V3h-2z"],
};

export type IconName = keyof typeof PATHS;

export function icon(name: IconName): SVGSVGElement {
  const svg = s("svg", { viewBox: "0 0 16 16", class: `icon icon-${name}`, "aria-hidden": "true", focusable: "false" });
  for (const d of PATHS[name]) svg.append(s("path", { d }));
  return svg;
}
