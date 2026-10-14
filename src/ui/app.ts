/**
 * The page: one state object, one render. Everything the user sees is built
 * from the typed ScanRecord through dom.ts; nothing from a file is ever
 * markup.
 */
import wordmarkLight from "../assets/wordmark-on-light.svg?inline";
import { t } from "../i18n";
import { createMasker, unmasked } from "../mask";
import { MAX_FILE_BYTES, checkSize, readScan } from "../reader/read";
import { ScanReadError, type ReadError, type ScanRecord } from "../reader/types";
import { DropboxDownloadError, DropboxScriptError } from "../sources/dropbox";
import { sources } from "../sources";
import { fileInput, fromFile } from "../sources/local";
import type { FileSource, OpenedFile } from "../sources/types";
import { BANDS_IN_ORDER, bandOf, spectrumChart } from "./charts";
import { clear, h } from "./dom";
import { scannedAtText } from "./format";
import { notesSection } from "./notes";
import { setupPrint } from "./print";
import { sponsorBlock } from "./sponsor";
import { SORT_KEYS, networkTable, sortNetworks, type SortKey } from "./table";

interface State {
  file: { name: string; size: number; origin: string } | undefined;
  record: ScanRecord | undefined;
  error: ReadError | undefined;
  masked: boolean;
  maskWanted: boolean;
  sortKey: SortKey;
  busy: boolean;
}

const state: State = { file: undefined, record: undefined, error: undefined, masked: false, maskWanted: true, sortKey: "signal", busy: false };

let root: HTMLElement;
let statusEl: HTMLElement;
let resultsEl: HTMLElement | undefined;

const printer = setupPrint({
  setMasked(masked) {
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
}

function setStatus(text: string): void {
  statusEl.textContent = text;
}

function render(): void {
  clear(root);
  statusEl = h("p", { id: "status", class: "status", role: "status", "aria-live": "polite" });
  const header = h(
    "header",
    { class: "site-header" },
    h("img", { src: wordmarkLight, alt: t("app.title"), class: "brand", width: "140", height: "54" }),
    h("p", { class: "tagline" }, t("app.tagline")),
    h("p", { class: "privacy" }, t("app.privacy")),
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
  }
  main.append(statusEl);
  if (state.error) main.append(errorBox(state.error));
  const footer = h(
    "footer",
    { class: "site-footer" },
    sponsorBlock(),
    h("p", { class: "build no-print" }, t("app.licence"), " · ", t("app.version", { commit: __COMMIT__.slice(0, 7) })),
    h("p", { class: "print-only print-footer" }, t("print.footer")),
  );
  root.append(header, main, footer);
}

function openPanel(): HTMLElement {
  const zone = h(
    "section",
    { class: "open no-print", "aria-labelledby": "open-heading" },
    h("h1", { id: "open-heading" }, t("open.heading")),
    h("p", { class: "drop-hint" }, t("open.drop")),
    h(
      "div",
      { class: "source-buttons" },
      ...sources.map((source) => sourceButton(source)),
    ),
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
  const button = h("button", { type: "button", class: "primary", "data-source": source.id }, t(source.labelKey));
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
  const params = {
    version: error.version ?? "",
    minimum: 3,
    current: 3,
    mb: Math.round(MAX_FILE_BYTES / 1024 / 1024),
  };
  const box = h(
    "section",
    { class: "error", role: "alert", tabindex: "-1" },
    h("h2", {}, t("error.title")),
    h("p", {}, t(`error.${error.code}`, params)),
  );
  if (error.problems?.length) {
    box.append(h("ul", { class: "problems" }, ...error.problems.map((p) => h("li", {}, p))));
  }
  return box;
}

function toolbar(): HTMLElement {
  const sort = h("select", { id: "sort" }, ...SORT_KEYS.map((key) => h("option", { value: key, selected: key === state.sortKey }, t(`sort.${key}`))));
  sort.addEventListener("change", () => {
    state.sortKey = sort.value as SortKey;
    renderResults();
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
    h("label", { for: "sort" }, t("table.sort"), " ", sort),
    h("span", { class: "spacer" }),
    h("label", { for: "mask", class: "check" }, mask, " ", t("print.mask")),
    printButton,
    another,
  );
}

function renderResults(): void {
  const record = state.record;
  if (!record || !resultsEl) return;
  clear(resultsEl);
  const masker = state.masked ? createMasker() : unmasked;
  const lookedUp = new Set<string>();

  const headerRows: Array<[string, string]> = [
    [t("header.scanned_at"), scannedAtText(record.scannedAt)],
    [t("header.platform"), record.sourcePlatform.recognised ? record.sourcePlatform.code : t("header.platform_unknown", { code: record.sourcePlatform.code })],
    [
      t("header.schema"),
      record.originalSchemaVersion === record.schemaVersion
        ? String(record.schemaVersion)
        : t("header.schema_upgraded", { version: record.schemaVersion, original: record.originalSchemaVersion }),
    ],
    [t("header.interface"), record.interface.kind === "value" ? masker.text(record.interface.value) : t(`value.${record.interface.kind}`)],
    [t("header.source"), record.source.kind === "value" ? masker.text(record.source.value) : t(`value.${record.source.kind}`)],
    [t("header.networks"), String(record.networks.length)],
  ];
  // The file name can name a place; a masked report leaves it out.
  if (state.file && !state.masked) headerRows.push([t("header.file"), state.file.name]);
  const scanHeader = h(
    "section",
    { class: "scan-header", "aria-labelledby": "scan-heading" },
    h("h1", { id: "scan-heading" }, state.masked ? t("print.title") : t("header.heading")),
    h("dl", {}, ...headerRows.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
    state.masked ? h("p", { class: "masked-note" }, t("print.masked_note")) : null,
  );

  const sorted = sortNetworks(record.networks, state.sortKey);
  // The wrapper scrolls sideways on narrow screens, so it is in the tab order
  // (keyboard users can scroll it) and labelled as a region.
  const table = h("section", { class: "table-wrap", "aria-labelledby": "table-heading", tabindex: "0" }, h("h2", { id: "table-heading", class: "visually-hidden" }, t("table.heading")), networkTable(sorted, { masker, lookedUp }));

  const charts = h("section", { class: "charts", "aria-labelledby": "charts-heading" }, h("h2", { id: "charts-heading" }, t("chart.heading")));
  let skipped = 0;
  for (const band of BANDS_IN_ORDER) {
    const inBand = record.networks.filter((n) => bandOf(n) === band);
    if (!inBand.length) continue;
    const result = spectrumChart(band, inBand, masker);
    skipped += result.skipped;
    charts.append(h("figure", { class: "chart" }, h("figcaption", {}, t("chart.band_title", { band })), result.svg));
  }
  skipped += record.networks.filter((n) => bandOf(n) === undefined).length;
  charts.append(
    h(
      "ul",
      { class: "legend", "aria-label": t("chart.legend") },
      h("li", { class: "legend-strong" }, h("span", { class: "swatch swatch-strong", "aria-hidden": "true" }), t("chart.legend_strong")),
      h("li", { class: "legend-fair" }, h("span", { class: "swatch swatch-fair", "aria-hidden": "true" }), t("chart.legend_fair")),
      h("li", { class: "legend-weak" }, h("span", { class: "swatch swatch-weak", "aria-hidden": "true" }), t("chart.legend_weak")),
      h("li", { class: "legend-unknown" }, h("span", { class: "swatch swatch-unknown", "aria-hidden": "true" }), t("chart.legend_unknown")),
      h("li", { class: "legend-marker" }, h("span", { class: "swatch swatch-marker", "aria-hidden": "true" }), t("chart.legend_marker")),
    ),
  );
  if (skipped) charts.append(h("p", { class: "small" }, t("chart.not_drawn", { count: skipped })));

  resultsEl.append(scanHeader, charts, table, notesSection(record, lookedUp));
}
