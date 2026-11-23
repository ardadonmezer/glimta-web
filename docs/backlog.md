# Backlog

Ideas and requests that are out of scope for the current phase. Nothing here
is a commitment; each item moves into a phase brief (and a decision in
`DECISIONS.md`) before any code is written.

- Google Drive file source (planned for a later phase; the `FileSource`
  interface is already shaped for it).
- Scope `script-src` to the exact `dropins.js` path and drop `frame-src` if
  the real Chooser never frames - needs verification against the live
  script, not its test stub.
- A 404 page.
- A `sourceUrl` in `site.json` once the repository is public; the footer's
  "Source" link is hidden while it is empty.
- Page numbers in Firefox: it has no `@page` margin boxes, so its PDF
  carries the in-flow footer line without "page x of y".
- The table header is sticky to its scroll box, not to the page, on windows
  narrower than the table (D19); a two-row header or column priorities could
  let more windows show the whole table.
- Chart label placement could try a horizontal nudge before lifting; today a
  lifted label's leader line may cross a lower label (readable through the
  halo, but not pretty).
- Fonts: the DejaVu subsets cover Latin only; an SSID in another script falls
  back to the system stack.
- The PDF is untagged (no structure tree); Chromium's `page.pdf` cannot
  tag it, a print dialog's "Save as PDF" may.
- Session (auto-scan) and walk-test bundles; the Google Drive picker (after
  launch, docs/LAUNCH.md).
- Golden test with Android's real phone zip (with `manifest.json`, general
  purpose flags 0x0808, the Xperia's 9-byte extra field) once it arrives in
  the handoff folder (`handoff/web-viewer/android/`): today's zip tests use
  generated fixtures and the old manifest-less sample (still the only zip
  there at Phase 2b, 2026-11-23).
- A shared demo-network definition from the handoff folder, when one
  appears: switching to it is `site.json` `demo.path` plus the file (D38).
- The 2.4 GHz chart can draw several bells of near hues when their BSSIDs
  hash close (the shared rule, D26); labels and tooltips carry identity.
