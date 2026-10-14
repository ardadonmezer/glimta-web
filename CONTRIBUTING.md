# Contributing

Thanks for considering a contribution. Glimta Web is small on purpose; the
best contributions keep it that way.

## Ground rules

- **English only** - code, comments, commits, docs, issues.
- **Privacy first.** A scan file never leaves the browser. Any change that
  adds a network request, a third-party script or a storage mechanism needs
  a decision in `docs/DECISIONS.md` first, not a pull request.
- **No secrets, no personal data.** Fixtures are synthetic or fully
  anonymised: no real scans, home networks, organisation or place names.
- **Scope is locked per phase.** New ideas go to `docs/backlog.md`; they do
  not ride along with an unrelated change.

## Developer Certificate of Origin

Contributions are accepted under the [Developer Certificate of Origin
1.1](https://developercertificate.org/). There is no CLA. Sign off every
commit to say you have the right to submit it under the project licence:

```
git commit -s
```

which adds a `Signed-off-by:` line with the name and e-mail in your git
configuration. Pull requests whose commits are not signed off are not merged.

## Workflow

1. Branch from `main`.
2. `npm ci`, then `npm test` (unit), `npm run build` and `npm run e2e`.
3. Open a pull request. CI must be green before it is merged.

Commit subjects use a lowercase area prefix: `reader: ...`, `ui: ...`,
`print: ...`, `docs: ...`, `tests: ...`, `ci: ...`.
