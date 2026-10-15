# Glimta Web

A free, open-source, static, fully client-side viewer for
[Glimta](https://glimta.app) WiFi scan files - the JSON exports Glimta writes
on Linux, Windows and Android.

**Your file is not sent to Glimta servers; it is read in your browser only.**

## What it does

Open a Glimta scan export (drag-and-drop, file picker, or the Dropbox
Chooser) and the page shows:

- the scan details and an overview: when (in your time zone, with the
  stamp as written), which platform, which schema version, counts per band,
  the strongest and the connected network, networks by Wi-Fi generation and
  by security - every number from the file, nothing inferred;
- a table of every network, with signal, channel, width, security and the
  manufacturer behind the BSSID;
- an SVG spectrum chart per band: each network as a dome over the channel
  width it occupies, height by signal, with tooltips and the table row
  highlighted together;
- notes about what the file does not carry (fields the platform could not
  collect, fields never recorded) - shown as such, never guessed;
- "Save as PDF" through the browser's print dialog: a white, designed
  report with names and addresses masked by default (the file name left
  out), the table on landscape pages, our own footer with page numbers where
  the browser supports `@page` margin boxes.

The screen is dark, in the Glimta application's palette with the brand teal
as the accent; the fonts (DejaVu Sans and DejaVu Sans Mono) ship with the
page, so nothing is fetched from a font service.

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

`schema/` holds a vendored copy of the Glimta export schema contract and the
IEEE vendor-prefix table, with a provenance note naming the source commit.
The reader keeps "unknown" and "not available" apart, shows unrecognised
`*_source` / `*_basis` codes as "unknown source" rather than rejecting the
file, and refuses schema versions it does not know with a clear message.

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
verifies the deployed commit and its security headers. The headers come from
`public/_headers`.

## Contributing

See `CONTRIBUTING.md`. Contributions are accepted under the DCO (sign off your
commits with `git commit -s`); there is no CLA.

## Licence

Apache-2.0. See `LICENSE` and `NOTICE`.
