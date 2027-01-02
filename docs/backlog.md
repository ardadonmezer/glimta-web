# Backlog

Ideas and requests that are out of scope for the current phase. Nothing here
is a commitment; each item moves into a phase brief (and a decision in
`DECISIONS.md`) before any code is written.

- Drop Dropbox from `frame-src`: the Chooser is a window, and its script adds
  a hidden frame in Internet Explorer only (D84). Needs a check of the whole
  pick with a real account.
- A 404 page.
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
- Walk tests and collections (contract 7b): refused by name today (D97).
- A session's chart colours follow the shared hue rule (D26, D99), so networks
  whose addresses or tokens hash close look alike, most of all in a masked
  package with made-up addresses in a row. End labels and the table's pick tell
  them apart; a rule of its own for lines would have to be shared by every
  Glimta program.
- A shared demo-network definition from the handoff folder, when one
  appears: switching to it is `site.json` `demo.path` plus the file (D38).
- The 2.4 GHz chart can draw several bells of near hues when their BSSIDs
  hash close (the shared rule, D26); labels and tooltips carry identity.
- Browser tests in CI: now and then WebKit's first `page.goto` gets no
  response at all and times out, also with the long keep-alive of D44; the
  same commit passes on a re-run. Find the cause.
- A file whose vendors are all null (the Windows samples) still gets the note
  "Vendor names without a mark come from the file", beside "Not present in this
  file: Vendor". The note could wait for a vendor name.
