# Backlog

Ideas and requests that are out of scope for the current phase. Nothing here
is a commitment; each item moves into a phase brief (and a decision in
`DECISIONS.md`) before any code is written.

- Google Drive file source (planned for a later phase; the `FileSource`
  interface is already shaped for it).
- UI languages beyond English (DE, TR, SV) through the existing i18n layer.
- `not_applicable_fields` strictness: treat a listed field that carries a
  value as invalid, as the reader already does for `not_available_fields`.
- Multi-link (MLO) fields (`mld_address`, `mlo_link_id`): render them when a
  file carries them; today they are passed through and ignored.
- Session, snapshot and walk-test bundles (today only single scan records).
- Assert the sample PDF's text (masked tokens in, real names out) with a PDF
  text extractor in the print test; today the DOM is asserted and the PDF
  only attached.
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
