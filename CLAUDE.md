# CLAUDE.md

Guidance for Claude Code when working in this repository.

## What this is

Glimta Web: a free, open-source (Apache-2.0), static, fully client-side viewer
for Glimta WiFi scan files. No backend, no storage, no accounts. The scan
file is read in the browser and never sent to a server.

## Working mode

- Autonomous. Do the git work (branch, commit, push, pull request, merge to
  `main` once CI is green). Stop only at a gate named in the current phase
  brief, or when truly blocked.
- Every commit is DCO signed-off (`git commit -s`). The only trailers a
  commit message carries are `Co-Authored-By` and `Signed-off-by`: no
  `Claude-Session:` line or any other session or tool reference. Check
  `git log -1 --format=%B` after committing and amend if one was added.
- Commits are authored and signed off as `Glimta <maintainer@glimta.app>`
  (D49), set in this repository's local git config (`git config user.name
  Glimta`, `git config user.email maintainer@glimta.app`), never globally.
  Check `git log -1 --format='%an <%ae>'`. Older commits keep their author;
  history is not rewritten.
- **English only** in everything written: code, comments, commits, docs.
- The repository is public (D49): no employer or organisation
  names, no place names, no personal data in code, fixtures, comments or
  commit messages. Fixtures are synthetic or fully anonymised.
- **Scope is locked per phase.** A new idea goes to `docs/backlog.md`, not
  into the phase.
- **Never commit secrets.** The Dropbox app key is public by design; nothing
  else that looks like a credential belongs in the tree.
- **All decisions live in `docs/DECISIONS.md`.** Record a decision before
  acting on it; record a deviation when one is unavoidable.
- Do not touch DNS, custom domains, Cloudflare or GitHub account settings,
  and do not apply for any Dropbox or Google production status.

## Repository map

- `schema/` - the shared contract, the design tokens and the OUI table, byte
  copies pinned by sha256 in `PROVENANCE.md` (checked in CI). Update by
  re-vendoring a newly announced revision, never by editing.
- `src/` - the application. `reader/` parses and validates scan files,
  `vendor/` looks up manufacturers, `sources/` are the file sources behind
  the `FileSource` interface, `ui/` renders, `i18n/` holds every string.
- `fixtures/` - synthetic scan files the tests open; `fixtures/handoff/` the
  Linux, Android and Windows sample files (sha256-checked). Zip fixtures are built by
  `scripts/make-zip-fixtures.mjs`.
- `tools/deploy/` - the deploy tool (wrangler) with its own `package.json` and
  lockfile, apart from the viewer's dependencies (D85).
- `tests/unit/` (Vitest) and `tests/e2e/` (Playwright).
- `public/` - static files copied as-is, including `_headers` (CSP) and the
  Glimta logos (`brand/`; images of a real sponsor go to `sponsors/`, D69), and
  the third-party notices page (`licenses.html`, the same texts as `NOTICE`). `sponsors.json` and `site.json` at the root are bundled
  at build time.
- `src/styles/` - `tokens.css` (screen, dark) and `print-tokens.css` carry
  every colour; a unit test checks the pairs they declare for WCAG AA.
  `src/assets/fonts/` are the self-hosted DejaVu subsets (NOTICE).
- `playwright-artifacts/` (ignored) - screenshots and the sample PDF with
  its pages, written by the browser tests and uploaded by CI.

## Commands

```
npm ci            # install
npm test          # unit tests
npm run build     # production build into dist/
npm run e2e       # browser tests against the built dist/ (chromium + firefox
                  # projects; `npx playwright install firefox` once locally;
                  # poppler-utils for the PDF text checks, else they skip)
npm run typecheck
```
