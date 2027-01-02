# Decisions

Every decision that shapes Glimta Web is recorded here before it is acted on.
Phase briefs are quoted verbatim; implementation notes beneath a decision say
how it was applied and name any deviation. Changing a decision means editing
this file first.

## Phase 1 decisions

**D1 Scope:** read-only viewer for Glimta scan JSON. No backend, no storage, no
accounts, no Hedy/AI in v1. Free for everyone.

**D2 Privacy:** the scan file never goes to Glimta servers. UI/privacy statement:
"Your file is not sent to Glimta servers; it is read in your browser only."
Strict CSP; the only third-party origins allowed are those Dropbox needs,
and only after the user clicks "Open from Dropbox". No analytics beacon,
no ads network, no other third-party script. Referrer-Policy: no-referrer
(since D52: `strict-origin`).

**D3 Hosting:** Cloudflare Workers static assets only (no Worker script). Security
headers via a `_headers` file. If `_headers` does not work with Workers static
assets, STOP and report (do not add a Worker script on your own).

**D4 Stack:** Vite + TypeScript, minimal runtime dependencies (vanilla preferred).
Any chart code must render SVG and be bundled (no CDN). Vitest for unit tests,
Playwright for browser tests.

**D5 File sources** behind a small FileSource interface: (a) drag-and-drop and file
picker, (b) Dropbox Chooser. A Google Drive source comes in a later phase,
so keep adding a provider a small change. Do not show a Google button now.

**D6 Dropbox:** real app key `hs1zdu1e369ggsr` (public, fine in source). `Dropbox.choose`
with linkType 'direct', multiselect false, extensions ['.json']; fetch the
returned link in the browser; load dropins.js only on button click. Replace
the temporary test page and remove its "TEST PAGE" banner.

**D7 Schema:** vendor a copy of the shared export schema contract and oui.tsv from
the glimta repo into `glimta-web/schema/` with a provenance note (source path +
commit hash). Reader rules: unknown vs not_available stay distinct (a listed
not_available field carrying a value makes the file invalid); `*_source`/`*_basis`
enum values unrecognised by the reader are shown as "unknown source", never
rejected; schema_version upgrader chain starts at v3 (empty); unsupported
version gives a clear message; locally administered BSSIDs are shown as
"not a vendor address", distinct from unknown. Fixtures must be SYNTHETIC or
fully anonymised - never copy fixtures containing real scans, home networks,
employer or place names. Size limit 25 MB with a clear message.

**D8 Security:** every scan-derived string (SSID, vendor, etc.) is rendered as text
(textContent/escaped), never as HTML. Add a test with a malicious SSID.

**D9 Sponsor slot:** self-managed from `sponsors.json` (image path, URL, label, start/
end date); images served from the same origin; clearly labelled "Sponsor";
`rel="sponsored noopener noreferrer"`; placed where it bothers least (side or
footer), never next to findings, never in the PDF. With no active sponsor,
show a Glimta self-promo block (also configured in JSON; link to glimta.app).

**D10 PDF:** "Save as PDF" calls `window.print()` with a dedicated print stylesheet:
white background, dark text; brand teal (#30d5c8) is NOT used for text, use a
darker teal variant with >=4.5:1 contrast on white; meaning never carried by
colour alone (labels/patterns/line styles for good/warn/bad); charts as SVG;
`break-inside: avoid` for tables/charts; light-background logo variant; footer
"Created with Glimta"; include scan header (date, platform, schema version),
tables, charts and the interface notes. Include a checkbox "Mask SSIDs and
MAC addresses", default ON, applied before printing. No sponsor in the PDF.

**D11 UI language:** Phase 1 ships English only, but ALL strings live in `en.json`
behind an i18n layer (DE/TR/SV added later).

**D12 Accessibility:** keyboard operable, visible focus, basic axe check passes.

## Implementation notes

### D7 - the contract is derived, not copied

At glimta commit `f71679a` there is no standalone export-schema document to
copy. The schema is defined by the code (`glimta/core/models/network.py`,
`glimta/core/scan_schema.py`, `glimta/core/vendor.py`,
`glimta/core/scanner/suites.py`) and by the decision records. `schema/export-schema-v3.md`
is therefore a document *derived* from those sources, with every claim traceable
to a path in `schema/PROVENANCE.md`. Re-vendoring means re-deriving against
a named commit. This is a deviation from the letter of D7 and is reported at G1.

Status semantics the reader applies, in the order the contract states them:

- a key with a value: read it;
- `null`: measured, unknown;
- key absent: no claim ("not recorded" - Linux omits `last_seen_boottime_s`
  and the eight security keys when it never parsed them);
- a field named in the record-level `not_available_fields` list: the platform
  cannot collect it. A listed field that carries a value makes the file
  invalid (D7);
- a field named in `not_applicable_fields` (record or BSS level; written by
  Android): shown as "not applicable". Rejecting a listed field that carries
  a value is in `backlog.md`, not in Phase 1.

Vendor: when the file carries `vendor`/`vendor_basis` they are shown as written
(the basis explains them). When the file carries neither, the viewer looks the
BSSID up in `schema/oui.tsv` (longest prefix wins: 36, 28, then 24 bits;
multi-owner prefixes join with " / "). A locally administered BSSID with no
vendor in the file is "not a vendor address", never "unknown".

### D2/D6 - the exact third-party origins

Dropbox's Chooser needs three origins, allowed in the CSP sent for every
response (a static `_headers` file cannot change per click) while nothing from
them is *loaded* until the "Open from Dropbox" button is pressed:

| directive     | origin                              | why                                |
|---------------|-------------------------------------|------------------------------------|
| `script-src`  | `https://www.dropbox.com`           | `dropins.js`, loaded on click      |
| `frame-src`   | `https://www.dropbox.com`           | the Chooser dialog                 |
| `connect-src` | `https://*.dropboxusercontent.com`  | the direct link `fetch` of the file|

No other third-party origin is allowed anywhere.

### D2/D6 - the trust boundary after a Dropbox pick

Once `dropins.js` has run, it stays in the page, and a file opened next
would be read in a page that holds third-party code. "Open another file"
therefore reloads the page when the Dropbox script is present, so a local
file is always read in a page that contains only this site's code. The
`sponsors.json` link and the Dropbox direct-link fetch are the only outbound
paths in the bundle; neither carries anything from a scan file.

### D10 - what a masked report leaves out

Besides SSIDs and BSSIDs, a masked report leaves the file name out (it can
name a place) and masks any MAC address embedded in the interface or source
string (a Linux USB adapter is named `wlx` + its MAC).

### D6 - verified against the live site (2026-10-15)

Driven in a real browser on the deployed site: a fixture renders under the
served build with no CSP violation from this site's code; clicking "Open from
Dropbox" loads the real `dropins.js`, which opens the Chooser as a popup on
`www.dropbox.com` (the deployed origin is on the app's allow-list, since the
login page is reached rather than a "domain not allowed" page); closing the
popup reaches the `cancel` callback, so the opener channel the result
travels over is intact. Not exercised: signing in and picking a file.

Two console messages are expected and harmless: Dropbox's login page sends
`Cross-Origin-Opener-Policy-Report-Only: same-origin`, which logs "would
block the window.closed call" without blocking anything; and `dropins.js`
appends an inline `<style>` for its Embedder feature, which `style-src
'self'` refuses - the Chooser does not use it. The script also creates a
hidden `xcomm.html` iframe for messaging, which is why `frame-src
https://www.dropbox.com` stays.

### D9 - `sponsors.json` is bundled at build time

The sponsor configuration is imported into the bundle rather than fetched at
runtime: one fewer request, nothing to allow in `connect-src`, and the site is
redeployed from git on every change anyway. A sponsor's date window is
evaluated in the viewer's browser clock.

### Fixtures

All files under `fixtures/` are hand-written. BSSIDs use documentation-style
prefixes, SSIDs are invented, interface names are generic (`wlan0`), and
`source` strings carry no path.

### D3 - verified: `_headers` works with Workers static assets

Checked under `wrangler dev` (the local Workers runtime, same asset pipeline
as production) and again by `scripts/check-deploy.mjs` after every deploy:
the CSP, `Referrer-Policy`, `X-Content-Type-Options`, `X-Frame-Options` and
`Cross-Origin-Opener-Policy` from `public/_headers` are on every response,
and `/assets/*` gets the immutable cache rule. No Worker script was needed.
`Cross-Origin-Opener-Policy` is `same-origin-allow-popups` rather than
`same-origin` because the Dropbox Chooser is a popup that reports back to
its opener.

### D5 - the file picker's input lives in the page

The local source keeps one hidden `<input type="file">` in the document for
the life of the page rather than creating one per click: assistive
technology and test tooling can address it directly, and the same change
event serves a click on the button, a drop, or a file set programmatically.

### D7 - the viewer checks the type of every known field

The reference reader at the vendored commit type-checks a subset of the
network fields; this viewer checks all of them against the types in
`schema/export-schema-v3.md` and lists every problem at once. A file that
passes here passes there; the reverse is not guaranteed. `source_platform`
outside the closed list is shown as "unknown platform (<code>)" and not
refused, by the same rule as the `*_source` / `*_basis` codes.

### D11 - the one string outside `en.json`

The `<noscript>` sentence in `index.html` cannot come from the i18n layer,
which is JavaScript. Everything else, the skip link included, is set from
`en.json` at start-up.

### Deployment and the post-deploy check

CI (`.github/workflows/ci.yml`) runs type check, unit tests, build and the
browser suite on every push and pull request, uploads the sample PDF from
the print test as the `sample-pdf` artifact, and on a push to `main` deploys
the tested `dist/` with `wrangler deploy`. The build writes
`dist/version.json` with the commit hash; `scripts/check-deploy.mjs` waits
until the deployed site reports that commit (a request right after a deploy
can still reach the previous version), then asserts the headers.

## Phase 1.5 decisions

Phase 1.5 is a design pass and hardening of the Phase 1 viewer. Page order on
screen and in the PDF: header, toolbar (screen only), scan info, spectrum
charts, networks table, notes, footer. Every number or label on the page comes
from the scan file; nothing is inferred, and an unknown value stays "unknown".

**D13 Housekeeping:** commit messages carry no `Claude-Session:` trailer (the
rule is in `CLAUDE.md`; history is not rewritten - the six commits that carry
one are listed in the Phase 1.5 report). Every GitHub Action is pinned to a
full commit SHA with the release version in a comment, `npm audit
--audit-level=high` runs in CI, the print test extracts the text of the masked
PDF and asserts that no SSID, no BSSID and no file name from the fixture is in
it, and the mask checkbox reads "Mask names and addresses in the PDF".

**D14 Screen palette:** dark is the only screen theme. The colour tokens are the
Glimta application's own (`glimta/web/static/index.html` at the application
repository): background `#101216`, panel `#171a20`, raised control `#1f242c`,
line `#262b33`, text `#d8dee9`, dim `#8b949e`, warn `#d7a65a`, bad `#d1615d`,
ok `#7fc48f`. One deviation, recorded here because the brief asks for it: the
application's `--accent` is a blue (`#6fb3d2`); the viewer's accent is the
brand teal `#30d5c8` that the application's logo, favicon and wordmark carry,
so the viewer and the brand read as one. Teal is used on dark surfaces only
(about 10:1 on the background); on white it fails 4.5:1, so print keeps the
darker `#0f766e` of D10. The signal classes keep their stroke patterns (solid,
dashed, dotted) so no meaning depends on colour; their colours are teal
(strong), warn (fair) and dim (weak). Every text/background pair is checked
for WCAG AA by a unit test over the token files.

**D15 Typography:** the application sets everything in a system monospace
stack with no font files. The viewer's body text is DejaVu Sans and its
technical values (addresses, frequencies, times, codes) are DejaVu Sans Mono,
both self-hosted as subsetted WOFF2 files under `src/assets/fonts/` with the
application's system stack as the fallback, so the page renders the same on
every platform and no font request leaves the origin (CSP `font-src 'self'`).
Licence: Bitstream Vera Fonts Copyright (DejaVu changes are public domain) -
permissive, embedding allowed, the notice ships in `NOTICE`. The subset covers
Latin, Latin Extended, general punctuation and currency; an SSID in another
script falls back to the system stack. Sizes follow the application: 14 px
base, 0.82 rem secondary text, 11 px chart ticks. Reproduce the files with
`pyftsubset <ttf> --unicodes="U+0000-00FF,U+0100-017F,U+0180-024F,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20A0-20CF,U+2122,U+2190-21BB,U+2212,U+2215,U+FEFF,U+FFFD" --layout-features='*' --flavor=woff2`
(fonttools 4.x) from the `fonts-dejavu-core` 2.37 files.

**D16 Scan details:** a card before the charts shows only the record-level
fields the file carries: file name (screen only; left out of a masked PDF) and
file size (screen only), scan time, platform, schema version with a
"supported" badge, interface, source, number of networks. The scan time is
shown in the viewer's local time zone with the file's own ISO stamp (UTC or
whatever offset it carries) as secondary text. Schema version 3 is one scan
record with one `scanned_at`: there is no session range and no field for
adapter, driver, kernel or regulatory domain, so none of those is shown and
none is guessed. A field whose value is null is "unknown"; a field the file
does not carry is left out of the card and said in the notes.

**D17 Overview:** stat tiles for the total count, the count per band (2.4, 5,
6 GHz, from the `band` field), the strongest signal (value and network name,
masked in print) and the connected network (band, channel, signal) when one
has `associated: true`. Two distribution bars count networks by Wi-Fi
generation (4, 5, 6, 7, plus "unknown" for null and "not recorded" for an
absent field) and by `security` exactly as the file writes the string; a null
`security` beside `encrypted: true` is counted as "encrypted (type unknown)",
the same wording the table uses, because both facts are the file's. Segments
carry a label and a count and a stripe pattern per class, so none depends on
colour. Counts only; no verdict.

**D18 Charts:** the three band charts share one geometry: a 960 x 420 viewBox
(16:7) on screen above 600 px and in print, 600 x 450 (4:3) below 600 px
(re-rendered on a media query change), never `preserveAspectRatio="none"`,
minimum height 220 px, maximum width 960 px centred. Margins, tick length and
font sizes are the same in every band; the smallest text is 11 px on screen
and 8 pt in print. X axis: channel numbers primary, MHz secondary; ticks at
the channels the file names plus the band's own grid, numbered with
(f-2407)/5 for 2.4 GHz, (f-5000)/5 for 5 GHz and (f-5950)/5 for 6 GHz. The
2.4 GHz range is fixed at 2400-2485 MHz; 5 and 6 GHz are data-driven, padded to
channel boundaries, at least 120 MHz wide (160 MHz when a 160 MHz network is
present), and the 6 GHz range may start at 5925 MHz. Occupied sub-ranges more
than 150 MHz apart are joined by an axis break marker instead of empty space.
The Y axis spans the data rounded out to 10 dBm with 5 dBm of padding, and is
never fixed to -30..-90. Each network is a rounded-trapezoid dome whose width
is its channel width around its centre frequency and whose height is its
signal above a shared baseline, with a minimum visible height. Screen: a
vertical gradient fill, a crisp stroke and the stroke pattern of its signal
class; the connected network has a thicker stroke and a "connected" marker.
Labels are placed greedily from the strongest network down and lifted with a
leader line when they would overlap; a label that cannot be placed goes to the
tooltip only. Tooltips (name, BSSID, vendor, channel, width, signal) open on
hover and keyboard focus, are positioned with SVG attributes (no inline
styles, so the CSP is unchanged), and a table row and its shape highlight each
other. No library, no request.

**D19 Table:** a column with no value in any row (every row "not recorded",
"unknown", "not available" or "not applicable") is hidden and named in the
notes as "Not present in this file: ..."; a column with at least one value
stays and shows the others as they are. Rows are hairlines with a hover
highlight; the header is sticky; numbers are tabular; headers never break
inside a word (`white-space: nowrap`), and the table scrolls sideways in its
own box on a narrow screen. Sorting stays and a band filter is added to the
toolbar.

**D20 PDF:** white page, teal only as rules and chip borders, text in the
darker teal or ink of D10, and no element that needs a printed background to
be read. The first page is a report cover: light-background logo and report
title with the scan date over a thin teal rule, then the scan details, the
tiles and the distribution bars. Charts and the table use the print variants;
rows, cards and charts carry `break-inside: avoid`, and a second band chart
that does not fit the page moves to the next one. The browser's own header
and footer are suppressed as far as CSS allows: `@page` keeps a margin and
places our footer ("Created with Glimta", the scan date, "page x of y") in
the `@bottom-center` margin box where the engine supports it; a one-line tip
in the toolbar says to turn off "Headers and footers" in the print dialog
where it cannot. The table stays in A4 portrait unless it measurably overflows
at 8 pt, in which case only its pages switch to landscape and the report says
so. No sponsor in the PDF; masking as in D13 and D16.

**D21 Tests and artifacts:** the Phase 1 tests stay; a contrast test covers
the screen and print tokens; CI uploads screenshots of the sample fixture at
1280 px and 390 px and the print PDF rendered to PNG pages (poppler); DOM
assertions check the chart viewBox ratio, the smallest SVG font size, that no
two label boxes overlap and that no header breaks inside a word. A subagent
that did not write the code reviews the screenshots, the PDF pages and the CSS
for privacy, CSP, accessibility, print contrast, overlaps, overflow and
invented data; its findings are fixed before the phase closes.

## Phase 1.5 implementation notes

### D14 - the accent is the brand teal, not the application's blue

The application's `--accent` (`#6fb3d2`) is used for its own controls; the
brief asks for the teal accent, and the logo, favicon and wordmark are
already teal. Every other token is the application's, byte for byte. The
dataviz validator was run on the three signal-class colours (teal, warn,
dim) against the panel surface: the colour-vision separation and the
contrast checks pass; the lightness-band and chroma checks it also applies
are for categorical palettes, and strong/fair/weak is an ordered scale whose
weakest step is meant to recede, so those two are not applied. The stroke
patterns carry the class in any case.

### D15 - the fonts in the bundle

`src/assets/fonts/` holds four WOFF2 subsets (DejaVu Sans and DejaVu Sans
Mono, regular and bold, about 140 kB together) made with the command in D15
from the `fonts-dejavu-core` 2.37 files. `index.html` preloads all four so
the fonts arrive with the page: without the preload the bold and mono faces
were fetched the moment a file was opened, and the "zero requests after
opening a file" test (D2) saw them - same-origin and harmless, but the test
means what it says.

### D16 - the local time

The scan time is `Intl.DateTimeFormat` in the viewer's zone, assembled from
parts so every locale gets `YYYY-MM-DD HH:MM:SS GMT+N`, with the file's stamp
beside it "as written". The browser tests pin `timezoneId` to Europe/Berlin
so the assertion is the same on every machine. A masked report shows the
stamp as written only: the zone would say where the report was printed,
which is a fact about the person, not the scan (review finding).

### D17 - the band counts

The per-band tiles count by `bandOf`: the file's `band` field, and when it
is missing or unrecognised, the band the primary frequency falls in - the
same rule that assigns a network to a chart.

### D18 - the viewBox follows the container

The chart's viewBox width is the measured container width (capped at 960),
so one viewBox unit is one CSS pixel and an 11-unit label is 11 px at every
width; the height follows from the ratio (16:7, or 4:3 below 600 px) with a
220 px floor. A fixed viewBox scaled to a narrow container would have shrunk
the text with it. The charts are re-rendered when the container's width
changes (ResizeObserver) and for print at the page width (688 px: A4 minus
the 14 mm margins at 96 dpi). The axis break threshold is 150 MHz: the Linux
fixture's 5 GHz networks at 5170-5250 and 5490-5530 MHz are 240 MHz apart
and get one. Labels are placed strongest first, lifted in 14 px steps with a
leader line, estimated at 7 px per character; a browser test measures the
real boxes with `getBBox` and refuses any overlap.

### D19 - the sticky header sticks to its box

The table scrolls sideways in its own box on every screen where it does
not fit, and `position: sticky` on a header inside a scrolling box sticks
to that box, not to the page. On a window wide enough for the whole table
the header sticks to the page as the brief asks; where the table scrolls,
it does not. The alternative (no scroll box) breaks the page sideways on a
phone, which the brief forbids.

### D20 - measured: the table turns its pages to landscape

At 8 pt with every column present (the Linux fixture) the table needs about
970 px; an A4 portrait page with the 14 mm margins offers 659 px. Chromium
does not overflow: it scales the whole page down to fit, text included, so
the table would have printed under 8 pt. The table card, the notes and the
footer line therefore carry `page: landscape` (`@page landscape { size: A4
landscape }`, 12 mm margins), and only those pages turn; in print the
signal cell stacks its word under the number so the table keeps about
100 px of room (CI's Chromium measured 30 px more than the local browser). The charts stay portrait at the
full page width. A browser test checks the named page and that the table
fits the landscape width without a word broken.

### D20 - what the print dialog does and does not let us control

- **Our footer** ("Created with Glimta · Scan date ... · page x of y") is
  an `@page { @bottom-center }` margin box inserted through the CSSOM (the
  CSP's `style-src 'self'` does not restrict `insertRule`). Chromium keeps
  it (margin boxes shipped in Chromium 131): the sample PDF carries "page 1
  of 3" in its extracted text. Firefox drops the nested rule while parsing;
  the viewer detects that and shows an in-flow footer line at the end of the
  document instead, without page numbers (`tests/e2e/print-firefox.spec.ts`
  logs `firefox margin boxes: false`).
- **The browser's own header and footer** (title, date, URL, page number)
  are drawn into the page margin by the print dialog when "Headers and
  footers" is ticked, in both engines, on top of whatever CSS put there. A
  PDF made with that option on shows them beside ours. The only CSS that
  removes them is `@page { margin: 0 }`, which also removes the margin our
  own footer lives in and lets content run to the paper's edge, so it was
  not used. The toolbar carries the one-line tip the brief asks for.
- Playwright's `page.pdf` is Chromium only. Firefox is checked with the print
  media emulated: white page, controls hidden, masked names, 8 pt floor.
- The PDF's metadata title is `document.title` ("Glimta Web"), never the
  file name (checked with `pdfinfo`).

### G4 - the independent review

A subagent that had not seen the code reviewed the screenshots, the PDF
pages, the stylesheets and the fixture. Fixed from its findings: one masker
per render so a masked token names the same network in the tiles, charts
and table (the three sections had their own token maps; a test now checks
the connected network's token across all three); the `@page` footer rule
is replaced on every render, so the date follows the file that is open;
leader lines are drawn under every label; distribution-bar labels on the
patterned segments use the text colour with a halo (the dark-on-mid-teal
label was 3.2:1); eight fill patterns instead of five; a fade at the edge
of a table that scrolls; the vendor qualifier ("inferred", "*") as its
own chip outside the ellipsis; the chart's outer `role` is `group`; the
smallest screen text is 0.8 rem (11.2 px); control borders at 3:1
(`--control-border`, checked by the contrast test); SVG keys in the pills
and a second sample PDF written without backgrounds; the masked report's
time as written only; no text halo in print (a stroked run was extracted
twice from the PDF); kB means 1000 bytes; the legend wording no longer
claims -60 dBm twice; the Dropbox button is secondary; the print tiles grid
fits any number of tiles. Left as recorded in `backlog.md`: a horizontal
nudge before lifting a label, a wider table on wide screens, the untagged
PDF.

### D21 - the artifacts

`playwright-artifacts/` (ignored by git, uploaded by CI as
`screenshots-and-pdf`) holds `screen-1280.png`, `screen-390.png`,
`open-1280.png`, `open-390.png`, the masked sample PDF and its pages as
`pdf-page-N.png` (poppler, 80 dpi), and the same PDF printed without
backgrounds (`...-no-backgrounds.pdf`, pages `pdf-nobg-page-N.png`). CI installs `poppler-utils`; without it
the PDF text and page checks skip, visibly, rather than pass.

## Phase 2a decisions

Phase 2a brings the viewer to the shared contract rev 11 and design tokens
revision 2, adds snapshot bundles, the shared vocabulary, Linux-identical PDF
masking, a demo, privacy tests and the preparation for `web.glimta.app`. Out
of scope (brief): zip import (contract section 7a is not written), the
Google Drive picker, auto-scan sessions, walk-tests, other UI languages. Facts only:
nothing is shown that the contract does not let a reader derive.

**D22 Sources of truth.** `schema/` holds byte copies of the contract
(`shared-export-schema-v1-draft.md`, rev 11, sha256 `5a415a1f...a8fdc`), the
design tokens (`design-tokens-v1.json`, revision 2, `40c9054f...6163b`) and
the Linux `oui.tsv` (`7827b1a1...87f62`, the hash contract 5.5 names). The
brief names the hand-over folder (a shared folder outside any repository,
where the Glimta projects deliver files) as their source; that folder holds only the
samples, so the files were copied from the one place where bytes with exactly
those hashes exist: the `contract/` folder of the Glimta for Android
repository (a byte-copy folder by its own README). The hash is the identity; this is recorded as a deviation. The
contract is not frozen, so `schema/PROVENANCE.md` records revision and
sha256 and `scripts/check-provenance.mjs` fails CI when a vendored file does
not match. The same check covers the logos, the favicon and the handoff
samples (`fixtures/handoff/PROVENANCE.md`; the handoff READMEs are not
copied, their sha256 are `3a201454fdee576d8263b88a416d9fcbeb6affa15f45101181a235123239f303`
(linux) and `122a9bf3757f4cb4590de4d164af4bc96768704b30ed3d53d4654ebb2191cad1`
(android)). `NOTICE` carries the Linux NOTICE's IEEE paragraph with this
repository's path and its sentence that the Glimta name and logo are not
covered by the Apache licence. The logos were already byte copies of
`packaging/icons/svg/`; the `data:` favicon is replaced by the files from
`packaging/icons/favicon/`.

**D23 Reader, contract rev 11.** One scan record (section 3, `schema_version`
3 only) is read field by field into five states: a value; `null`
(unread); key absent (not recorded); listed in `not_available_fields` (not
collected); listed in `not_applicable_fields` (not applicable). A field
listed in either list that carries a non-null value in the same scope makes
the file invalid (section 4.1; `not_applicable` strictness leaves the
backlog). `null` beside a listing is the listing, so Linux's
`center_freq2_mhz: null` never conflicts. Section 4.3's reader rule: a BSS's
`not_applicable` claim for `mld_address` / `mlo_link_id` in a record where
no BSS carries the `mld_address` key is read as no claim. Closed lists
(platform, band, `channel_source`, `center_source`, `generation_basis.*`,
security labels incl. `WPA/<label>`, `mfp`, `group_cipher`, suite names,
`vendor_basis`, generation 4..7) are checked; a value outside its list is
shown as "unknown" (suites: "unknown suite" with the raw code) and the file
is kept (principle 4). Unknown keys are ignored and named in the notes.
Band falls back to section 5.1a's limits (2401-2495, 5150-5924,
5925-7125 MHz) only to place a network on a chart when the file has no
usable `band`; the table shows the file's field. `ssid_hex` is shown as the
hex of the raw name bytes; `ssid: null`, not hidden, no `ssid_hex` is "name
not received" (3.3). Several `associated: true` are accepted (MLO) and all
are shown. Security: the file's label is shown as written; 5.3a is used to
explain a null label from `akm_suites` (an RSN AKM set with no recognised
label, or no RSN at all), never to override a label; 5.3c's consistency is
derived from the labels and bands of the user's own network and shown with
its reason. `last_seen_boottime_s` is never shown as a clock time.

Linux 0.1.0 files (section 9): a record is read as a Linux 0.1.0 file when
`source_platform` is `linux` and it carries none of the 0.2.0 features
(`not_*_fields`, MLD keys, `ssid_hex`). This is used only for words, never
for values (the L9 numbers are the items of the Linux project's section 9
notes, not in this repository): `center_freq2_mhz: null` is no claim (L9-4); a hidden BSS may
also be one whose SSID element was not received (L9-8, L9-11); an SSID
holding iw's escape text is shown as written and not decoded (L9-9, L9-21);
a BSSID not in lower case with colons is shown as written (L9-23). Every
other L9 item concerns what Linux does, and the reader follows the contract.

**D24 Vendor, contract 5.5.** A vendor written in the file is shown as
written with its basis. A file without `vendor` (Android, section 8) gets
the viewer's lookup, done per record exactly as 5.5: global BSSIDs 36, then
28, then 24 bits, multi-owner names joined with " / "; a locally
administered BSSID is never looked up itself and borrows a name only when
the global BSSIDs of the same scan with the same key (octet 4, octet 5,
octet 6 & 0xF0) give exactly one distinct name. A derived name is labelled
"from address" (and "inferred" when borrowed), distinct from a name the file
carries. A lookup with no result is a dash whose tooltip says why (no
registry entry; locally administered with no single sibling): the word
"unknown" is reserved for unrecognised codes (D25).

**D25 Shared vocabulary.** Exactly the tokens' `shared_words`: `null` ->
"unread"; key absent -> "not recorded", an em dash in the dense table with
the word in the cell's tooltip and in a legend under the table;
`not_available` -> "not collected"; `not_applicable` -> "not applicable";
"unknown" only for an unrecognised closed-list value. A null `security`
beside `encrypted: true` is "encrypted, type unknown" (the tokens'
`also_used` phrase). The notes, the tiles and the PDF use the same words.

**D26 Shared tokens.** The palette is the tokens' (revision 2), and the UI
accent is `--accent` `#6fb3d2`; the brand teal `#30d5c8` appears only in the
logo files. This supersedes D14's recorded deviation. On white the accent
fails 4.5:1, so print uses a darker accent ink (`#24617d`) and accent rules;
contrast tests cover both themes. Spectrum: a network's colour identifies
its BSSID, never its signal: hue = first four hex digits of SHA-1(bssid)
mod 360, bells `hsl(h 70% 55% / .13)` (`.06` when overlapped), strokes
`hsl(h 75% 66%)`, unknown width a dashed stem with a ring `hsl(h 70% 66%)`,
table dot `hsl(h 70% 62%)`; identical bells in one band (same low edge,
high edge and signal) are spread: members in ordinal BSSID order, hue
`base + i * (360 div n)`, dash `[9, 9(n-1)]` offset `9i`; stems are never
spread. The known 0.2.0 weaknesses are reproduced, not fixed. SHA-1 is a
small synchronous implementation checked against the tokens' six test
vectors (WebCrypto is asynchronous and the render is not). Name labels and
the tooltip stay as the second cue, so identity is not carried by colour
alone (the tokens list hue-only identity as a Linux deviation). In print the
strokes use 38 % lightness so they hold on white. Signal: the shared class,
`>= -60` 4 bars ok, `>= -70` 3 bars ok, `>= -77` 2 bars warn, else 1 bar
bad, `null` no bars; the number is always shown in the text colour; the
accent is never a class colour. This replaces D14/D18's strong/fair/weak
classes and their stroke patterns. SSID display: every character the tokens
list (Cc, U+202A-202E, U+2066-2069, U+2028, U+2029, U+200E, U+200F,
U+061C) is shown as a boxed `U+XXXX` code in the monospace font, a leading
or trailing space as a faint U+2420, with the note "name contains control
characters"; where a box cannot be drawn (SVG text, tooltips, the print
footer) the plain form `<U+202E>` is used. The file's value is never changed.

**D27 Snapshot bundle (section 7).** A JSON object with a `kind` key is a
bundle; `kind: "snapshot"` with `bundle_version: 1` is read, any other kind
or version is refused with a message naming it. `meta.site` (`id` + `name`,
strings), `started_at`, `ended_at`, `warmup_scans` (a whole number >= 0) and
`scans` (an array) are required; `meta.area` is optional and its absence is
shown as "No area". Each scan is read with the single-scan reader. The
contract does not say what a reader does with one invalid scan, so the
bundle opens, that scan is listed as invalid with the reader's reasons and
cannot be opened, and every other scan stays usable; the statistics say how
many scans they cover. A bundle whose every scan is invalid is refused.
Scans are kept in file order; a scan out of time order is said in the notes,
not re-sorted. `warmup_scans` larger than the scan count is said in the notes
and every scan is then warm-up.

**D28 Freshness and statistics (section 6).** A sample is fresh when its
BSS was absent from the previous scan, or its `last_seen_boottime_s` is
greater than in the previous scan. The previous scan is the previous scan
of the bundle, warm-up included (warm-up scans are the reference, never a
sample). When the BSS was in the previous scan and either scan lacks
`last_seen_boottime_s`, freshness cannot be decided; such a sample is not
used and the row says so (the tokens' "a sentence instead of a number").
Statistics cover non-warm-up scans only: seen in x of N scans (N = valid
non-warm-up scans); min / median / max over fresh samples with a signal;
one fresh sample is one value, never a range; no fresh sample reads "seen,
current signal could not be read". An invalid scan is not part of N and
breaks the freshness chain (the next scan has no previous scan).

**D29 Snapshot view.** A header card (site, area or "No area",
started/ended in local time with UTC in a tooltip, duration, scan count,
warm-up count), a scan list (time, network count, a "warm-up" tag, an
"invalid" tag with reasons) whose entries open the existing single-scan view,
and an overview: one SVG line chart of each network's signal over the scans
(same geometry, text size, tooltips and keyboard focus as the spectrum;
lines in the network's spectrum hue, every line labelled; fresh samples as
filled dots, repeats as rings; warm-up scans drawn in a dimmed band) and a
table per network (seen in x of N, min / median / max). The notes say that
warm-up scans are drawn but excluded from every statistic. Single-scan files
open exactly as before.

**D30 PDF masking, mirroring `glimta/core/anonymise.py`.** One masker per
document, seeded in file order (every scan of a bundle, warm-up included,
then every network in order) before anything renders, so a token names the
same thing in tiles, charts, tables and every scan: SSIDs -> `network_<n>`
by first appearance; a hidden BSS, or one whose `ssid` is null, takes its own
per-BSSID token from the same counter (Linux `Mapping.hidden_token`); BSSIDs
-> `ap_<n>` (no OUI kept); interface names -> `card_<n>`; site and area names
-> `area_<n>` (one token per distinct name); the file name is left out.
Beyond `anonymise.py`, by the brief: vendor names and the locally
administered flag are dropped from the masked PDF (Linux sends the vendor);
`ssid_hex` is masked exactly like `ssid` (contract 3.3); `mld_address` ->
`mld_<n>` (contract 4.3 names that token); `source` is reduced to its kind
before the first colon, as `anonymise()` does; a MAC embedded in any other
free text is removed. Masking stays on by default.

**D31 Demo.** "Try a demo" on the empty state and `/?demo` open a
same-origin static file named in `site.json` (`demo.path`); the file lives in
`public/demo/`, so swapping it is a config change plus the new file. For now
it is the handoff `linux/contract-snapshot.json`, as the brief says. That
file keeps real vendor prefixes (I2 asks to keep such files out of
screenshots and the demo): the brief's explicit F1 is followed, the tension
is reported as an open question, and the screenshots use synthetic files
only. The Android sample derived from a real scan (the one with raw IEs)
is never the demo, a screenshot or quoted in a document (a test checks the
config, the screenshot spec and the docs).

**D32 Footer and Dropbox.** Footer links come from `site.json`
(`glimtaUrl`, `privacyUrl`, `termsUrl`; an empty value hides its link;
`sourceUrl` stays empty). The Dropbox Chooser keeps `extensions: [".json"]`
and gains the hint "Glimta for Android saves to Apps/Glimta in your
Dropbox."

**D33 Browser storage.** The viewer stores nothing: no cookie, no
`localStorage` / `sessionStorage` entry, no IndexedDB database, no Cache
Storage entry on its own origin, checked after load, after opening a file,
after the demo, after preparing the PDF and after clicking "Open from
Dropbox".

**D34 Host-dependent values.** Every absolute URL lives in `site.json`,
`sponsors.json` or the CI configuration. The post-deploy check reads its base
URL from the repository variable `SITE_URL` when set, else from the
deployment output. Attaching `web.glimta.app` is prepared on a separate,
unmerged branch (`wrangler.jsonc`: a custom-domain route and
`workers_dev: false`); the manual steps are in the Phase 2a report.

**D35 Tests.** Golden tests read every handoff sample (sha256 checked) and
assert the reading the contract gives; the reader, the bundle, the vendor
rule, the hue rule (the tokens' test vectors), the masker and the vocabulary
have unit tests; the browser suite adds the storage test, the demo, the
snapshot view and the masked snapshot PDF (no SSID, BSSID, OUI prefix,
vendor name, interface name, site or area name, or file name in its text).
CI screenshots: a single scan, the snapshot overview, a snapshot scan, at
1280 and 390 px, and the masked PDF pages. A separate reviewer that did not
write the code checks contract conformance, vocabulary, masking parity,
privacy tests, the CSP and accessibility; its findings are fixed.

## Phase 2a addendum (contract rev 12, zip import)

The addendum makes contract rev 12 (sha256
`3dcd6d7c17ea93d0e11aa5243f328ecd7c56ac09e35918d85bc526f9b9e8af84`, 45279
bytes) the reference and brings zip import into scope. The file was not in
the hand-over folder (nor anywhere else on the development machine) while this work was
done, so `schema/` still pins rev 11 by hash and the work below follows the
addendum's own summary of section 7a and section 6. Re-vendoring rev 12 and
checking against its exact text is in `backlog.md`.

**D36 Zip import (section 7a per the addendum).** A zip is told by its
local-header signature (`PK\x03\x04`), never by name or MIME type, from the
picker, a drop or Dropbox (whose Chooser now offers `.json` and `.zip`). It
is a section 7 snapshot split into files: a required root `manifest.json`
(the section 7 object with `scan_files`, entry names in time order, instead
of `scans`) and one complete section 3 record per entry; it opens in the
snapshot view, PDF and masker of D27-D30. Container rules: root entries only,
no directory entries, no nested archive (by name or by content signature),
deflate or stored, bits 3 and 11 supported, an encrypted entry, ZIP64 (an
EOCD at its limits, a ZIP64 locator or extra field) or a duplicate name
refuses the file, extra fields, timestamps and comments are ignored, CRC-32
and the central directory size are checked after inflating. Limits are
counted on real output while inflating and stop the read at once: 512
entries, 8 MiB per entry, 64 MiB in total; the 25 MB input limit stays.
Refusals name the rule: manifest missing or invalid, an entry not listed, a
listed entry missing, any container rule. A scan entry that is not JSON or
not a valid record is skipped and counted, as in D27; no valid scan refuses
the file. A bundle version above 1 is refused as made by a newer Glimta (the
JSON bundle gets the same message). No library: the central directory is
parsed in `src/reader/zip.ts` and deflate is the browser's
`DecompressionStream('deflate-raw')`; without it the page says the browser
cannot open zip files. Test zips are built by `scripts/make-zip-fixtures.mjs`
from the synthetic handoff Linux bundles (nothing is committed as a binary).

**D37 Presence (section 6, addendum R2).** A BSS missing from a scan is never
shown as gone. A network's presence across a snapshot is the number of
counted (valid, non-warm-up) scans with a fresh sample of it, "in x of N
scans" under the heading "Fresh samples"; this replaces D29's "seen in x of N
scans". Statistics are unchanged (fresh samples only).

## Phase 2a addendum 2 (launch) and addendum 3 (contract rev 13)

Addendum 3 makes contract rev 13 (sha256
`6bdc78bf7028b95429e62f813ba4864d274770eea3ece5fd6b88d7aae5e9b67f`, 45773
bytes) the reference. Like rev 12, the file was not in
the hand-over folder while this work was done: `schema/` stays pinned to rev
11 by hash, and R4-R7 below follow the addendum's own text. Re-vendoring is
in `backlog.md`.

**D11 superseded - language (L1).** The viewer stays English only. Every
string stays in `en.json` behind the i18n layer; no other language is
planned.

**D38 Demo (L6; supersedes D31's file).** The demo is generated by
`scripts/make-demo.mjs` into `public/demo/demo-snapshot.json`: one invented
network - SSIDs office, lab, guest and one hidden network on 2.4, 5 and
6 GHz (office as three MLO links of one MLD) - in five scans 8 s apart, the
first a warm-up; site "Demo site", area "Room A"; every address
`02:00:00:00:00:xx` (locally administered), so no vendor prefix is real and
the vendor column has nothing to show (it is left out and named in the
notes). It is Android-shaped with raw IEs, valid by the contract; the hidden
BSS is missing from one scan and one guest BSS is a cache repeat in another,
so section 6 has something to show. `tests/unit/demo.test.ts` reads it with
the reader and fails if the file differs from the script's output. The
screenshots use it and a synthetic single scan only. A shared demo-network
file from the handoff folder would be a `site.json` change.

**D39 Footer links (L3; supersedes D32's list).** From `site.json`
`links`: "Glimta" (glimta.app), "About the viewer" (glimta.app/web),
"Privacy" and "Terms" (glimta.app/privacy, /terms), the support address as a
`mailto:` link, "Source" (empty, hidden). Privacy and Terms show only when
`legalPagesLive` is true; it is false until those pages are published. To
flip it: set `"legalPagesLive": true` in `site.json`, commit, merge; the
browser test reads the flag and expects the two links then.

**D40 404 (L4).** `public/404.html` with its own stylesheet (`404.css`, the
viewer's tokens; no script, no inline style) is served for unknown paths by
Workers static assets (`not_found_handling: "404-page"`, status 404). The
`/*` rule in `_headers` covers it, so it carries the same headers; the local
server does the same, a browser test checks status, headers and the link
back, and the post-deploy check fetches an unknown path too.

**D34 superseded in part - the domain (L2).** `wrangler.jsonc` attaches
`web.glimta.app` as a Workers custom domain (`routes`, `custom_domain:
true`) with `workers_dev` still true; the post-deploy check targets
`https://web.glimta.app` (the repository variable `SITE_URL` overrides it)
and `PW_BASE_URL` runs the browser suite against the live site. Only after
the live checks pass does a separate change set `workers_dev: false`.
Verified 2026-11-22 on the deploy of `c3ae0af`: the custom domain was
attached by `wrangler deploy` with the existing API token, the post-deploy
check passed on `https://web.glimta.app`, the eight security headers were
identical on both hosts, the 404 returned status 404, and the privacy,
viewer, snapshot, 404 and Dropbox specs passed against the live site on
Chromium and Firefox (50 tests). `workers_dev: false` followed in its own
pull request.

**D42 Browsers (L5).** The whole browser suite runs on Chromium, Firefox and
WebKit in CI. Tests that write a PDF (`page.pdf`) are Chromium-only and skip
on the other two, which check the print media instead (Firefox's own spec,
and the storage test renders the print media on all three). WebKit cannot be
started on the development machine (three system libraries are missing and
installing them needs root), so it is exercised in CI only. A check on a
real Safari (macOS or iOS) is still manual (docs/LAUNCH.md). Engine-specific,
found by the suite: WebKit has no CSS named pages, so the networks table
cannot move to landscape pages there (D20) and prints on portrait pages,
where it is wider than the page; the landscape test skips with that reason on
WebKit (its computed `page` is empty, although `CSS.supports` says yes). Firefox keeps no
`@page` margin boxes (D20, unchanged). Everything else - zips through
`DecompressionStream`, the demo, the print media, zero network, storage -
passes on all three.

**D41 Manifest, order, names, statistics (addendum 3, R4-R7).** A JSON
object with `scans` is a section 7 bundle and one with `scan_files` a zip
manifest; both, or neither, is invalid, and a manifest opened on its own is
refused with "This is the index file of a Glimta zip - open the .zip
itself." (`scans` in a zip's manifest is refused too). Scans keep the order
the producer received them everywhere - list, chart, freshness, PDF - and
are never re-sorted by `scanned_at` (a scan stamped earlier than the one
before is said in the notes). Zip entry names come only from `scan_files`
and must be printable ASCII, end in `.json`, hold no `/` or `\`, not start
with `.`, be at most 100 characters and unique ignoring case;
`manifest.json` is reserved; any violation refuses the zip. Section 6: the
statistics are min / max / mean over fresh samples (mean to 0.1 dB), not
the median of D29; presence and the other rules of D37 stand.

### I4 - the independent review

A subagent that did not write the code reviewed the branch against the
contract, the tokens and `anonymise.py`. Fixed from its findings: deflate is
fed in 4 KiB slices with backpressure, so the 8 / 64 MiB limits stop the
inflating itself (a 256 MiB bomb with a lying central directory is refused
in milliseconds; a declared size over a limit refuses the file before
inflating); after an invalid scan a sample is fresh only when its
`last_seen_boottime_s` grew since the last valid scan, otherwise undecided
(D28 amended: an invalid scan no longer makes every next sample fresh); a
network seen only in warm-up scans has no statistics row; the missing-width
words name the actual state; an unrecognised band is "unknown"; "freshness
unknown" became "fresh or repeat cannot be told"; a vendor without a basis
no longer claims one; a `vendor` listed as not available or not applicable
keeps that claim instead of being derived; `ssid: null` with no `hidden` key
is "unread", not "name not received"; the undecided ring has a legend
entry; the storage test catches every write as it happens and asserts no
request while the PDF is prepared; a masked report sorts by SSID or BSSID in
token order and dates itself as written. Left as recorded: a `null` beside
a listing is read as the listing (D23); `null` where the contract says
"never null" is read as unread without a note; the printed scan report's
headings stay at h2 under the report heading.

## Phase 2b (contract rev 13 vendored, Safari print)

**D43 Contract rev 13 vendored (supersedes the rev 11 pin of D22).** The
full text of rev 13 reached the hand-over folder as `shared-export-schema-v1-draft.md`
with exactly the announced sha256 (`6bdc78bf...9b67f`, 45773 bytes) and is
now `schema/shared-export-schema-v1-draft.md`; PROVENANCE and the CI hash
check pin it. Rev 12 was never vendored. Against rev 11 the text changes
sections 2 (a snapshot-zip row), 6 (presence over the bundle), 7 (`scans`
required, order as received and never re-sorted, "Reading" fixed), 7a (new)
and 11 item 2. The reader was checked against the exact text of 3.3, 4.3,
5.5, 6, 7 and 7a: D27, D36, D37 and D41 already implement it (they were
written from the addenda). One difference was found and fixed: under the
4.3 reader rule an unsupported MLD `not_applicable` claim was already read
as no claim field by field, but the notes still listed it as "not
applicable"; the reader now drops it from the record's and the BSS's
`notApplicable` lists as well. The 5.5 sibling rule was compared with the
Linux code (`glimta/core/vendor.py`): a global sibling without a table name
adds no name there either. The bundle-version message stays: an integer
above 1 is "made by a newer Glimta"; any other value (0, a string) is named
as not known, which is still a rejection and does not claim a newer writer.
The handoff samples stay as written against rev 11; their reading under rev
13 is unchanged.

**D44 Portrait print where named pages are missing (supersedes D42's "prints
on portrait pages, wider than the page").** Support is detected as the test
of D42 does, by the computed style: at start the page puts a hidden probe
with `page: glimta-probe` (a screen rule in `app.css`, so it computes under
screen media where `beforeprint` runs) and reads `getComputedStyle(...).page`;
WebKit computes nothing, and `<html>` gets the class `no-named-pages`. The
landscape rule of D20 applies only without that class. With it, the printed
networks table is built in a portrait form: the fourteen columns stack into
six - name; BSSID with vendor and MLD under it; band, channel and width;
signal (bars over the number); security with MFP, generation and features;
stations and utilisation - each stacked line after the first carries its
column title as a small label, so nothing is dropped and no note is needed.
A value keeps its unit on one line; vendor, MLD, security and feature lines
wrap at spaces. A name of up to 20 characters stays on one line (no break at
a hyphen); a longer one wraps at spaces, with D20's last-resort break. Text
stays at 8 pt, chips in print tables included (they were 7.5 pt). A browser
test forces the class on Chromium and Firefox, checks it is set by detection
on WebKit, sets the portrait content width (688 px) and checks that the
table and every cell fit without overflow on the Linux and showcase
fixtures; it saves `print-table-<engine>.png` into the CI artifacts. On
Chromium a forced-class `page.pdf` is checked to be portrait A4 with the
table's last column in its text. Test infrastructure: the first CI runs of
this branch lost one WebKit `page.goto` each (the request for `/` never got a
response); the local server now keeps idle keep-alive sockets for 120 s
instead of Node's 5 s, so a browser never reuses a socket the server is
closing.

## Legal pages

**D45 Privacy and Terms in the footer (D39's flag flipped).** On 2026-11-25
`https://glimta.app`, `/privacy`, `/terms` and `/web` each returned HTTP 200
with an HTML page, with no redirect (`curl -L`), so `legalPagesLive` is
true and the footer shows Glimta, About the viewer, Privacy, Terms and the
support address. Every link target answered, so no link was hidden; a
target that stops answering is hidden by emptying its value in `site.json`.
There is no Refunds link: the viewer sells nothing. The footer test pins the
flag to true and the five links in that order.

## Android phone zips

**D46 The phones' own section 7a zips are golden fixtures; the reader is not
changed to fit them.** On 2026-11-26 the Android side handed over two zips
written by Glimta for Android 0.1.10 (commit 0b99df5) on a Pixel 8 Pro
(Android 17, 3 scans) and an Xperia 1 IV (Android 13, 1 scan), from the
app's synthetic test fixture. Their sha256 matched the announcement and the
README, the content is synthetic (`02:00:00:...` addresses, invented
names), and the container is the announced one: deflate, flags 0x0808 on
every entry, a 9-byte `UT` extra field (0x5455) on each Xperia entry and
none on the Pixel's, `manifest.json` first with `scan_files` in entry order.
Both are byte copies in `fixtures/handoff/android/`, pinned in
`fixtures/handoff/PROVENANCE.md`, and `tests/unit/golden.test.ts` holds
their reading: they open, the scans come in `scan_files` order and none is
skipped, no warm-up (`warmup_scans: 0`), and every BSS gives no vendor under
5.5 (locally administered, no global sibling). A browser test opens both.
Had one been refused, the rule of 7a it broke would have gone back to the
Android side. The manifest-less pre-7a zip stays as the must-reject sample.

## Licence

**D47 (withdrawn, never in force).** A closed-source proposal was drafted
as D47 in pull request #12 on 2026-12-02: the viewer proprietary, the
repository private for good, `LICENSE`, `CONTRIBUTING.md`, the DCO rule, the
"Apache-2.0" footer label and `links.source` removed. On 2026-12-03 Arda
withdrew it; #12 was closed without merging. The number stays with that
draft and is not reused.

**D48 The viewer stays Apache-2.0; the repository goes public; the
third-party notices are kept.** Decided by Arda on 2026-12-03. Everything
D47 would have superseded stands as it was: Apache-2.0 `LICENSE`,
`CONTRIBUTING.md` with the DCO sign-off, D22's sentence that the Glimta name
and logo are not covered by the licence, the "Apache-2.0" footer label, and
D39's `links.source` (still empty, so the "Source" link stays hidden until
the repository is public). glimta.app's statements that the viewer is open
source under the Apache License 2.0 are correct again.

Kept from the draft, because an open-source viewer needs it too:

1. `NOTICE` keeps the Apache structure (name, copyright, licence paragraph)
   and gains the full third-party entries: the IEEE vendor-name tables, the
   DejaVu subsets with the Bitstream Vera licence text, the Figtree-based
   wordmark with the SIL OFL 1.1 text (the font is not shipped, only the
   letters as paths), the one Vite helper in the bundle (MIT), and the
   Dropbox Chooser named as not shipped.
2. `public/licenses.html` (with `licenses.css`; same origin, no script, no
   inline style, covered by the `/*` rule of `_headers`) shows the same
   notices to users and says the viewer is Apache-2.0. The footer links it
   as "Licenses", in a new tab so an open file is not lost. A unit test
   compares the licence texts of `NOTICE` and the page; the post-deploy
   check fetches the page.

Making the repository public is Arda's step (account settings are out of
scope here); once it is, setting `links.source` is the change in this tree.

Implementation note (2026-12-03, after the first deploy): Cloudflare's
default HTML handling answers `/licenses.html` with a 307 to `/licenses`, so
the footer links `/licenses` and the tests and the post-deploy check use
that path; `scripts/serve-dist.mjs` does the same redirect and clean-path
lookup, and a browser test checks the redirect.

## Public repository

**D49 The repository is public; new commits are authored as Glimta.**
Decided by Arda; the repository was made public on 2026-12-04 (option (b)
of the public-readiness audit run after D48): the files on `main` were
fixed and the existing history stays visible as it is, with no rewrite.
The audit found nothing that had to be removed first; the six early
commits with `Claude-Session:` trailers and the personal author address on
older commits stay. Pull-request workflows from forks need approval for all
outside contributors (a repository setting, not in this tree).

1. `links.source` in `site.json` is `https://github.com/ardadonmezer/glimta-web`,
   so the footer shows "Source" (D39's empty-until-public rule is spent);
   the footer tests expect the link and the backlog item is gone.
2. From now on commits are authored and signed off as
   `Glimta <maintainer@glimta.app>`, set in this repository's local git
   config, never globally; `CLAUDE.md` carries the rule.
3. Internal-only references in `schema/PROVENANCE.md` and this file (the
   hand-over folder's path, the Android repository's folder name) are
   replaced by short English descriptions; the facts and hashes are
   unchanged. Vendored files are not edited: `schema/design-tokens-v1.json`
   still cites the Linux project's Turkish decision log by name.

## Phase 3 (open from Google Drive)

**D50 "Open from Google Drive" through the Google Picker, hidden behind a
flag.** A third `FileSource`, `src/sources/gdrive.ts`, built the way
Dropbox is (D6):

1. `site.json` carries `googleDrive: "hidden" | "on"` and the public
   identifiers under `google` (OAuth client ID of the Web client
   "glimta-web", the API key "glimta-web-picker", the app ID = Cloud project
   number, the scope). None of them is a secret: Google requires them in the
   page. It ships `"hidden"`: the button shows only when the URL has
   `?gdrive`, for Arda's manual test; nothing Google-related is loaded or
   rendered otherwise. Turning it `"on"` is a later, separate decision.
2. Click-gated: `https://apis.google.com/js/api.js` and
   `https://accounts.google.com/gsi/client` are added to the page only
   when the button is clicked. A browser test proves no request to any
   Google host before the click, with and without `?gdrive`.
3. The token: Google Identity Services' token model
   (`google.accounts.oauth2.initTokenClient`), scope
   `https://www.googleapis.com/auth/drive.file` only (no profile, e-mail or
   openid). The access token lives in one module variable of this tab, with
   its expiry; it is never written to storage, a URL or the console, and it
   goes to Google only (the Picker and the `Authorization` header of the
   download). A token within a minute of expiry is not reused. It is not
   revoked: `google.accounts.oauth2.revoke` withdraws the user's grant to
   the whole Cloud project, which Glimta for Android shares, so it would sign
   the user's phone out of Drive. The token expires by itself (Google issues
   it for about an hour); "Open another file" reloads the page once a Google
   script has run (the D6 rule), which also drops the token.
4. The Picker: `setAppId(project number)`, `setOAuthToken`,
   `setDeveloperKey`; one `DocsView` in list mode with folders shown (the
   user has to reach the Glimta folder), MIME types `application/json`,
   `application/zip` and `application/octet-stream` (a zip uploaded without a
   type), single selection. The hint under the button says where Glimta for
   Android saves.
5. The download: `GET https://www.googleapis.com/drive/v3/files/{id}?alt=media`
   with `Authorization: Bearer`, read as a stream and aborted as soon as it
   passes the 25 MB input limit (a `Content-Length` over the limit stops it
   before reading); then the same reader path as every source.
6. Errors are statuses, never thrown at the user: scripts not loaded, sign-in
   window blocked, sign-in cancelled or access not given, Picker cancelled
   ("Cancelled."), download failed (with the HTTP status), too large (the
   existing error box).

**D51 The CSP gains three Google hosts; the Picker's frame CSS is ours.**
Hosts, from Google's documentation (Picker, Identity Services) and checked
against the real scripts in a browser with this CSP (2026-12-04):

- `script-src https://apis.google.com` - `api.js` and the modules
  `gapi.load("picker")` fetches (`/_/scs/...`), all on that host;
- `script-src https://accounts.google.com/gsi/client` - the Identity
  Services library, exact path;
- `frame-src https://docs.google.com` - the Picker is an iframe from
  `docs.google.com/picker`;
- `connect-src https://www.googleapis.com` - the Drive download.

Not added: the GIS sign-in window is a pop-up, not a frame, and the token
model made no request from this page to `accounts.google.com/gsi/*` (the
`frame-src`/`connect-src`/`style-src .../gsi/` entries Google lists are for
the One Tap and button widgets, not used). `style-src` stays `'self'`:
the Picker injects two `<style>` blocks; one (about 10 kB) styles no element
of this page, the other only positions the dialog (`.picker-dialog*`), and
that rule is copied into `app.css`. The browser therefore reports two
blocked inline styles when the Picker opens; they are expected and harmless.
`Cross-Origin-Opener-Policy: same-origin-allow-popups` (already set) is what
the sign-in pop-up needs.

Open for the manual test: the page sends `Referrer-Policy: no-referrer`
and the API key is restricted by referrer (`web.glimta.app/*`,
`docs.google.com/*`). The Picker frame's own requests carry
`docs.google.com`; whether Google also wants the embedding page's
referrer could not be checked without a real sign-in. If the Picker reports
an invalid developer key, the referrer policy is the first suspect.

**D52 Referrer-Policy is `strict-origin` (supersedes "no-referrer" in D2);
the Google sign-in takes a second click.** Arda's manual test on 2026-12-04
(Safari, iPhone) ended in the Picker's "The API developer key is invalid",
the failure D51 left open. The API key is restricted to the referrers
`web.glimta.app/*` and `docs.google.com/*`; with `no-referrer` the requests
the page makes to Google (`api.js`, the Picker modules, the Picker frame)
carry no `Referer`, so the key cannot match. The key and its restrictions
stay as they are.

1. `Referrer-Policy: strict-origin` on every response (the viewer, the 404
   page, `/licenses`). Every request the page makes over HTTPS sends only
   the origin, `https://web.glimta.app/`: never a path or a query (so never
   `?gdrive` or `?demo`), and nothing at all to plain HTTP. Footer and
   sponsor links keep `rel="noreferrer"`, so following one sends nothing.
   The header test and the post-deploy check expect the new value on all
   three paths.
2. The first click on "Open from Google Drive" only loads the two Google
   scripts (still click-gated) and turns the button into "Continue with
   Google". The second click calls `requestAccessToken` synchronously,
   inside that click, on every engine: browsers that drop the user gesture
   across a script load (Safari blocked the first pop-up in the test)
   then open the sign-in window. The blocked-pop-up message stays as a
   fallback; it now names "Continue with Google". A reload ("Open another
   file") starts again from the first step.

**D53 Open from Google Drive is on; zip types widened; the post-deploy
check retries.** Arda's retest on 2026-12-04 passed: after sign-in the
Picker opened and an Android snapshot JSON from Drive rendered in Chrome
(desktop) and Safari (iPhone). A zip from Drive is not yet tested. The
privacy notice on glimta.app covers the viewer's Google Drive use.

1. `googleDrive` is `"on"`: the button shows for everyone. `?gdrive` stays
   harmless (it still shows the button and changes nothing else). The
   scripts stay click-gated (D50) and the sign-in stays on the second click
   (D52); the browser tests still prove no Google request before the click.
2. The Picker also lists `application/x-zip-compressed` and
   `application/x-zip`: Drive keeps the MIME type the uploader sent, and
   some uploaders send these for a zip. The list is a filter for what the
   Picker shows; a file is still told by its signature.
3. `scripts/check-deploy.mjs` runs its header and page checks up to five
   times, waiting 10, 20, 30 and 40 s between tries (about two minutes),
   and fails only if the last try fails. Twice a deploy was marked failed
   while Cloudflare still served the previous headers for a short time
   after the new commit was already live.

## UI corrections (layout and wording)

Approved by Arda on 2026-12-24. Layout and wording only: parsing, the
contract, the masking rules, the CSP, the headers and the Google and Dropbox
identifiers are unchanged.

**D54 Charts at full width (supersedes the 960 px maximum of D18).** The
chart cards and the legends under them have the same left and right edges as
every other card. The viewBox is still the card's measured inner width, so
one unit stays one CSS pixel and text and strokes do not scale; the ratios
(16:7, 4:3 below 600 px), the 220 px floor and the label rules stand, and the
charts get taller with the width.

**D55 The promo bar has no label (amends D9).** The line "From the makers of
Glimta" and its string are gone; the bar is the logo, the sentence and "Get
Glimta". A real sponsor is still labelled "Sponsor".

**D56 The open screen (supersedes the hints of D32 and D50.4).** One
dashed box as wide as the content cards, all of it the drop target: icon,
title, one line with the size limit from `MAX_FILE_BYTES`, and one inner card
per way in - this device, Dropbox, Google Drive, demo - each with a generic
icon, a title, a line and a button at the bottom. Four in a row, two by two
below 960 px, one column on a phone. The platform hints ("Glimta for Android
saves to ...") are gone: a file from any Glimta app can be opened from either
cloud. The status line moves into the card whose button was used, so a
loading, error or "Continue with Google" state stays there and the row grows
together. The click gating (D6, D50) and the second click (D52) do not
change. That the Dropbox and Google scripts load only after a click is said
on `/licenses` (a test pins it). "About the viewer" is glimta.app/web, a page
of another repository; the sentence it still needs is a change there.

**D57 The single-scan overview (supersedes the tiles of D17 and the
consistency tile of D23).** Row 1: Networks, 2.4, 5, 6 GHz and Strongest
signal as equal, centred tiles. Row 2: a full-width Connected card with the
network name, one section per link, and security. The verdict is
`securityConsistency` (5.3c) and nothing else:

1. consistent: "same on all N BSS", N being the 5.3c group, left out for one
   BSS and when the label was not read (an unread label is not "the same");
2. inconsistent: the label of the connected BSS (5.3c: the first associated
   one) and, in the warning colour, the BSSes 5.3c calls differing, by band
   and label; "(1 of 2 BSS)" when not the whole band differs. When the
   connected BSS is itself a differing one, the common label is named too;
3. expected_6ghz: what differs with "expected on 6 GHz", no warning colour;
4. unknown (own network hidden or its name not read): no security section.

MFP is not part of 5.3c. It is listed beside the label; when it differs in
the group, each value names its bands.

**D58 The snapshot overview's summary (amends D29).** It had no tiles but a
key/value card. The same facts are now tiles in the style of D57: file, site,
area, started, ended in one row, duration, scans, warm-up scans, skipped (if
any) and platform in the next. Nothing is added or dropped.

**D59 The networks table fits from 1200 px (amends D19).** From a 1200 px
wide window up, all fourteen columns fit the card with no sideways scroll:
"from address" and "inferred" sit under the vendor name, long names, security
labels and state words wrap, an MLD address may break after its third octet,
the cell padding is smaller. The BSSID stays on one line and the font size
is unchanged. Below 1200 px the table may still scroll in its own box.

**D60 Print keeps a light colour scheme (amends D20).** With "Background
graphics" on, Chromium painted the page margins in the screen's dark scheme;
`color-scheme: light` in the print styles makes the whole page white. The
overview's print spacing is a little tighter, so the first band chart still
fits on the first page of a typical report.

**D61 Vite 8.3.4 to 8.3.7.** The CI audit gate (D13) stopped on
GHSA-p4f5-76q4-ffq7, a critical flaw in Vite's development server when it is
exposed to the network. The published site is static and does not run that
server. 8.3.7 is the smallest fixed release; the gate stays as it is, and no
other direct dependency changes (Vite brings its own newer Rolldown and PostCSS).

## Contract rev 16

Approved by Arda on 2026-12-24. The viewer goes from rev 13 straight to rev
16; `schema_version` stays 3 and files written to an older revision still
open. Writer rules and the parsing of raw elements (3.5, 4.3, the vector
files) are not this viewer's. CSP, headers, OAuth scope and identifiers are
unchanged.

**D62 The contract file, source and interface (3.1).**

1. Vendored: sha256 `0b5ea11c...dfef4`, 65282 bytes, delivered inside the
   task message and accepted by its hash (`schema/PROVENANCE.md`).
2. The origins of `source` are a closed list (`iw`, `nl80211`,
   `wifimanager`, `wlanapi`, `mock`). Another origin reads "unknown", is
   named in the notes and never refuses the file. What follows the first
   colon is shown as plain text and not interpreted.
3. Masked, the interface is `card_<n>` and the source its origin alone, on
   every platform (D30 already did this; Windows aliases and "card 1" follow
   it). An unknown origin can be any text, so a masked report says "unknown"
   and leaves it out of the notes.

**D63 Freshness and delivery times (3.2, 6).** The test looks at the values
only, never at the platform, and only at a bundle (JSON or zip).

1. Met when every readable scan has two or more BSSes with a usable
   `last_seen_boottime_s` and the values of each scan lie within 10 ms, the
   limit included. A scan with fewer than two usable values proves nothing,
   so the test is not met. Null, missing and unusable values are skipped.
   Warm-up scans are scans of the bundle and are tested; a scan that cannot
   be read is skipped, as section 7 skips it. A bundle of one scan counts.
2. The spread is compared in whole microseconds (the unit the producers
   round to), so a difference of exactly 10 ms is not decided by floating
   point.
3. Met: "listed in N of M scans", min / mean / max over every listed scan
   with a signal, one kind of dot, no ring and no ring legend, and the one
   note on delivery. The words "fresh" and "repeated" appear nowhere, also
   not in class names or accessible names.
4. Not met: "reported as fresh in N of M scans", the contract's name for it.
   The column is called "Presence" in both cases.
5. M still leaves warm-up scans out (D27-D29). Section 7 keeps warm-up open,
   so there is no conflict.

**D64 Missing keys: `associated` and the element list (3.2, 4.4, 5.3c;
amends D57).**

1. Several BSSes may be `true`; `mld_address` never makes a link.
2. No `true`: no Connected card, no "connected" legend entry, nothing said
   about the connection. Files still write false where the link is not known.
3. Some `true` and the key missing (or null) on any BSS: the known links,
   without their number, and "Other links may not be recorded." The notes
   name the field as not recorded.
4. The security keys are read one by one; each missing one is "not
   recorded", never "no" or "none". `encrypted` and `security` both missing
   are "not recorded", not Open.
5. 5.3c does not say what a missing label is. Null stays a label of its own;
   a missing key is no claim, so that BSS is left out and counted in words
   ("same on 2 of 3 BSS, 1 not recorded"). No label left: no statement.
6. Contradictory values of older Android files are shown as written.

**D65 Numeric ranges (3.6).** A number outside its range, a bool, a string or
an infinity is "unknown": never clamped, never drawn, sorted, averaged or
used in the delivery test, and never a reason to refuse the file. The notes
name the fields. Read the same way although 3.6 does not name them: arrays,
objects and fractions in whole-number fields, `mlo_link_id` outside 0..14
(3.2) and a `generation` that is not a whole number. Such a value beside a
`not_*_fields` listing is no contradiction, as it carries no value. `NaN` is
not JSON; a file with it is still "not a JSON file".

**D66 Characters never printed raw (3.3).** U+061C, U+200E, U+200F, U+2028 and
U+2029 join the control and bidi characters. `dom.ts` passes every text and
every `title`, `aria-label` and `alt` through one function, so a new view
cannot forget it. The visible form is unchanged: a boxed code, or `<U+XXXX>`
where no box can be drawn.

**D67 Observation fields (3.7).** `element_ids`, `element_ids_truncated`,
`elements_source`, `beacon_interval_tu`, `capability` and `country` are
accepted and ignored: not shown, not named in a note, not printed, whatever
they hold.

**D68 Section 9 "until which version".** The older-Linux wordings hold for all
of 0.1.x, so they say "Linux 0.1.x". A file with origin `nl80211` was not
written by 0.1.x and does not get them.

**D69 Our own bar is not a sponsor (amends D9 and D55).** The fallback of the
sponsor slot is Glimta's own bar, not an advertisement, but it carried the
slot's class names. EasyList hides `.sponsor-link` and `.sponsor-text`
everywhere, so with an ad blocker only the button was left.

1. The bar has names of its own: `glimta-bar`, `glimta-bar-logo`,
   `glimta-bar-text`, `glimta-bar-button`. No `sponsor` class anywhere in its
   markup, and its links are `rel="noopener noreferrer"`, without `sponsored`.
2. The Glimta logo files moved from `public/sponsors/` to `public/brand/`,
   same bytes; the path in `schema/PROVENANCE.md`, our own record, moved along.
3. **The boundary:** a real sponsor entry keeps the `sponsor` class names, the
   "Sponsor" label, `rel="sponsored noopener noreferrer"` and its images under
   `/sponsors/`. A visitor's blocker may hide it, and that is respected: third-
   party advertising is never renamed, moved or disguised to get past one.
4. The look does not change, and neither block is in the print or PDF output.
5. The names and the path were checked by hand against EasyList of 2026-12-24.
   The tests carry a fixed list of hiding rules and fetch nothing.

## Reader rules shared with Linux

Agreed between the Linux side and the viewer, approved by Arda on 2026-12-25.
They go into rev 17 of the contract; until then they are a binding reading of
rev 16, and `schema/` stays pinned to rev 16.

**D70 Damaged files (amends D7, D23, D64 and D65; replaces the reading of
L9-23).**

1. A wrong type outside the number fields no longer refuses the file. The
   value is unknown, shown as "unknown" and named in the notes, as a number out
   of range is (3.6). `encrypted`, `associated`, `wps`, `ft`, `bss_transition`
   and `rm_neighbor_report` read as if the key were absent instead: "not
   recorded", and for `associated` no statement about the connection (D64). A
   wrong type never becomes false, "Open", "hidden", "none" or an empty list.
   A vendor of the wrong type is unknown and is not looked up.
2. A record is refused only for `schema_version`, `scanned_at`,
   `source_platform`, `networks`, `bssid` and a contradiction (4.1). The bundle
   and zip rules are unchanged.
3. A `not_*_fields` that is not a list of strings is no list at all: one bad
   entry drops the whole list.
4. Contradictions are looked for after the values are read: an unknown value
   carries nothing, so it contradicts no list; the listing then stands.
5. `bssid` is six pairs of hex digits with colons. Upper case is accepted and
   kept in lower case; anything else refuses the record (in a bundle: that scan
   is skipped and counted). One network is never dropped silently. The note
   "shown as written" is gone.
6. Without a vendor name, a `vendor_basis` of "oui" or "inferred-from-bssid"
   reads as "unknown".

Read the same way although the rules do not name them: an entry of the wrong
type in `pairwise_ciphers` or `akm_suites` makes the whole list unknown; the
two parts of `generation_basis` are read one by one; an `ssid_hex` that is not
lower-case hex is unknown (since D72: that is not hex), and a null `ssid` beside it is "unknown", not "name
not received". In 5.3c a label of the wrong type is no claim, like a missing
one, and is counted as "unknown". A `mld_address` of the wrong type is still a
key the BSS carries (4.3; reversed by D72). `associated: null` is a wrong type too (3.2
never allows it), so it reads as absent.

**D71 The Linux side's Android snapshot sample.**
`fixtures/handoff/linux/android-snapshot-synthetic-v1.json`, pinned by sha256.
Everything in it is invented. Its values are delivery times (6). The vendors
the Linux side finds for it are written into the golden test as a table; the
viewer's own 5.5 lookup is compared with that table, not the other way round.

**D72 Names and MLD addresses that cannot be read (amends D70).** Agreed with
the Linux side in writing, approved by Arda on 2026-12-27; goes into rev 17 of
the contract. `schema/` stays pinned to rev 16.

1. A `mld_address` that cannot be read (wrong type or not an address) is no
   evidence for contract 4.3. The key with null still is.
2. `mld_address` follows the bssid form: six pairs of hex digits with colons,
   upper case accepted and kept in lower case. Any other value is unknown and
   named in the notes. It never refuses the record.
3. `ssid_hex` in upper case is accepted and kept in lower case. Text that is
   not hex, or has an odd number of digits, is ignored; a valid `ssid` beside
   it is kept. A null `ssid` beside it stays "unknown", as D70 has it: the file
   shows that name bytes were received, so "name not received" would be wrong.
4. A BSS with both a text `ssid` and a valid `ssid_hex` contradicts itself. Its
   name is unknown and the file opens. The reader drops both forms, so no view,
   tooltip, sort key, token or PDF can hold either, and the BSS joins no own
   network by name (5.3c). A note counts such networks without naming them.
   With `hidden` true it is still shown as hidden, which only that key says.

**D73 The Windows samples.** 14 of the 32 files the Windows side handed over,
under `fixtures/handoff/windows/`, pinned by sha256: two single scans and one
snapshot folder. The app's own writers made them from invented data; the files
were searched for real names, places, paths and addresses before copying.

1. The viewer does not open a snapshot folder. The tests assemble a section 7
   bundle from its scans and say so; the site name is made up there, since the
   folder records only the site id.
2. `snapshot-meta.json` has a `schema_version` of its own (1), so it was
   refused as a scan "no released Glimta ever wrote". It now has its own
   message. It is told by a text `snapshot_id` and no `networks`.
3. Every network carries `age_s`, which rev 16 does not have. It stays an
   unknown key: ignored and named in the notes. The contract decides, not a
   sample. (Since D76 the viewer knows the field.)
4. The Windows files made here for rev 16 stay as edge cases.

**D74 Linux 0.2.0 files (amended by D75: released since, with samples).** Not
released yet and no sample exists, so
`rev16/linux-020-scan.json` and `rev16/linux-020-not-available.json` are built
here from the contract. They must open without any wording for Linux 0.1.x
(D68), and a null name that is not hidden reads "name not received".

**D75 The Linux 0.2.0 samples (amends D74).** Glimta for Linux 0.2.0 is
released. `linux-0.2.0-scan.json` and `linux-0.2.0-scan-no-elements.json`, under
`fixtures/handoff/linux/` and pinned by sha256, were written by its own export
from invented data; they were searched for real names, places, paths and
addresses before copying. The two files of D74, built here from the contract,
stay as edge cases.

**D76 `age_s` (amends D68 and D73).** Agreed with the Linux side in writing;
goes into rev 17 of the contract. `schema/` stays pinned to rev 16.

1. An optional number per network: the seconds between the moment the network
   was last heard and the moment the scan was read. Range 0..9999999999, fractions
   allowed; absent if unknown.
2. Outside the range or of the wrong type it is unknown and named in the notes,
   like the other numeric fields (3.6, D65); it never refuses the scan. The rule
   does not name null: it reads as "unread", as null does in every other number.
3. The viewer knows the field, so the notes no longer call it unknown. The value
   is not shown anywhere yet, nor used for anything.
4. A file without it looks as before: it is never in the "not recorded" note.
5. Linux 0.1.x never wrote it, so a Linux record in which any network has the
   key, whatever it holds, is not read as a 0.1.x file (D68).

**D77 CI time limit.** The test job may take 30 minutes instead of 20: a slow
package mirror used up the limit before any browser test had started.

## Masked report, limits and deployment

Approved by Arda on 2026-12-29. The reading of ordinary files, the unmasked
screen and the unmasked PDF do not change.

**D78 A masked report takes its colours and its order from the tokens (amends
D26 and D30).**

1. The hue rule is the shared one, but masked it is applied to the token
   `ap_<n>` instead of the BSSID: bells, stems, table dots, the snapshot chart
   and its table. Unmasked, the hue is the BSSID's, on screen and in the PDF.
2. Members of an overlap group (D26) stand in token order when masked, in
   BSSID order otherwise. `data-bssid` holds the token too, and the legend says
   the colour comes from the network's number in the report.
3. The test for it: two files that differ only in names and addresses (one to
   one, same length and kind, another alphabetical order) give the same masked
   report - text, attributes, colours, order and drawing.

**D79 A masked report prints only text the viewer knows (amends D30, D62 and
D16).**

1. Codes and field names the viewer does not know, `not_*_fields` entries that
   are no known field name included, are counted, not printed. Tooltips say
   "unknown suite" without the code.
2. A time (`scanned_at`, `started_at`, `ended_at`) is printed as written when it
   is a real date in the contract's form: `YYYY-MM-DDTHH:MM:SS`, a fraction of up
   to six digits allowed, then `Z` or an offset. Otherwise it is "unknown", in the
   header and the page footer too, and no duration is given. This is checked
   with a pattern, since engines disagree on what `Date.parse` accepts.
3. Every other line is a number, a word of the viewer, a recognised code or a
   token.

**D80 Limits on what a file may hold (amends D27, D36, D65 and D70).**

1. A scan holds at most 5000 networks. A larger one is refused by its own
   message; in a snapshot it is skipped and counted.
2. A snapshot holds at most 512 scans, also as a single JSON file, and 50,000
   network entries in total, those of skipped scans included; beyond that the
   file is refused. In a zip the 512 entries of 7a include the manifest.
   The counts are checked before the scans are read.
3. `scanned_at` longer than 64 characters refuses the scan. Any other text
   longer than 256 characters is unknown, named in the notes, and the file opens;
   for `source_platform` too. An entry that long in a list counts as an entry of
   the wrong type (D70).
4. Contract 7 has no description field in `meta`; the free text there is the
   `name` of `site` and `area`. It may have 1000 characters; a longer one is
   unknown, and the snapshot opens.
5. `akm_suites`, `pairwise_ciphers` and the `not_*_fields` lists keep their
   first 64 entries, and the notes name the lists that were cut. The type rules of
   D70 look at the whole list, contradictions (4.1) at what is kept.
6. The notes name at most 20 unknown fields or codes, each cut at 64
   characters, and say how many more there are. Known field names are all named.
7. A table of more than 1000 networks writes the control characters of a name as
   text instead of boxes, and gives the first 32 characters of a longer name, the
   whole name in its tooltip. A name on the air has at most 32 bytes; only the
   escape text of Linux 0.1.x (`\xe4`) can be longer, and is cut like the rest.
   This keeps 5000 networks at about 5 seconds, whatever the names hold.

**D81 Problem lists.** The page shows the first 50 problems of a file, each line
at most 200 characters, and says how many more there are. A snapshot's scan
list shares the 50 among its skipped scans.

**D82 Zip entries lie apart (amends D36).** Before anything is inflated, the
bytes of every entry (local header, name, extra field, data) must end before the
central directory starts and must not overlap another entry's. Gaps are allowed,
as data descriptors lie there. Otherwise the zip is refused as damaged.

**D83 Local files and the cloud scripts (amends D2/D6 and D50).**

1. The page notes when it adds a Dropbox or Google script, from the click on,
   not from what the script leaves in `window`. A script that failed to load does
   not count. While one is there, a chosen or dropped file is not read: the page
   is loaded anew and asks for the file again. "Choose a file" does so before
   the dialog opens.
2. A cancelled pick loads the page anew as well and says "Cancelled." in the
   same card. For Google Drive this means starting from the first click.
3. After a cloud error the page stays, with its message.
4. The new page learns what to say from `?notice=<code>`, one of three fixed
   codes, and removes it from the address at once. Nothing of a file is in it,
   and nothing is stored. A clean page never carries `?demo` along.

**D84 The CSP names the Dropbox script by its path (amends D6 and D51).**

1. `script-src` allows `https://www.dropbox.com/static/api/2/dropins.js`, no
   longer the whole host. Checked against the real script in Chromium and
   Firefox: it loads and its window opens. `frame-src` stays as it is; the
   script adds its hidden frame in Internet Explorer only (see the backlog).
2. The Google entries stay as they are. `accounts.google.com/gsi/client` is
   already an exact path. `apis.google.com` cannot be one: `api.js` loads the
   Picker's modules from `/_/scs/...` paths that hold a version and change
   without notice.
3. `interest-cohort` leaves `Permissions-Policy`: browsers no longer know the
   name and log a message about it.

**D85 The deploy tool has its own lockfile (amends D13).**

1. `tools/deploy/` holds a `package.json` and a lockfile with wrangler alone, so
   the viewer's own dependencies stay as they are. The audit step covers it.
2. Version 4.171.0 instead of 4.149.0: up to 4.170.0 `npm audit` reports high
   issues in the packages wrangler brings (undici, ws, miniflare); 4.171.0 is the
   first without.
3. It is installed by `npm ci --ignore-scripts` in a step without secrets. Only
   the deploy step gets them, and it runs that copy. The wrangler action is
   gone.
4. Every CI run does `wrangler deploy --dry-run` without secrets.

## Networks seen only in warm-up scans, and drawing errors

**D86 A network seen only in warm-up scans (section 6; completes D28, D29 and
D63).**

1. The existing rules hold: warm-up scans are drawn in the shaded band and left
   out of every count, so the network is in the chart, takes no part in N and
   has no row in the statistics table.
2. Its tooltip uses the contract's words for a network without a counted
   sample: "reported as fresh in 0 of N scans" (with delivery times "listed in 0
   of N scans"), and "seen, current signal could not be read" for min / mean /
   max. The warm-up signal is drawn, never given as a value.
3. A line under the table says how many networks have no row and why, on the
   page and in both PDFs. When every network is like this, the line stands in
   place of an empty table.
4. The note on labels left off the chart says "every network is in the table"
   only when that holds for the networks it speaks of.

**D87 An error while drawing closes the file and says so.** Whatever fails
while an open file is drawn - on opening, on a change of order, band, scan or
window width, or for the PDF - ends in the normal error box with its own
sentence, never in an empty or half-drawn page. The PDF button opens no print
dialog then.

## Contract rev 17: single scans and snapshots

**D88 The contract is rev 17 (replaces the pin of D62).**

1. `schema/shared-export-schema-v1-rev17.md`, sha256 `e9fb734c...274cba`, 97679
   bytes, delivered in the hand-over folder. It is final, although two of its
   headings still say DRAFT. The file now carries its own name.
2. The contract names documents of other Glimta repositories and two phone
   models, as rev 16 already did. The maintainer approved publishing it
   unchanged (2027-01-02).
3. Its five example files are vendored in `fixtures/handoff/linux/rev17/`. Every
   name, address and place in them is invented.
4. Sessions follow in the next release. Until then a session, a walk test and a
   collection are refused as a kind this version does not know (7b).

**D89 Hearing or delivery, scan by scan (section 6; replaces the test of D63).**

1. Each scan is judged by its own `last_heard_basis`, then the one in `meta`,
   then an origin of `iw`, `nl80211` or `wlanapi` (heard), then the 10 ms test.
   An unknown word, or a value of the wrong type, counts as no key at either
   place. A scan with fewer than two usable times is not judged by the last
   step. Warm-up scans are judged.
2. All judged scans "delivered": delivery times, as D63 shows them. One "heard":
   fresh samples and repeats, for every scan of the snapshot. The contract does
   not say how to treat the delivered scans of such a mix one by one; the
   verdict is for the whole snapshot, so its rule is applied to the whole.
3. No scan can be judged: no verdict. Presence reads "listed in N of M scans",
   no sample is called fresh or repeated, and the notes say that the file does
   not tell. The contract does not say what min, mean and max are taken over
   then. They are taken over every scan that lists the network, as with delivery
   times, and the note says that a value can be a repeat.

**D90 Text, numbers and encoding (sections 3, 3.1, 3.2, 3.6, 7b; amends D70, D76
and D80).**

1. Lengths are counted in Unicode code points.
2. A required text over its limit refuses what it belongs to. In a scan
   (`scanned_at` 64, `source_platform` 256) that is the scan; in the manifest
   (times 64; ids and names of site and area, and `source_platform`, 256) the
   file. Before, a long one was unknown and a name could have 1000 characters.
   The contract lets a reader accept longer names; this one does not. An
   optional text over 256 stays unknown.
3. `source_platform` may still be missing from a snapshot, as before: section 7
   does not call it required.
4. `generation` outside 4..7 is a number out of range, no longer an unknown
   code. `age_s` has no upper limit. 5.0 is the whole number 5 everywhere.
5. Bytes that are not UTF-8, or that start with a byte order mark, are no JSON,
   in a single file as in a package. Before, both were read leniently.
6. JSON may be 64 levels deep, the outermost object being the first. A deeper
   scan is skipped, a deeper manifest refuses the file. The contract asks this of
   files in a package; the viewer asks it of every file, and measures a scan
   inside a single JSON snapshot on its own.
7. The 50,000 network entries count every scan with at most 5000 networks, also
   one that is then skipped. A scan with more is skipped and does not count.
8. A `bundle_version` that is not a whole number from 1 is invalid, not "newer".
   A file with `scans` or `scan_files` but no `kind` is no package, and the
   message says so.

**D91 The zip container (sections 7a, 7b; amends D36 and D82).**

1. Each local header agrees with the directory in name, method, CRC-32 and both
   sizes. With bit 3 set in the local header, a zero there is no disagreement,
   and the data descriptor, with or without its signature, is compared instead.
   It belongs to the bytes of its entry. Flags, dates and extra fields are not
   compared.
2. The directory ends where its end record begins.
3. Another archive inside is known by its first bytes, not by its name. A name
   such as `inner.zip` is refused as a name that does not end in `.json`.

**D92 `files` (section 7b).**

1. A list of name, size and SHA-256 for every file except the manifest. Where a
   snapshot carries it, all of it is checked: a wrong shape, a name twice
   (ignoring case), `manifest.json`, a file that is not in the zip, a file of the
   zip that is not in the list, a wrong size or digest. Any of these refuses the
   file.
2. A file of the zip named only in `files` is ignored after its size and digest
   have been checked. One named nowhere refuses the file, as before.
3. A browser without SHA-256 gets a message of its own; the check is never left
   out.
4. The contract does not say what `files` means in the single JSON form, which
   has no other files. The same rule is applied: an empty list is fine, a list
   that names a file is refused.

**D93 `producer`, `masked` and masked packages (section 7b).**

1. `producer` decides nothing and is not shown.
2. A snapshot is called masked when its top level says `masked: true` and every
   `bssid` and `mld_address` of the scans that were read has the form
   `02:4d:4b:xx:xx:xx`. The values are looked at as written: one that is no
   address is another form. With no address at all the manifest's word stands.
3. Then a line near the top of the page, on every view and in both PDFs, says
   that names and addresses were replaced before the file was saved. It promises
   nothing more.
4. With an address of another form the line says instead that the file calls
   itself masked and that its names and addresses may be real. Everything else,
   the masked PDF included, is as for a file that is not masked.
5. Any other value of `masked` is no claim and is not mentioned, and neither are
   made-up addresses in a file without the key.

**D94 The masked PDF of a masked package keeps the file's numbers (amends
D30).**

1. Network names of the exact form `network_<n>`, and site and area names of the
   form `site_<n>` or `area_<n>`, are kept: n a whole number from 1 without
   leading zeros, and no larger than a number can hold exactly. Page and PDF then
   agree.
2. Every other name, and a network without one, gets the next token whose number
   no kept name of the file uses. The names of all scans are collected first.
3. Files that are not masked packages by D93.2 are masked as before, whatever
   their names look like.

**D95 Security that cannot be compared is said (section 5.3c; amends D64.5).**
When no BSS of the connected network has a label to compare, the Connected card
says so and for how many BSS the label is missing and why. Before, it said
nothing.

## The deploy tool's own dependencies

**D96 `ws` is held at 8.23.4 in the deploy tool (amends D85).** New high
advisories cover `ws` up to 8.23.3. The deploy tool pins 8.23.1 through
miniflare, and so does the newest wrangler (4.177.0). `tools/deploy/package.json`
therefore overrides `ws` with 8.23.4, a patch release; wrangler stays at 4.171.0
and the audit step stays as strict as it was. The override goes when a wrangler
release brings a fixed `ws` itself. The viewer has no `ws` in what it serves.

## Sessions (contract rev 17, section 7b)

**D97 A session opens, from a zip only; walk tests and collections get a message
of their own.**

1. The container, `files`, `masked`, the limits and the scans follow the rules
   of D80 and D88-D94 unchanged. `files` and `source_platform` are required.
2. A session as one JSON object is refused and told that it exists only as a zip.
   A walk test or a collection is refused with a message that names it. Any other
   kind, `walktest-draft` included, is a kind this version does not know.
3. A required key of `meta` that is missing or of a wrong type refuses the file,
   and so do counts that do not add up, an empty `scan_files`, a `turn` that
   repeats or is out of range, `end_code` null in an aborted session and
   `end_code` in another known state.
4. The contract does not say what a reader does with these; each refuses the
   file, because the turns cannot be placed: a `scan` in `unread_scans` that
   repeats or is not one of the recorded scans; `planned_turns` outside its
   bounds or smaller than the turns there are. More than 100,000 turns are
   refused too, the bound `planned_turns` has.
5. Opened with a value that is not known: an unknown `state`, `end_code` or
   `code` (also one that is missing in a skipped turn or an unread scan), an `at`
   that is missing or cannot be read, a null `ended_at` in any state, and a
   `started_at` or `ended_at` that is text but no time. What the file wrote
   there is never shown.

**D98 Turns and scans of a session.**

1. Every recorded scan has its place in the list of scans, the ones in
   `unread_scans` as scans that could not be read. So section 6 is worked out by
   the same code as for a snapshot: after an unreadable scan only a time that
   moved forward is fresh, and a skipped turn breaks nothing there.
2. Numbers shown are the record's: `turn` counts every turn, `scan` the recorded
   ones. The list names both.
3. The list starts with 12 turns; a button shows all of them.

**D99 The chart "Signal over time".**

1. The x axis is clock time: the scan's `scanned_at`, a skipped turn's `at`. On
   the page it is the viewer's time zone; in a masked report the offset the
   file's first scan is written with, never the zone of the machine.
2. A turn without a time stands evenly between its neighbours; before the first
   time it is spread from the session's start, after the last one by the
   interval. Such a place is never printed as a time.
3. When a scan that was read has no usable time, when the times run backwards,
   or when all turns have the same time, the chart goes by scan number and says
   so. Equal neighbours are not backwards.
4. A line joins two consecutive turns in which the network has a signal, and
   nothing else. A skipped turn and an unreadable scan are dotted vertical lines;
   where several fall within 4 px they share one, and labels that would overlap
   are left out.
5. Up to 8 networks are in colour. Of more, the 8 with the strongest mean of the
   table (section 6) and every network the file calls connected in any scan;
   the others are grey behind them. Ties go by first appearance in the file, so
   that a masked report says nothing about addresses (D78).
6. Colours stay those of D26.
7. Dots only from 9 px per turn, and only for networks in colour. A sample with
   no neighbour always has one.
8. Below 600 px the names stand under the chart instead of beside it.
9. A network chosen in the table stays picked out on the chart until it is
   chosen again. It is a button in the row, and the whole row can be clicked. The
   choice is not carried into the PDF.

**D100 The four boxes.** Time, interval, scans and end, and nothing of a site,
an area or a warm-up. The file name and the platform stand in one line under
them, the file name not in a masked report.
