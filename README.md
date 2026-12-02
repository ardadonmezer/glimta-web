# Glimta Web

Internal README. Glimta Web is the static, client-side viewer for
[Glimta](https://glimta.app) WiFi scan files - the JSON exports Glimta writes
on Linux, Windows and Android - served at https://web.glimta.app. It is free
to use and proprietary: this repository is private and stays private
(`docs/DECISIONS.md`, D47).

**The user's file is not sent to Glimta servers; it is read in the browser only.**
No backend, no storage, no accounts.

## What it does

Open a Glimta file (drag-and-drop, file picker, the Dropbox Chooser, or "Try
a demo") and the page shows it as the shared export contract
(`schema/shared-export-schema-v1-draft.md`) defines it:

- **a single scan**: the scan details, an overview (counts per band, the
  strongest and the connected networks - every MLO link - and whether your
  network's security is the same on every BSS), a table of every network
  and an SVG spectrum chart per band, where a network's colour identifies its
  BSSID by the shared hue rule;
- **a snapshot** (a JSON bundle, or a zip with a `manifest.json`): the site,
  area, times and scan counts, a list of the scans (each opens as a single
  scan), the signal of every network over the scans and, per network, in how
  many scans it had a fresh sample, with min / max / mean over fresh samples
  only; warm-up scans are drawn but never counted;
- what the file does not say, in the contract's words: **unread** (null),
  **not recorded** (absent; a dash in the tables), **not collected**,
  **not applicable**, and **unknown** only for a value the viewer does not
  recognise - shown, never refused, never guessed;
- vendor names from the file, or derived from the address by the contract's
  rule 5.5 and marked so;
- "Save as PDF" through the browser's print dialog: a white report, with
  network names, addresses, vendors, the card, site and area names and the
  file name masked by default, using the same tokens as Glimta for Linux
  (`network_<n>`, `ap_<n>`, `card_<n>`, `area_<n>`).

The screen is dark, in the shared design tokens' palette; the fonts (DejaVu
Sans and DejaVu Sans Mono) ship with the page.

Nothing leaves the page. There is no backend, no storage, no account.

## Privacy and security

- The scan file is parsed with `JSON.parse` in your tab and rendered as
  text. No analytics, no third-party scripts, no ads.
- A strict Content-Security-Policy is sent with every response. The only
  third-party origins allowed are the ones the Dropbox Chooser needs, and
  the Dropbox script is loaded only when you click "Open from Dropbox".
- `Referrer-Policy: no-referrer`.

See `docs/DECISIONS.md` for every decision behind this.

## Schema

`schema/` holds byte copies of the shared contract, the design tokens and the
IEEE vendor-prefix table; `schema/PROVENANCE.md` records each file's revision
and sha256, and CI fails when a file does not match (`npm run
check:provenance`). The sample files the Linux and Android apps handed over
are in `fixtures/handoff/`, checked the same way, and every one is read by
the golden tests.

## Build, test, deploy

```
npm ci
npm run typecheck
npm test           # unit tests (Vitest)
npm run build      # production build into dist/
npm run e2e        # browser tests (Playwright) against dist/, with the
                   # headers from public/_headers applied
```

Locally the browser tests use the system Edge or Chrome
(`PW_CHANNEL=msedge` is the default outside CI) and Playwright's Firefox
(`npx playwright install firefox` once); WebKit runs in CI only. CI installs
Playwright's Chromium, Firefox and WebKit. The browser suite writes a sample
PDF to `playwright-artifacts/`, which CI uploads as the `screenshots-and-pdf`
artifact. `PW_BASE_URL=https://web.glimta.app npx playwright test <specs>`
runs specs against the live site.

Deployment is Cloudflare Workers static assets (no Worker script); every push
to `main` that passes CI deploys `dist/` to web.glimta.app, and
`scripts/check-deploy.mjs` then verifies the deployed commit, the security
headers and the licenses page. The headers come from `public/_headers`.
Host-dependent values live in `site.json` (footer links, the demo file) and in
the CI variable `SITE_URL` (the post-deploy check's base URL).

## Working here

`CLAUDE.md` holds the working rules. Decisions are recorded in
`docs/DECISIONS.md` before they are acted on; ideas outside the current phase
go to `docs/backlog.md`; `docs/LAUNCH.md` tracks what is left before and
after launch. Fixtures are synthetic or fully anonymised; no real scans, no
personal data, no secrets.

## Third-party material

`NOTICE` lists the third-party material the viewer ships (the IEEE
vendor-name tables, the DejaVu fonts, the Figtree-based wordmark, one Vite
helper) with its licence texts. The same notices are served to users at
`/licenses.html`, linked from the footer. Keep the two in step: a unit test
compares them.
