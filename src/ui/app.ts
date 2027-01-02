/**
 * The page: one state object, one render. Everything the user sees is built
 * from the typed document through dom.ts; nothing from a file is ever
 * markup. A document is one scan record or a snapshot (a JSON bundle or a
 * section 7a zip) or a session (a 7b zip); the last two have an overview and
 * one view per scan.
 */
import site from "../../site.json";
import wordmarkDark from "../assets/wordmark-on-dark.svg?inline";
import wordmarkLight from "../assets/wordmark-on-light.svg?inline";
import { t } from "../i18n";
import { createMasker, tokenNumber, unmasked, type Masker } from "../mask";
import { checkSize, readDocumentBytes } from "../reader/read";
import { summarise, type SnapshotSummary } from "../reader/snapshot";
import { ScanReadError, type ReadError, type ScanDocument, type ScanRecord, type SessionBundle, type SnapshotBundle } from "../reader/types";
import { DropboxDownloadError, DropboxScriptError } from "../sources/dropbox";
import { activeSources } from "../sources";
import { cleanPage, cloudScriptPresent, takeNotice, type Notice } from "../sources/cloud";
import { DownloadError } from "../sources/download";
import { DriveError, type DriveFailure } from "../sources/gdrive";
import { fileInput, fromFile } from "../sources/local";
import type { FileSource, OpenedFile } from "../sources/types";
import { resolveVendors, type VendorView } from "../vendor/resolve";
import type { NetworkRecord } from "../reader/types";
import { BANDS_IN_ORDER, bandOf, chartLayout, spectrumChart, type ChartLayout } from "./charts";
import { neutral } from "./control";
import { clear, h } from "./dom";
import { MAX_MB, errorText, problemItems } from "./errors";
import { dbm, isStamp, localTime } from "./format";
import { icon, type IconName } from "./icons";
import { notesSection } from "./notes";
import { PRINT_BAR_WIDTH, detailsCard, distributionSection, overviewTiles } from "./overview";
import { detectNamedPages, portraitPrint, removePageFooter, setPageFooter, setupPrint } from "./print";
import { defaultScan, maskedBanner, scanList, scanTitle, signalChart, snapshotHeader, snapshotNoteItems, statsTable, warmupOnlyText } from "./snapshot";
import { sessionChart, sessionHeader, sessionNoteItems, turnList, turnTitle } from "./session";
import { sponsorBlock } from "./sponsor";
import { nameText } from "./names";
import { SORT_KEYS, networkTable, planColumns, sortNetworks, type SortKey } from "./table";

type BandFilter = "all" | (typeof BANDS_IN_ORDER)[number];

interface State {
  file: { name: string; size: number; origin: string } | undefined;
  doc: ScanDocument | undefined;
  /** Snapshot and session: the overview, or the index of the scan on screen. */
  view: "overview" | number;
  /** Snapshot and session: the scan the PDF reports after the summary (the last one opened). */
  selected: number | undefined;
  /** Session only: every turn in the list, not the first ones alone. */
  allTurns: boolean;
  /** Session only: the address of the network picked out on the chart (D99). */
  picked: string | undefined;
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
  doc: undefined,
  view: "overview",
  selected: undefined,
  allTurns: false,
  picked: undefined,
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
let lastWidth = 0;
/** The third-party notices page, served by this origin (public/licenses.html, D48). Cloudflare serves it at
 * /licenses and redirects /licenses.html there, so the link uses the clean path. */
const LICENSES_PATH = "/licenses";

let footerRule: number | undefined;
let masker: Masker = unmasked;
let summary: SnapshotSummary | undefined;
const vendorCache = new WeakMap<ScanRecord, Map<NetworkRecord, VendorView>>();

const printer = setupPrint({
  setPrinting(printing, masked) {
    state.printing = printing;
    state.masked = masked;
    return renderResults();
  },
  maskWanted: () => state.maskWanted,
});

const vendorsOf = (record: ScanRecord): Map<NetworkRecord, VendorView> => {
  let v = vendorCache.get(record);
  if (!v) vendorCache.set(record, (v = resolveVendors(record)));
  return v;
};

/** The scan record on screen (or in the PDF's scan report), if any. */
function currentRecord(): ScanRecord | undefined {
  const doc = state.doc;
  if (!doc) return undefined;
  if (doc.kind === "scan") return doc.record;
  const index = state.printing ? state.selected : state.view === "overview" ? undefined : state.view;
  const entry = index === undefined ? undefined : doc.bundle.scans[index];
  return entry?.ok ? entry.record : undefined;
}

export function mount(container: HTMLElement): void {
  root = container;
  document.title = t("app.title");
  const skip = document.querySelector<HTMLAnchorElement>(".skip-link");
  if (skip) skip.textContent = t("app.skip");
  fileInput((file) => void load(file));
  detectNamedPages();
  const notice = takeNotice();
  render();
  if (notice) {
    // The page was loaded anew (D83): say why in the card the visitor was at, and put the focus back there.
    placeStatus(notice.card);
    setStatus(t(notice.key));
    document.querySelector<HTMLElement>(`[data-source="${notice.card}"]`)?.focus();
  }
  // The charts are laid out for their container; re-render the results when its width changes.
  if ("ResizeObserver" in window) {
    let pending: number | undefined;
    new ResizeObserver(() => {
      if (pending) cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => {
        pending = undefined;
        if (state.printing || !resultsEl) return;
        if (resultsEl.clientWidth !== lastWidth) renderResults();
      });
    }).observe(root);
  }
  // `/?demo` opens the demo directly (D31).
  if (new URLSearchParams(location.search).has("demo")) void openDemo();
}

function setStatus(text: string): void {
  statusEl.textContent = neutral(text);
}

/** On the open screen the status line sits in the card in use (D56); for a drop, or with no such card, under the box. */
function placeStatus(card?: string): void {
  const zone = document.querySelector(".open");
  if (!zone) return;
  setStatus("");
  const button = card ? zone.querySelector(`[data-card="${card}"] button`) : null;
  if (button) button.before(statusEl);
  else zone.after(statusEl);
}

function layoutFor(width: number): ChartLayout {
  // The chart card's inner width: the results column minus the card's padding (--space-4, 1rem) and border.
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 14;
  return chartLayout(width - 2 * rem - 2, state.printing);
}

/** Draws the whole page. What an open file adds around the results is held to the same rule as the results (D87). */
function render(): void {
  if (!state.doc) return drawPage();
  try {
    drawPage();
  } catch {
    showError({ code: "draw" });
  }
}

function drawPage(): void {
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
  if (state.doc) {
    main.append(toolbar());
    resultsEl = h("div", { class: "results" });
    main.append(resultsEl);
  } else {
    main.append(openPanel());
    resultsEl = undefined;
  }
  main.append(statusEl);
  if (state.error) main.append(errorBox(state.error));

  // Footer links from site.json; an empty value hides its link, Privacy and
  // Terms wait for legalPagesLive (D39). Licenses is the viewer's own page (D48).
  const link = (url: string, key: string): HTMLElement | null => (url ? h("a", { href: url, rel: "noopener noreferrer", target: "_blank" }, t(key)) : null);
  const links = site.links;
  const mailto = links.support ? `mailto:${links.support}` : "";
  const meta = h(
    "p",
    { class: "footer-meta no-print" },
    h("img", { src: wordmarkDark, alt: t("app.title"), class: "footer-logo", width: "52", height: "20" }),
    link(links.glimta, "app.footer_glimta"),
    link(links.about, "app.footer_about"),
    site.legalPagesLive ? link(links.privacy, "app.footer_privacy") : null,
    site.legalPagesLive ? link(links.terms, "app.footer_terms") : null,
    link(LICENSES_PATH, "app.footer_licenses"),
    mailto ? h("a", { href: mailto }, links.support) : null,
    links.source ? h("a", { href: links.source, rel: "noopener noreferrer", target: "_blank" }, icon("link"), " ", t("app.source")) : null,
    h("span", {}, t("app.licence")),
    h("span", { class: "build" }, t("app.version", { commit: __COMMIT__.slice(0, 7) })),
  );
  const footer = h("footer", { class: "site-footer" }, sponsorBlock(), meta, h("p", { class: "print-only print-footer" }, printFooterText()));
  root.append(header, main, footer);
  if (resultsEl) renderResults();
}

/** The date a report is about: the scan's, or the start of the snapshot or session. */
function reportIso(): string | undefined {
  const doc = state.doc;
  if (!doc) return undefined;
  return doc.kind === "scan" ? doc.record.scannedAt : doc.bundle.startedAt;
}

/** The report's date: the viewer's local date, or in a masked report the date as written (no zone of the printing machine, D16). */
function reportDate(): string {
  const iso = reportIso();
  if (iso === undefined) return "";
  return state.masked ? (isStamp(iso) ? iso.slice(0, 10) : t("value.unknown")) : (localTime(iso).date ?? iso.slice(0, 10));
}

function printFooterText(): string {
  const date = reportDate();
  return date ? `${t("print.footer")} · ${t("print.scan_date", { date })}` : t("print.footer");
}

function openPanel(): HTMLElement {
  const demo = h("button", { type: "button", class: "demo-button", id: "demo" }, t("open.demo"));
  demo.addEventListener("click", () => void openDemo());
  const active = activeSources();
  const clouds = ["dropbox", "gdrive"].every((id) => active.some((source) => source.id === id));
  const zone = h(
    "section",
    { class: "open no-print", "aria-labelledby": "open-heading" },
    h("div", { class: "open-art", "aria-hidden": "true" }, icon("radio")),
    h("h1", { id: "open-heading" }, t("open.heading")),
    h("p", { class: "drop-hint" }, t("open.drop", { mb: MAX_MB })),
    h(
      "div",
      { class: "source-cards" },
      ...active.map((source) => sourceCard(source.id, source.icon, source.titleKey, source.textKey, sourceButton(source))),
      site.demo.path ? sourceCard("demo", "play", "open.demo_title", "open.demo_text", demo) : null,
    ),
    clouds ? h("p", { class: "small cloud-note" }, t("open.cloud_note")) : null,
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
  const button = h("button", { type: "button", class: source.id === "local" ? "primary" : "", "data-source": source.id }, t(source.currentLabelKey?.() ?? source.labelKey));
  button.addEventListener("click", () => void openFrom(source));
  return button;
}

/** One way to open a file (D56): icon, title, one line, and the button at the bottom. */
function sourceCard(id: string, iconName: IconName, titleKey: string, textKey: string, button: HTMLElement): HTMLElement {
  return h("div", { class: "source", "data-card": id }, icon(iconName), h("h2", {}, t(titleKey)), h("p", { class: "small" }, t(textKey)), button);
}

/** The demo: a same-origin static file named in site.json (D31). */
async function openDemo(): Promise<void> {
  if (state.busy) return;
  state.busy = true;
  placeStatus("demo");
  try {
    const response = await fetch(site.demo.path, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const blob = await response.blob();
    checkSize(blob.size);
    await load({ name: site.demo.name, size: blob.size, origin: "demo", bytes: async () => new Uint8Array(await blob.arrayBuffer()) });
  } catch (err) {
    if (err instanceof ScanReadError) showError(err.error);
    else setStatus(t("status.demo_failed"));
  } finally {
    state.busy = false;
  }
}

/** The status line for each way the Google flow can stop (D50). */
const DRIVE_FAILURE_KEYS: Record<DriveFailure, string> = {
  script: "status.gdrive_script",
  popup_blocked: "status.gdrive_popup_blocked",
  consent: "status.gdrive_consent",
};

/** Where a file of the visitor's own device comes from: the picker, or a drop. */
const LOCAL_ORIGINS: readonly string[] = ["local", "drop"];
/** What a cancelled pick says after the page was loaded anew (D83). */
const CANCEL_NOTICES: Readonly<Record<string, Notice>> = { dropbox: "dropbox-cancelled", gdrive: "gdrive-cancelled" };

async function openFrom(source: FileSource): Promise<void> {
  if (state.busy) return;
  // Before the dialog opens, so that nothing has to be chosen twice (D83).
  if (LOCAL_ORIGINS.includes(source.id) && cloudScriptPresent()) return cleanPage("reopen");
  state.busy = true;
  state.error = undefined;
  placeStatus(source.id);
  try {
    const opened = await source.open();
    if (opened === "ready") {
      // The source is prepared; its button now names the next step (D52).
      const button = document.querySelector<HTMLButtonElement>(`[data-source="${source.id}"]`);
      if (button) {
        button.textContent = t(source.currentLabelKey?.() ?? source.labelKey);
        button.focus();
      }
      setStatus(t("status.gdrive_ready"));
      return;
    }
    if (!opened) {
      const notice = CANCEL_NOTICES[source.id];
      if (notice && !state.doc) return cleanPage(notice);
      setStatus(t("status.cancelled"));
      return;
    }
    await load(opened);
  } catch (err) {
    if (err instanceof DropboxScriptError) setStatus(t("status.dropbox_script_failed"));
    else if (err instanceof DropboxDownloadError) setStatus(t("status.dropbox_download_failed", { detail: err.message }));
    else if (err instanceof DriveError) setStatus(t(DRIVE_FAILURE_KEYS[err.failure]));
    else if (err instanceof ScanReadError) showError(err.error);
    else setStatus(t("status.read_failed"));
  } finally {
    state.busy = false;
  }
}

async function load(opened: OpenedFile): Promise<void> {
  // A file of this device is read only while the page holds nothing but this site's code (D83).
  if (LOCAL_ORIGINS.includes(opened.origin) && cloudScriptPresent()) return cleanPage("reopen");
  state.error = undefined;
  placeStatus(opened.origin);
  setStatus(t(opened.origin === "dropbox" ? "status.downloading" : opened.origin === "gdrive" ? "status.downloading_gdrive" : "status.opening", { name: opened.name }));
  try {
    checkSize(opened.size);
    const bytes = await opened.bytes();
    checkSize(bytes.length);
    const doc = await readDocumentBytes(bytes);
    const summarised = doc.kind === "scan" ? undefined : summarise(doc.bundle);
    state.doc = doc;
    state.file = { name: opened.name, size: opened.size, origin: opened.origin };
    state.masked = false;
    state.bandFilter = "all";
    state.view = "overview";
    summary = summarised;
    state.selected = doc.kind === "scan" ? undefined : defaultScan(doc.bundle);
    state.allTurns = false;
    state.picked = undefined;
    render();
    if (!state.doc) return; // it could not be drawn; the page says so
    setStatus("");
    document.getElementById("main")?.focus();
  } catch (err) {
    if (err instanceof ScanReadError) showError(err.error);
    else if (err instanceof DropboxDownloadError) setStatus(t("status.dropbox_download_failed", { detail: err.message }));
    else if (err instanceof DownloadError) setStatus(t("status.gdrive_download_failed", { detail: err.message }));
    else setStatus(t("status.read_failed"));
  }
}

function showError(error: ReadError): void {
  state.error = error;
  state.doc = undefined;
  state.file = undefined;
  render();
  setStatus("");
  document.querySelector<HTMLElement>(".error")?.focus();
}

function errorBox(error: ReadError): HTMLElement {
  const box = h("section", { class: "error", role: "alert", tabindex: "-1" }, h("h2", {}, t("error.title")), h("p", {}, errorText(error)));
  if (error.problems?.length) box.append(h("ul", { class: "problems" }, ...problemItems(error).items));
  return box;
}

function toolbar(): HTMLElement {
  const sort = h("select", { id: "sort" }, ...SORT_KEYS.map((key) => h("option", { value: key, selected: key === state.sortKey }, t(`sort.${key}`))));
  sort.addEventListener("change", () => {
    state.sortKey = sort.value as SortKey;
    renderResults();
  });
  const band = h(
    "select",
    { id: "band-filter" },
    h("option", { value: "all", selected: state.bandFilter === "all" }, t("toolbar.band_all")),
    ...BANDS_IN_ORDER.map((b) => h("option", { value: b, selected: state.bandFilter === b }, t("unit.ghz_band", { band: b }))),
  );
  band.addEventListener("change", () => {
    state.bandFilter = band.value as BandFilter;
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
    // Once the Dropbox or a Google script has run in this page it stays
    // resident; a file opened next would be read in a page that still holds
    // third-party code. A fresh page is the only clean slate (docs/DECISIONS.md,
    // D2/D6, D50); it also drops the Google token.
    if (cloudScriptPresent()) {
      cleanPage();
      return;
    }
    state.doc = undefined;
    state.file = undefined;
    state.error = undefined;
    summary = undefined;
    render();
    document.querySelector<HTMLElement>("[data-source]")?.focus();
  });
  // Sort and band filter act on a scan's table; an overview has none.
  const onOverview = state.doc !== undefined && state.doc.kind !== "scan" && state.view === "overview";
  return h(
    "div",
    { class: "toolbar no-print", role: "group", "aria-label": t("toolbar.label") },
    h("label", { for: "sort", class: "field", hidden: onOverview }, h("span", {}, t("table.sort")), sort),
    h("label", { for: "band-filter", class: "field", hidden: onOverview }, h("span", {}, t("toolbar.band")), band),
    h("span", { class: "spacer" }),
    h("div", { class: "print-group" }, h("label", { for: "mask", class: "check" }, mask, " ", t("print.mask")), h("span", { class: "print-tip small" }, t("toolbar.print_tip"))),
    printButton,
    another,
  );
}

/** Highlight a table row and its chart shapes together (D18), by the BSSID as the page shows it. */
function highlight(bssid: string | undefined): void {
  if (!resultsEl) return;
  for (const el of resultsEl.querySelectorAll(".hl-row")) el.classList.remove("hl-row");
  for (const el of resultsEl.querySelectorAll(".net-group.hl, .net-label.hl")) el.classList.remove("hl");
  if (!bssid) return;
  const q = CSS.escape(bssid);
  for (const el of resultsEl.querySelectorAll(`tr[data-bssid="${q}"]`)) el.classList.add("hl-row");
  for (const el of resultsEl.querySelectorAll(`.net-group[data-bssid="${q}"], .net-label[data-bssid="${q}"]`)) el.classList.add("hl");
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

/**
 * Draws the results. An error on the way never leaves a half-drawn page: the
 * file is closed and the error box says so (D87). False when that happened.
 */
function renderResults(): boolean {
  try {
    drawResults();
    return true;
  } catch {
    showError({ code: "draw" });
    return false;
  }
}

/** Everything under the toolbar, for the screen or the printed page. */
function drawResults(): void {
  const doc = state.doc;
  if (!doc || !resultsEl) return;
  clear(resultsEl);
  lastWidth = resultsEl.clientWidth;
  // One masker for the whole document, seeded in file order so a token names
  // the same thing in every section and every scan (D30).
  if (state.masked) {
    const m = createMasker(doc.kind !== "scan" && doc.bundle.masked === "yes");
    if (doc.kind === "scan") m.seedRecord(doc.record);
    else m.seedBundle(doc.bundle);
    masker = m;
  } else masker = unmasked;

  const date = reportDate();
  const title = t(doc.kind === "scan" ? "print.title" : doc.kind === "session" ? "print.title_session" : "print.title_snapshot");
  resultsEl.append(
    h(
      "div",
      { class: "print-header print-only" },
      h("img", { src: wordmarkLight, alt: t("app.title"), class: "print-logo", width: "67", height: "26" }),
      h("div", { class: "print-title" }, h("span", { class: "print-title-main" }, title), h("span", { class: "print-title-date" }, t("print.scan_date", { date }))),
    ),
  );
  // The footer rule carries this document's date: replaced on every render.
  const sheet = firstSheet();
  if (footerRule !== undefined) removePageFooter(sheet, footerRule);
  footerRule = setPageFooter(sheet, `${t("print.footer")} · ${t("print.scan_date", { date })} · ${t("print.page")} `, t("print.of"));
  document.body.classList.toggle("margin-boxes", footerRule !== undefined);

  if (doc.kind === "scan") {
    renderScan(resultsEl, doc.record);
    return;
  }
  const bundle = doc.bundle;
  const drawOverview = (container: HTMLElement): void => (bundle.kind === "session" ? renderSession(container, bundle) : renderSnapshotSummary(container, bundle));
  const titleOf = (index: number): string => (bundle.kind === "session" ? turnTitle(bundle, index) : scanTitle(bundle.scans[index]!, bundle.scans.length));
  const banner = maskedBanner(bundle);
  if (banner) resultsEl.append(banner);
  if (state.printing) {
    // E2: the overview, then the selected scan's report.
    drawOverview(resultsEl);
    const record = currentRecord();
    if (record && state.selected !== undefined) {
      const section = h("section", { class: "scan-report", "aria-labelledby": "scan-report-heading" }, h("h2", { id: "scan-report-heading", class: "report-break" }, t("snapshot.scan_report", { scan: titleOf(state.selected) })));
      resultsEl.append(section);
      renderScan(section, record);
    }
    return;
  }
  if (state.view === "overview") {
    drawOverview(resultsEl);
    return;
  }
  const record = currentRecord();
  const entry = bundle.scans[state.view]!;
  const back = h("button", { type: "button", class: "back", id: "back-overview" }, t(bundle.kind === "session" ? "session.back" : "snapshot.back"));
  back.addEventListener("click", () => {
    state.view = "overview";
    render();
    document.getElementById(`${bundle.kind}-heading`)?.focus();
  });
  const nav = h("nav", { class: "scan-nav no-print", "aria-label": t(bundle.kind === "session" ? "session.nav" : "snapshot.nav") }, back);
  for (const [delta, key] of [[-1, "snapshot.previous"], [1, "snapshot.next"]] as const) {
    let i = (state.view as number) + delta;
    while (bundle.scans[i] && !bundle.scans[i]!.ok) i += delta;
    if (!bundle.scans[i]) continue;
    const target = i;
    const b = h("button", { type: "button", class: "scan-step" }, t(key));
    b.addEventListener("click", () => openScan(target));
    nav.append(b);
  }
  resultsEl.append(nav, h("h2", { class: "scan-heading", id: "scan-heading", tabindex: "-1" }, titleOf(state.view), entry.warmup ? h("span", { class: "chip chip-warmup" }, t("snapshot.tag_warmup")) : null));
  if (record) renderScan(resultsEl, record);
}

function openScan(index: number): void {
  state.view = index;
  state.selected = index;
  render();
  document.getElementById("scan-heading")?.focus();
}

/** D29: header card, scan list, the signal chart, the statistics table, the notes. */
function renderSnapshotSummary(container: HTMLElement, bundle: SnapshotBundle): void {
  const s = summary ?? summarise(bundle);
  container.append(snapshotHeader(bundle, s, { masker, masked: state.masked, file: state.file }));
  if (!state.printing) container.append(scanList(bundle, state.selected, openScan));
  const layout = layoutFor(container.clientWidth || root.clientWidth);
  const chart = signalChart(bundle, s, { layout, masker, print: state.printing, onHighlight: highlight });
  container.append(
    h(
      "section",
      { class: "charts", "aria-labelledby": "signal-heading" },
      h("h2", { id: "signal-heading" }, t("snapshot.chart_heading")),
      h("figure", { class: "card chart-card" }, h("figcaption", { class: "chart-head" }, h("span", { class: "chart-band" }, t("snapshot.chart_title")), h("span", { class: "chart-count" }, t("snapshot.chart_count", { count: s.series.length, n: s.counted }))), h("div", { class: "chart-box" }, chart.svg)),
      h(
        "ul",
        { class: "legend", "aria-label": t("chart.legend") },
        h("li", { class: "pill" }, h("span", { class: "swatch swatch-hue", "aria-hidden": "true" }), t(state.masked ? "chart.legend_hue_masked" : "chart.legend_hue")),
        h("li", { class: "pill" }, h("span", { class: "swatch swatch-point", "aria-hidden": "true" }), t(s.times === "heard" ? "snapshot.legend_fresh" : "snapshot.legend_listed")),
        s.times === "heard" ? h("li", { class: "pill" }, h("span", { class: "swatch swatch-ring", "aria-hidden": "true" }), t("snapshot.legend_repeat")) : null,
        s.stats.some((st) => st.undecided) ? h("li", { class: "pill" }, h("span", { class: "swatch swatch-ring swatch-dashed", "aria-hidden": "true" }), t("snapshot.legend_undecided")) : null,
        bundle.warmupScans ? h("li", { class: "pill" }, h("span", { class: "swatch swatch-warmup", "aria-hidden": "true" }), t("snapshot.legend_warmup")) : null,
      ),
    ),
  );
  const stats = statsTable(s, masker, state.printing);
  for (const row of stats.querySelectorAll<HTMLTableRowElement>("tbody tr[data-bssid]")) {
    row.addEventListener("mouseenter", () => highlight(row.dataset["bssid"]));
    row.addEventListener("mouseleave", () => highlight(undefined));
  }
  const warmupOnly = warmupOnlyText(s);
  container.append(h("section", { class: "card table-card", "aria-labelledby": "stats-heading" }, h("h2", { id: "stats-heading" }, t("snapshot.stats_heading")), s.stats.length || !warmupOnly ? stats : null, warmupOnly ? h("p", { class: "table-legend small warmup-only" }, warmupOnly) : null));
  const items = snapshotNoteItems(bundle, s, state.masked);
  if (chart.labelsOmitted) items.push(t(chart.omittedWithoutRow ? "snapshot.labels_omitted_no_row" : "snapshot.labels_omitted", { count: chart.labelsOmitted }));
  container.append(h("section", { class: "card notes", "aria-labelledby": "snapshot-notes-heading" }, h("h2", { id: "snapshot-notes-heading" }, t("snapshot.notes_heading")), h("ul", {}, ...items.map((x) => h("li", {}, x)))));
}

/** D97-D100: the boxes, the chart, the table, the turns, the notes. */
function renderSession(container: HTMLElement, bundle: SessionBundle): void {
  const s = summary ?? summarise(bundle);
  const print = state.printing;
  container.append(sessionHeader(bundle, { masked: state.masked, file: state.file }));
  const layout = layoutFor(container.clientWidth || root.clientWidth);
  const chart = sessionChart(bundle, s, { layout, masker, print, onHighlight: highlight });
  const pill = (swatch: string, key: string): HTMLElement => h("li", { class: "pill" }, h("span", { class: `swatch ${swatch}`, "aria-hidden": "true" }), t(key));
  const picked = h("p", { class: "small chart-picked no-print", role: "status" });
  container.append(
    h(
      "section",
      { class: "charts", "aria-labelledby": "signal-heading" },
      h("h2", { id: "signal-heading" }, t("session.chart_heading")),
      h(
        "figure",
        { class: "card chart-card" },
        h("figcaption", { class: "chart-head" }, h("span", { class: "chart-band" }, t("session.chart_title")), h("span", { class: "chart-count" }, t("snapshot.chart_count", { count: s.series.length, n: s.counted }))),
        chart.note ? h("p", { class: "small chart-note" }, chart.note) : null,
        chart.fallback ? h("p", { class: "small chart-note chart-fallback" }, t("session.chart_fallback")) : null,
        print ? null : picked,
        h("div", { class: "chart-box" }, chart.svg),
        chart.names ?? null,
      ),
      h(
        "ul",
        { class: "legend", "aria-label": t("chart.legend") },
        pill("swatch-hue", state.masked ? "chart.legend_hue_masked" : "chart.legend_hue"),
        chart.muted.size ? pill("swatch-grey", "session.legend_grey") : null,
        chart.gaps ? pill("swatch-gap", "session.legend_gap") : null,
        chart.dots ? pill("swatch-point", s.times === "heard" ? "snapshot.legend_fresh" : "snapshot.legend_listed") : null,
        chart.lone ? pill("swatch-point", "session.legend_lone") : null,
        chart.dots && s.times === "heard" ? pill("swatch-ring", "snapshot.legend_repeat") : null,
        chart.dots && s.stats.some((st) => st.undecided) ? pill("swatch-ring swatch-dashed", "snapshot.legend_undecided") : null,
      ),
    ),
  );
  const stats = statsTable(s, masker, print, { muted: chart.muted, picked: state.picked, onPick: print ? undefined : choose });
  const rows = [...stats.querySelectorAll<HTMLTableRowElement>("tbody tr[data-bssid]")];
  const showPick = (): void => {
    chart.pick(state.picked);
    for (const row of rows) {
      const on = row.dataset["bssid"] === state.picked;
      row.classList.toggle("picked-row", on);
      row.querySelector(".pick")?.setAttribute("aria-pressed", String(on));
    }
    const series = state.picked === undefined ? undefined : s.series.find((x) => x.bssid === state.picked);
    picked.textContent = series ? t("session.picked", { name: `${nameText(series.first, masker)} (${series.bssid})` }) : "";
  };
  function choose(bssid: string): void {
    state.picked = state.picked === bssid ? undefined : bssid;
    showPick();
  }
  if (!print) {
    showPick();
    for (const row of rows) {
      row.addEventListener("mouseenter", () => highlight(row.dataset["bssid"]));
      row.addEventListener("mouseleave", () => highlight(undefined));
    }
  }
  container.append(h("section", { class: "card table-card", "aria-labelledby": "stats-heading" }, h("h2", { id: "stats-heading" }, t("session.stats_heading")), h("p", { class: "small no-print pick-hint" }, t("session.pick_hint")), stats));
  if (!print)
    container.append(
      turnList(bundle, {
        selected: state.selected,
        all: state.allTurns,
        onOpen: openScan,
        onAll: () => {
          state.allTurns = true;
          renderResults();
          document.getElementById("scans-heading")?.focus();
        },
      }),
    );
  const items = sessionNoteItems(bundle, s, state.masked);
  if (chart.labelsOmitted) items.push(t("snapshot.labels_omitted", { count: chart.labelsOmitted }));
  container.append(h("section", { class: "card notes", "aria-labelledby": "session-notes-heading" }, h("h2", { id: "session-notes-heading" }, t("session.notes_heading")), h("ul", {}, ...items.map((x) => h("li", {}, x)))));
}

/** The single-scan view (D16-D19): details, overview, charts, table, notes. */
function renderScan(container: HTMLElement, record: ScanRecord): void {
  const vendors = vendorsOf(record);
  container.append(detailsCard(record, { masker, masked: state.masked, file: state.doc?.kind === "scan" ? state.file : undefined }));
  const overview = overviewTiles(record, masker);
  container.append(overview);
  // Distribution bars at their container's width (text 11 px), the half page in print.
  let barWidth = PRINT_BAR_WIDTH;
  if (!state.printing) {
    const column = overview.clientWidth || container.clientWidth || root.clientWidth - 32;
    barWidth = (column >= 768 ? (column - 16) / 2 : column) - 2 * 16 - 2;
  }
  const dist = distributionSection(record, Math.max(120, Math.floor(barWidth)));
  if (dist) overview.append(dist);

  // Charts first: the table dot takes the colour each network was drawn in.
  const charts = h("section", { class: "charts", "aria-labelledby": "charts-heading" }, h("h2", { id: "charts-heading" }, t("chart.heading")));
  container.append(charts);
  const layout = layoutFor(container.clientWidth || root.clientWidth);
  const hues = new Map<string, number>();
  let labelsOmitted = 0;
  let notDrawn = 0;
  for (const band of BANDS_IN_ORDER) {
    const inBand = record.networks.filter((n) => bandOf(n) === band);
    if (!inBand.length) continue;
    const result = spectrumChart(band, inBand, { layout, masker, vendors, print: state.printing, onHighlight: highlight });
    labelsOmitted += result.labelsOmitted;
    notDrawn += result.skipped;
    for (const [k, v] of result.hues) hues.set(k, v);
    const head = h(
      "figcaption",
      { class: "chart-head" },
      h("span", { class: "chart-band" }, t("chart.band_title", { band })),
      h("span", { class: "chart-count" }, inBand.length === 1 ? t("chart.band_count_one") : t("chart.band_count", { count: inBand.length })),
      result.strongest !== undefined ? h("span", { class: "chart-strongest mono" }, t("chart.band_strongest", { signal: dbm(result.strongest) })) : null,
    );
    charts.append(h("figure", { class: "card chart-card" }, head, h("div", { class: "chart-box" }, result.svg)));
  }
  notDrawn += record.networks.filter((n) => bandOf(n) === undefined).length;
  if (record.networks.length) {
    // With no `true` in the record the page says nothing about the connection, in the legend either (L9-26, D64).
    const connected = record.networks.some((n) => n.associated.kind === "value" && n.associated.value);
    const pill = (cls: string, text: string): HTMLElement => h("li", { class: "pill" }, h("span", { class: `swatch swatch-${cls}`, "aria-hidden": "true" }), text);
    charts.append(h("ul", { class: "legend", "aria-label": t("chart.legend") }, pill("hue", t(state.masked ? "chart.legend_hue_masked" : "chart.legend_hue")), pill("spread", t("chart.legend_spread")), pill("marker", t("chart.legend_marker")), connected ? pill("connected", t("chart.legend_connected")) : null));
  }

  const plan = planColumns(record.networks, vendors, state.masked);
  const filtered = state.bandFilter === "all" ? record.networks : record.networks.filter((n) => bandOf(n) === state.bandFilter);
  // A masked report must not leak the real names' or addresses' alphabetical
  // order: sorting by SSID or BSSID follows the tokens there.
  const sorted =
    masker.masked && (state.sortKey === "ssid" || state.sortKey === "bssid")
      ? [...filtered].sort((a, b) => tokenNumber(state.sortKey === "ssid" ? masker.network(a)! : masker.ap(a.bssid)) - tokenNumber(state.sortKey === "ssid" ? masker.network(b)! : masker.ap(b.bssid)))
      : sortNetworks(filtered, state.sortKey);
  const { table, dashes } = networkTable(sorted, { masker, vendors, hues, columns: plan.shown, total: record.networks.length, print: state.printing, stacked: state.printing && portraitPrint(), linux010: record.linux010 });
  // The wrapper scrolls sideways on narrow screens, so it is in the tab order
  // (keyboard users can scroll it) and labelled as a region.
  const wrap = h("div", { class: "table-wrap", tabindex: "0", role: "region", "aria-labelledby": "table-heading" }, table);
  const caption = table.querySelector("caption")?.textContent ?? "";
  const tableCard = h("section", { class: "card table-card", "aria-labelledby": "table-heading" }, h("h2", { id: "table-heading" }, t("table.heading"), " ", h("span", { class: "table-count" }, caption.replace(/^[^(]*/, ""))), wrap);
  // The em dash means "not recorded" (D25): said under the table whenever one is shown.
  if (dashes) tableCard.append(h("p", { class: "table-legend small" }, t("table.legend_dash")));
  container.append(tableCard);
  const cue = (): void => {
    wrap.classList.toggle("scrolls", wrap.scrollWidth > wrap.clientWidth + 1 && wrap.scrollLeft + wrap.clientWidth < wrap.scrollWidth - 1);
  };
  wrap.addEventListener("scroll", cue, { passive: true });
  requestAnimationFrame(cue);
  for (const row of table.querySelectorAll<HTMLTableRowElement>("tbody tr[data-bssid]")) {
    row.addEventListener("mouseenter", () => highlight(row.dataset["bssid"]));
    row.addEventListener("mouseleave", () => highlight(undefined));
  }
  container.append(notesSection(record, { hiddenColumns: plan.hidden, labelsOmitted, notDrawn, vendors, masked: state.masked }));
}
