# Provenance of vendored files

Every file in the tables below is a byte copy of a file another Glimta
repository owns. Nothing listed here is edited by hand. A file changes only
when its owner announces a new revision with a new sha256; the copy is then
replaced and its row updated in the same commit.

`scripts/check-provenance.mjs` (`npm run check:provenance`, run in CI before
the tests) reads every table marked `provenance-table` in this file and in
`fixtures/handoff/PROVENANCE.md`, and fails if any listed file's sha256
differs from the value recorded. The hash pins the revision of the contract
this viewer was written against; a later revision gets a new file and a new row.

## Contract, design tokens, vendor table

<!-- provenance-table -->
| file | sha256 | revision | source |
|---|---|---|---|
| `schema/shared-export-schema-v1-rev17.md` | `e9fb734cc5a69307fba7020c9f8ac2da6613a44e35deb6921d401f718b274cba` | v1, rev 17 (2027-01-01), 97679 bytes | shared contract (owned by the Linux project); copied from the hand-over folder and verified by this sha256 (D88) |
| `schema/design-tokens-v1.json` | `40c9054f8459dc6aefb80537cd98c7d99cc1330f0638996d42d6aa7e16ef163b` | version 1, revision 2 | shared contract; copied from the `contract/` folder of the Glimta for Android repository at `ef5f3fe` |
| `schema/oui.tsv` | `7827b1a19b0a026a5ba81b82999fcef7cbb6d6b6ed3612c806c739b0d7e87f62` | IEEE MA-L + MA-M + MA-S, fetched 2026-09-02T11:00:31Z | `glimta/core/data/oui.tsv` in `glimta` at `d47b022` (the hash contract 5.5 names) |
| `schema/oui-meta.json` | `7279a48d4d870f3ed14593aa6149a0e3d9da338fafd5ffd1fb8e07ad49e054ed` | as `oui.tsv` | `glimta/core/data/oui-meta.json` in `glimta` at `d47b022` |

The Phase 2a brief names the hand-over folder (a shared folder outside any
repository) as the source of the contract
(rev 11) and the design tokens (revision 2), with their sha256. That folder
holds only the sample files; the two documents with exactly those hashes are
the copies in the Android repository's `contract/` folder, whose README says
they are byte copies delivered from the Linux side. The hash is the identity,
so those bytes were copied (docs/DECISIONS.md, D22).

Rev 13 replaced rev 11 in Phase 2b. Its text reached the hand-over folder
as a byte copy whose sha256 equals the value the Linux side announced
(`6bdc78bf...9b67f`, 45773 bytes); rev 12 was never vendored (docs/DECISIONS.md,
D43).

Rev 16 replaced rev 13 directly; revs 14 and 15 were never vendored. Its
file was not in the hand-over folder yet: it came compressed inside the
maintainer's task message, was unpacked by a script and accepted only because
its sha256 (`0b5ea11c...dfef4`) and size (65282 bytes, LF) equal the announced
values. An interim rev 16 (sha256 starting `217576ab`, 64553 bytes) is invalid
and was never used. The vector files rev 16 names are for writers and
parsers and are not vendored here (docs/DECISIONS.md, D62).

Rev 17 replaced rev 16 on 2027-01-02, as a byte copy from the hand-over folder
(docs/DECISIONS.md, D88). Until then the file was called
`shared-export-schema-v1-draft.md`.

The Phase 1 `export-schema-v3.md` (derived from Linux code at `f71679a`) is
gone: the shared contract replaces it.

`oui.tsv` is reduced from the IEEE Registration Authority's public MA-L, MA-M
and MA-S listings; `oui-meta.json` records which listings, from where and
when. The lookup (36, then 28, then 24 bits; the locally administered rule)
is contract section 5.5, implemented in `src/vendor/`.

## Logos and favicon

From `packaging/icons/` in `glimta` at `6c253bb`.

<!-- provenance-table -->
| file | sha256 | revision | source |
|---|---|---|---|
| `src/assets/wordmark-on-dark.svg` | `900a919b94d49d9cc8a9d6cee97f4eee736260c5c6b6c5d24ee520c5f860c291` | - | `packaging/icons/svg/wordmark-on-dark.svg` |
| `src/assets/wordmark-on-light.svg` | `99e08810f672938ded52b882943b1c11627550a96f9e8a60b63ce13d14e45a84` | - | `packaging/icons/svg/wordmark-on-light.svg` |
| `src/assets/icon-teal.svg` | `06b04e3dc526005b789a760869d4d6d3f689ae1f3a7fe15ff35c78bef03c060b` | - | `packaging/icons/svg/icon-teal.svg` |
| `public/brand/glimta-on-dark.svg` | `900a919b94d49d9cc8a9d6cee97f4eee736260c5c6b6c5d24ee520c5f860c291` | - | `packaging/icons/svg/wordmark-on-dark.svg` |
| `public/favicon.ico` | `01ce77db5c744874b2b79e5e93e8797750e6d07155603f297435bdcab8e97fe9` | - | `packaging/icons/favicon/favicon.ico` |
| `public/favicon-16.png` | `1a9bc20a447217b791ebfbe0d7dd96a7a4116c854436c0e4a9097fd31d4e3380` | - | `packaging/icons/favicon/favicon-16.png` |
| `public/favicon-32.png` | `491beb6d79cc1a5c503a4a08767672db55082f9e97b8730272d66e65237326b8` | - | `packaging/icons/favicon/favicon-32.png` |
| `public/favicon-48.png` | `f76dbcc0cba05eff4f154a95fef6b80e13e05114f3443fd6362183442386994f` | - | `packaging/icons/favicon/favicon-48.png` |
