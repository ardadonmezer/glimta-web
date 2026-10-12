# glimta-web

A static, browser-only viewer for Glimta WiFi scans. Work in progress.

## Current state: temporary test page

`public/index.html` is a throwaway page that tests two things:

- the Cloudflare deploy pipeline (Workers static assets, no server code), and
- the Dropbox Chooser: pick a `.json` file, download it into the browser with
  `fetch`, and show its name, size and whether it parses as JSON. The file
  content is not sent anywhere.

The Dropbox script is loaded only when the button is clicked.

## Deploy

Every push to `main` runs `.github/workflows/deploy.yml`, which deploys with
`cloudflare/wrangler-action` using the `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` repository secrets. `wrangler.jsonc` defines a Worker
named `glimta-web` that serves `public/` and has no script of its own.

The Dropbox app must list the deployed domain under its Chooser/Saver domains,
or the Chooser will refuse to open.
