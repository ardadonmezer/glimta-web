/**
 * The page: one state object, one render. Everything the user sees is built
 * from the typed ScanRecord through dom.ts; nothing from a file is ever
 * markup.
 */
import site from "../../site.json";
import wordmarkDark from "../assets/wordmark-on-dark.svg?inline";
import wordmarkLight from "../assets/wordmark-on-light.svg?inline";
import { t } from "../i18n";
import { createMasker, unmasked, type Masker } from "../mask";
import { MAX_FILE_BYTES, checkSize, readScan } from "../reader/read";
import { ScanReadError, type ReadError, type ScanRecord } from "../reader/types";
import { DropboxDownloadError, DropboxScriptError } from "../sources/dropbox";
import { sources } from "../sources";
import { fileInput, fromFile } from "../sources/local";
import type { FileSource, OpenedFile } from "../sources/types";
import { BANDS_IN_ORDER, bandOf, chartLayout, spectrumChart, type ChartLayout } from "./charts";
import { clear, h } from "./dom";
import { dbm, localTime } from "./format";
import { icon } from "./icons";
import { notesSection } from "./notes";
import { PRINT_BAR_WIDTH, detailsCard, distributionSection, overviewTiles } from "./overview";
import { removePageFooter, setPageFooter, setupPrint } from "./print";
import { sponsorBlock } from "./sponsor";
import { SORT_KEYS, networkTable, planColumns, sortNetworks, type SortKey } from "./table";

type BandFilter = "all" | (typeof BANDS_IN_ORDER)[number];

interface State {
  file: { name: string; size: number; origin: string } | undefined;
  record: ScanRecord | undefined;
  error: ReadError | undefined;
  masked: boolean;
  maskWanted: boolean;
  printing: boolean;
  sortKey: SortKey;
  bandFilter: BandFilter;
  busy: boolean;
}

const state: State = {
  file: undefined,
  record: undefined,
  error: undefined,
  masked: false,
  maskWanted: true,
  printing: false,
  sortKey: "signal",
  bandFilter: "all",
  busy: false,
};

let root: HTMLElement;
let statusEl: HTMLElement;
let resultsEl: HTMLElement | undefined;
let chartsEl: HTMLElement | undefined;
let lastLayout: ChartLayout | undefined;
let footerRule: number | undefined;
let masker: Masker = unmasked;

const printer = setupPrint({
  setPrinting(printing, masked) {
    state.printing = printing;
    state.masked = masked;
    renderResults();
  },
  maskWanted: () => state.maskWanted,
});

export function mount(container: HTMLElement): void {
  root = container;
  document.title = t("app.title");
  const skip = document.querySelector<HTMLAnchorElement>(".skip-link");
  if (skip) skip.textContent = t("app.skip");
  fileInput((file) => void load(file));
  render();
  // The charts are laid out for their container; re-render them when its width changes.
  if ("ResizeObserver" in window) {
    let pending: number | undefined;
    new ResizeObserver(() => {
      if (pending) cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => {
        pending = undefined;
        if (state.printing || !resultsEl) return;
        if (lastLayout && chartsEl && currentLayout().width !== lastLayout.width) renderCharts();
        renderDistributions();
        const wrap = resultsEl.querySelector<HTMLElement>(".table-wrap");
        if (wrap) wrap.classList.toggle("scrolls", wrap.scrollWidth > wrap.clientWidth + 1 && wrap.scrollLeft + wrap.clientWidth < wrap.scrollWidth - 1);
      });
    }).observe(root);
  }
}

function setStatus(text: string): void {
  statusEl.textContent = text;
}

function currentLayout(): ChartLayout {
  // The chart card's inner width: the results column minus the card's padding and border.
  const width = (resultsEl?.clientWidth ?? root.clientWidth) - 34;
  return chartLayout(width, state.printing);
}

function render(): void {
  clear(root);
  statusEl = h("p", { id: "status", class: "status", role: "status", "aria-live": "polite" });
  const header = h(
    "header",
    { class: "site-header" },
    h(
      "div",
      { class: "brand-row" },
      h("img", { src: wordmarkDark, alt: t("app.title"), class: "brand brand-dark", width: "77", height: "30" }),
      h("img", { src: wordmarkLight, alt: "", class: "brand brand-light print-only", width: "67", height: "26" }),
      h("p", { class: "tagline" }, t("app.tagline")),
    ),
    h("p", { class: "pill privacy", title: t("app.privacy_long") }, icon("lock"), h("span", {}, t("app.privacy"))),
  );
  const main = h("main", { id: "main", tabindex: "-1" });
  if (state.record) {
    main.append(toolbar());
    resultsEl = h("div", { class: "results" });
    main.append(resultsEl);
    renderResults();
  } else {
    main.append(openPanel());
    resultsEl = undefined;
    chartsEl = undefined;
  }
  main.append(statusEl);
  if (state.error) main.append(errorBox(state.error));

  const meta = h(
    "p",
    { class: "footer-meta no-print" },
    h("img", { src: wordmarkDark, alt: t("app.title"), class: "footer-logo", width: "52", height: "20" }),
    h("span", {}, t("app.licence")),
    site.sourceUrl ? h("a", { href: site.sourceUrl, rel: "noopener noreferrer", target: "_blank" }, icon("link"), " ", t("app.source")) : null,
    h("span", { class: "build" }, t("app.version", { commit: __COMMIT__.slice(0, 7) })),
  );
  const footer = h("footer", { class: "site-footer" }, sponsorBlock(), meta, h("p", { class: "print-only print-footer" }, printFooterText()));
  root.append(header, main, footer);
}

function printFooterText(): string {
  const date = state.record ? (localTime(state.record.scannedAt).date ?? state.record.scannedAt.slice(0, 10)) : "";
  return date ? `${t("print.footer")} · ${t("print.scan_date", { date })}` : t("print.footer");
}

function openPanel(): HTMLElement {
  const zone = h(
    "section",
    { class: "open no-print", "aria-labelledby": "open-heading" },
    h("div", { class: "open-art", "aria-hidden": "true" }, icon("radio")),
    h("h1", { id: "open-heading" }, t("open.heading")),
    h("p", { class: "drop-hint" }, t("open.drop")),
    h("div", { class: "source-buttons" }, ...sources.map((source) => sourceButton(source))),
    h("p", { class: "small" }, t("open.size_limit", { mb: Math.round(MAX_FILE_BYTES / 1024 / 1024) })),
  );
  zone.addEventListener("dragover", (event) => {
    event.preventDefault();
    zone.classList.add("dragging");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("dragging"));
  zone.addEventListener("drop", (event) => {
    event.preventDefault();
    zone.classList.remove("dragging");
    const file = event.dataTransfer?.files[0];
    if (file) void load(fromFile(file, "drop"));
  });
  return zone;
}

function sourceButton(source: FileSource): HTMLElement {
  // The local picker is the primary path; a third-party source is the secondary one.
  const button = h("button", { type: "button", class: source.id === "local" ? "primary" : "", "data-source": source.id }, t(source.labelKey));
  button.addEventListener("click", () => void openFrom(source));
  const wrap = h("div", { class: "source" }, button);
  if (source.noteKey) wrap.append(h("p", { class: "small" }, t(source.noteKey)));
  return wrap;
}

async function openFrom(source: FileSource): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  state.error = undefined;
  try {
    const opened = await source.open();
    if (!opened) {
      setStatus(t("status.cancelled"));
      return;
    }
    await load(opened);
  } catch (err) {
    if (err instanceof DropboxScriptError) setStatus(t("status.dropbox_script_failed"));
    else if (err instanceof DropboxDownloadError) setStatus(t("status.dropbox_download_failed", { detail: err.message }));
    else if (err instanceof ScanReadError) showError(err.error);
    else setStatus(t("status.read_failed"));
  } finally {
    state.busy = false;
  }
}

async function load(opened: OpenedFile): Promise<void> {
  state.error = undefined;
  setStatus(t(opened.origin === "dropbox" ? "status.downloading" : "status.opening", { name: opened.name }));
  try {
    checkSize(opened.size);
    const text = await opened.text();
    const record = readScan(text);
    state.record = record;
    state.file = { name: opened.name, size: opened.size, origin: opened.origin };
    state.masked = false;
    state.bandFilter = "all";
    render();
    setStatus("");
    document.getElementById("main")?.focus();
  } catch (err) {
    if (err instanceof ScanReadError) showError(err.error);
    else if (err instanceof DropboxDownloadError) setStatus(t("status.dropbox_download_failed", { detail: err.message }));
    else setStatus(t("status.read_failed"));
  }
}

function showError(error: ReadError): void {
  state.error = error;
  state.record = undefined;
  state.file = undefined;
  render();
  setStatus("");
  document.querySelector<HTMLElement>(".error")?.focus();
}

function errorBox(error: ReadError): HTMLElement {
  const params = { version: error.version ?? "", minimum: 3, current: 3, mb: Math.round(MAX_FILE_BYTES / 1024 / 1024) };
  const box = h("section", { class: "error", role: "alert", tabindex: "-1" }, h("h2", {}, t("error.title")), h("p", {}, t(`error.${error.code}`, params)));
  if (error.problems?.length) box.append(h("ul", { class: "problems" }, ...error.problems.map((p) => h("li", {}, p))));
  return box;
}

function toolbar(): HTMLElement {
  const sort = h("select", { id: "sort" }, ...SORT_KEYS.map((key) => h("option", { value: key, selected: key === state.sortKey }, t(`sort.${key}`))));
  sort.addEventListener("change", () => {
    state.sortKey = sort.value as SortKey;
    renderTable();
  });
  const band = h(
    "select",
    { id: "band-filter" },
    h("option", { value: "all", selected: state.bandFilter === "all" }, t("toolbar.band_all")),
    ...BANDS_IN_ORDER.map((b) => h("option", { value: b, selected: state.bandFilter === b }, t("unit.ghz_band", { band: b }))),
  );
  band.addEventListener("change", () => {
    state.bandFilter = band.value as BandFilter;
    renderTable();
  });
  const mask = h("input", { type: "checkbox", id: "mask", checked: state.maskWanted });
  mask.addEventListener("change", () => {
    state.maskWanted = mask.checked;
  });
  const printButton = h("button", { type: "button", class: "primary", id: "print" }, t("print.save"));
  printButton.addEventListener("click", () => printer.print());
  const another = h("button", { type: "button", id: "open-another" }, t("open.another"));
  another.addEventListener("click", () => {
    // Once the Dropbox script has run in this page it stays resident; a file
    // opened next would be read in a page that still holds third-party code.
    // A fresh page is the only clean slate (docs/DECISIONS.md, D2/D6).
    if (window.Dropbox) {
      location.reload();
      return;
    }
    state.record = undefined;
    state.file = undefined;
    state.error = undefined;
    render();
    document.querySelector<HTMLElement>("[data-source]")?.focus();
  });
  return h(
    "div",
    { class: "toolbar no-print", role: "group", "aria-label": t("toolbar.label") },
    h("label", { for: "sort", class: "field" }, h("span", {}, t("table.sort")), sort),
    h("label", { for: "band-filter", class: "field" }, h("span", {}, t("toolbar.band")), band),
    h("span", { class: "spacer" }),
    h("div", { class: "print-group" }, h("label", { for: "mask", class: "check" }, mask, " ", t("print.mask")), h("span", { class: "print-tip small" }, t("toolbar.print_tip"))),
    printButton,
    another,
  );
}

/** Highlight a table row and its chart shapes together (D18). */
function highlight(bssid: string | undefined): void {
  if (!resultsEl) return;
  for (const el of resultsEl.querySelectorAll(".hl-row")) el.classList.remove("hl-row");
  for (const el of resultsEl.querySelectorAll(".net-group.hl, .net-label.hl")) el.classList.remove("hl");
  if (!bssid) return;
  for (const el of resultsEl.querySelectorAll(`tr[data-bssid="${CSS.escape(bssid)}"]`)) el.classList.add("hl-row");
  for (const el of resultsEl.querySelectorAll(`.net-group[data-bssid="${CSS.escape(bssid)}"], .net-label[data-bssid="${CSS.escape(bssid)}"]`)) el.classList.add("hl");
}

let tableEl: HTMLElement | undefined;
let notesEl: HTMLElement | undefined;
let lookedUp = new Set<string>();
let chartNotes = { labelsOmitted: 0, notDrawn: 0 };

function renderResults(): void {
  const record = state.record;
  if (!record || !resultsEl) return;
  clear(resultsEl);
  lookedUp = new Set<string>();
  // One masker for the whole render, so a token names the same network in
  // the tiles, the charts and the table alike (mask.ts).
  masker = state.masked ? createMasker() : unmasked;

  const when = localTime(record.scannedAt);
  const date = when.date ?? record.scannedAt.slice(0, 10);
  const printHeader = h(
    "div",
    { class: "print-header print-only" },
    h("img", { src: wordmarkLight, alt: t("app.title"), class: "print-logo", width: "67", height: "26" }),
    h("div", { class: "print-title" }, h("span", { class: "print-title-main" }, t("print.title")), h("span", { class: "print-title-date" }, t("print.scan_date", { date }))),
  );
  // The footer rule carries this file's date: replaced on every render. Where
  // the engine keeps the margin box (Chromium 131+), the in-flow footer line
  // is not needed too.
  const sheet = firstSheet();
  if (footerRule !== undefined) removePageFooter(sheet, footerRule);
  footerRule = setPageFooter(sheet, `${t("print.footer")} · ${t("print.scan_date", { date })} · ${t("print.page")} `, t("print.of"));
  document.body.classList.toggle("margin-boxes", footerRule !== undefined);

  const details = detailsCard(record, { masker, masked: state.masked, file: state.file });
  overviewEl = overviewTiles(record, masker);

  chartsEl = h("section", { class: "charts", "aria-labelledby": "charts-heading" }, h("h2", { id: "charts-heading" }, t("chart.heading")));
  tableEl = h("section", { class: "card table-card", "aria-labelledby": "table-heading" });
  notesEl = h("div");
  resultsEl.append(printHeader, details, overviewEl, chartsEl, tableEl, notesEl);
  renderDistributions();
  renderCharts();
  renderTable();
}

let overviewEl: HTMLElement | undefined;
let lastBarWidth = 0;

/**
 * The distribution bars are drawn at their container's width so their text
 * is 11 px whatever the column; measured after the tiles are in the page,
 * fixed to the half-page width in print.
 */
function renderDistributions(): void {
  const record = state.record;
  if (!record || !overviewEl) return;
  let width = PRINT_BAR_WIDTH;
  if (!state.printing) {
    const existing = overviewEl.querySelector<HTMLElement>(".dist-block svg");
    const probe = existing?.parentElement?.clientWidth;
    if (probe) width = probe - 2 * 16;
    else {
      // Not laid out yet: the grid gives two columns above 48 rem, one below.
      const column = overviewEl.clientWidth || root.clientWidth - 32;
      width = (column >= 768 ? (column - 16) / 2 : column) - 2 * 16 - 2;
    }
  }
  width = Math.max(120, Math.floor(width));
  if (width === lastBarWidth && overviewEl.querySelector(".distributions")) return;
  lastBarWidth = width;
  overviewEl.querySelector(".distributions")?.remove();
  const dist = distributionSection(record, width);
  if (dist) overviewEl.append(dist);
}

function firstSheet(): CSSStyleSheet | undefined {
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      void sheet.cssRules;
      return sheet;
    } catch {
      continue;
    }
  }
  return undefined;
}

function renderCharts(): void {
  const record = state.record;
  if (!record || !chartsEl) return;
  const layout = currentLayout();
  lastLayout = layout;
  for (const el of chartsEl.querySelectorAll(".chart-card, .legend")) el.remove();
  let labelsOmitted = 0;
  let notDrawn = 0;
  for (const band of BANDS_IN_ORDER) {
    const inBand = record.networks.filter((n) => bandOf(n) === band);
    if (!inBand.length) continue;
    const result = spectrumChart(band, inBand, masker, { layout, onHighlight: highlight });
    labelsOmitted += result.labelsOmitted;
    notDrawn += result.skipped;
    const head = h(
      "figcaption",
      { class: "chart-head" },
      h("span", { class: "chart-band" }, t("chart.band_title", { band })),
      h("span", { class: "chart-count" }, inBand.length === 1 ? t("chart.band_count_one") : t("chart.band_count", { count: inBand.length })),
      result.strongest !== undefined ? h("span", { class: "chart-strongest mono" }, t("chart.band_strongest", { signal: dbm(result.strongest) })) : null,
    );
    chartsEl.append(h("figure", { class: "card chart-card" }, head, h("div", { class: "chart-box" }, result.svg)));
  }
  notDrawn += record.networks.filter((n) => bandOf(n) === undefined).length;
  const pill = (cls: string, text: string): HTMLElement => h("li", { class: `pill legend-${cls}` }, h("span", { class: `swatch swatch-${cls}`, "aria-hidden": "true" }), text);
  chartsEl.append(
    h(
      "ul",
      { class: "legend", "aria-label": t("chart.legend") },
      pill("strong", t("chart.legend_strong")),
      pill("fair", t("chart.legend_fair")),
      pill("weak", t("chart.legend_weak")),
      pill("unknown", t("chart.legend_unknown")),
      pill("marker", t("chart.legend_marker")),
      pill("connected", t("chart.legend_connected")),
    ),
  );
  chartNotes = { labelsOmitted, notDrawn };
  renderNotes();
}

function renderTable(): void {
  const record = state.record;
  if (!record || !tableEl) return;
  clear(tableEl);
  lookedUp = new Set<string>();
  const plan = planColumns(record.networks);
  const filtered = state.bandFilter === "all" ? record.networks : record.networks.filter((n) => bandOf(n) === state.bandFilter);
  const sorted = sortNetworks(filtered, state.sortKey);
  const table = networkTable(sorted, { masker, lookedUp, columns: plan.shown, total: record.networks.length });
  // The wrapper scrolls sideways on narrow screens, so it is in the tab order
  // (keyboard users can scroll it) and labelled as a region.
  const wrap = h("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-labelledby": "table-heading" }, table);
  const caption = table.querySelector("caption")?.textContent ?? "";
  tableEl.append(h("h2", { id: "table-heading" }, t("table.heading"), " ", h("span", { class: "table-count" }, caption.replace(/^[^(]*/, ""))), wrap);
  // A box that scrolls sideways says so with a fade at its edge (D19).
  const cue = (): void => {
    wrap.classList.toggle("scrolls", wrap.scrollWidth > wrap.clientWidth + 1 && wrap.scrollLeft + wrap.clientWidth < wrap.scrollWidth - 1);
  };
  wrap.addEventListener("scroll", cue, { passive: true });
  requestAnimationFrame(cue);
  for (const row of table.querySelectorAll<HTMLTableRowElement>("tbody tr[data-bssid]")) {
    row.addEventListener("mouseenter", () => highlight(row.dataset["bssid"]));
    row.addEventListener("mouseleave", () => highlight(undefined));
  }
  renderNotes(plan.hidden);
}

let hiddenColumns: ReturnType<typeof planColumns>["hidden"] = [];
function renderNotes(hidden?: ReturnType<typeof planColumns>["hidden"]): void {
  const record = state.record;
  if (!record || !notesEl) return;
  if (hidden) hiddenColumns = hidden;
  clear(notesEl);
  notesEl.append(notesSection(record, lookedUp, { hiddenColumns, labelsOmitted: chartNotes.labelsOmitted, notDrawn: chartNotes.notDrawn }));
}
