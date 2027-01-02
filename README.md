# Glimta Web

A free, open-source, static, fully client-side viewer for
[Glimta](https://glimta.app) WiFi scan files - the JSON exports Glimta writes
on Linux, Windows and Android.

**Your file is not sent to Glimta servers; it is read in your browser only.**

## What it does

Open a Glimta file (drag-and-drop, file picker, the Dropbox Chooser, Google
Drive, or "Try
a demo") and the page shows it as the shared export contract
(`schema/shared-export-schema-v1-rev17.md`) defines it:

- **a single scan**: the scan details, an overview (counts per band, the
  strongest and the connected networks - every MLO link - and whether your
  network's security is the same on every BSS), a table of every network
  and an SVG spectrum chart per band, where a network's colour identifies its
  BSSID by the shared hue rule;
- **a snapshot** (a JSON bundle, or a zip with a `manifest.json`): the site,
  area, times and scan counts, a list of the scans (each opens as a single
  scan), the signal of every network over the scans and, per network, in how
  many scans the platform reported it as fresh, with min / max / mean over
  those; or, when the file records when each scan list was delivered, or does not
  tell, in how many scans it was listed. Warm-up scans are drawn but never counted;
- **a session** (a zip: scans at an interval): when it ran, how often, how many
  scans opened and how it ended; the signal of every network over clock time,
  with a gap where a turn was skipped or a scan could not be read; the same
  table as for a snapshot, whose rows pick a network out on the chart; and the
  turns, each opening as a single scan. Walk tests and collections are not
  opened yet;
- what the file does not say, in the contract's words: **unread** (null),
  **not recorded** (absent; a dash in the tables), **not collected**,
  **not applicable**, and **unknown** only for a value the viewer does not
  recognise or a number outside the contract's range - shown, never refused, never guessed;
- a package's own statements: the checksums it lists are checked before it
  opens, and one that says its names and addresses were replaced is marked so;
- vendor names from the file, or derived from the address by the contract's
  rule 5.5 and marked so;
- "Save as PDF" through the browser's print dialog: a white report, with
  network names, addresses, vendors, the card, site and area names and the
  file name masked by default, using the same tokens as Glimta for Linux
  (`network_<n>`, `ap_<n>`, `card_<n>`, `area_<n>`), from which a masked
  report takes its colours too.

A file may be up to 25 MB. A scan with more than 5000 networks and a snapshot or
session with more than 512 scans or 50,000 network entries are refused with a message;
`docs/DECISIONS.md` (D80, D90) lists every limit.

The screen is dark, in the shared design tokens' palette; the fonts (DejaVu
Sans and DejaVu Sans Mono) ship with the page.

Nothing leaves the page. There is no backend, no storage, no account.

## Privacy and security

- The scan file is parsed with `JSON.parse` in your tab and rendered as
  text. No analytics, no third-party scripts, no ads.
- A strict Content-Security-Policy is sent with every response. The only
  third-party origins allowed are the ones the Dropbox Chooser and the
  Google Drive Picker need, and each provider's scripts are loaded only when
  you click its button; Google sign-in opens on a second click, "Continue
  with Google" (D50-D53).
- `Referrer-Policy: strict-origin`: requests send only `https://web.glimta.app/`,
  never a path or query; the Google Picker's referrer-restricted key needs
  the origin (D52).

See `docs/DECISIONS.md` for every decision behind this.

## Schema

`schema/` holds byte copies of the shared contract, the design tokens and the
IEEE vendor-prefix table; `schema/PROVENANCE.md` records each file's revision
and sha256, and CI fails when a file does not match (`npm run
check:provenance`). The sample files the Linux and Android apps handed over
are in `fixtures/handoff/`, checked the same way, and every one is read by
the golden tests.

## Development

```
npm ci
npm run typecheck
npm test           # unit tests (Vitest)
npm run build      # production build into dist/
npm run e2e        # browser tests (Playwright) against dist/, with the
                   # headers from public/_headers applied
```

Locally the browser tests use the system Edge or Chrome
(`PW_CHANNEL=msedge` is the default outside CI); CI installs Playwright's
Chromium. The browser suite writes a sample PDF to `playwright-pdf/`, which
CI uploads as the `sample-pdf` artifact.

Deployment is Cloudflare Workers static assets (no Worker script); every push
to `main` that passes CI deploys `dist/`, and `scripts/check-deploy.mjs` then
verifies the deployed commit and its security headers. The deploy tool,
wrangler, is installed from its own lockfile in `tools/deploy/` (D85). The headers come from
`public/_headers`. Host-dependent values live in `site.json` (footer links,
the demo file) and in the CI variable `SITE_URL` (the post-deploy check's
base URL; the deployment's own URL when unset).

## Contributing

See `CONTRIBUTING.md`. Contributions are accepted under the DCO (sign off your
commits with `git commit -s`); there is no CLA.

## Licence

Apache-2.0. See `LICENSE` and `NOTICE`.
