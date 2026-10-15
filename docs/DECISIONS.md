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
no ads network, no other third-party script. Referrer-Policy: no-referrer.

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
