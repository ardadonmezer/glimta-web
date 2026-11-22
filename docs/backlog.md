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
- Golden test with Android's real phone zip (with `manifest.json`) once it
  arrives in the handoff folder (`handoff/web-viewer/android/`): today's zip
  tests use generated fixtures and the old manifest-less sample.
- Re-vendor contract rev 13 (sha256 `6bdc78bf...9b67f`, 45773 bytes) when the
  file reaches `handoff/web-viewer/`, and check the reader, the zip rules and
  the section 6 wording against its exact text (D36, D41).
- A shared demo-network definition from the handoff folder, when one
  appears: switching to it is `site.json` `demo.path` plus the file (D38).
- The 2.4 GHz chart can draw several bells of near hues when their BSSIDs
  hash close (the shared rule, D26); labels and tooltips carry identity.
- Safari / WebKit prints the networks table on portrait pages (no CSS named
  pages); a narrower print table or a column split could make it fit there.
