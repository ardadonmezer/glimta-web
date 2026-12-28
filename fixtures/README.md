# Fixtures

Every file here is hand-written and synthetic: invented SSIDs, generic
interface names, BSSIDs whose vendor prefixes are real registry entries
(so a lookup has something to find) with invented device parts. Vendor names
that appear are those registry entries (`schema/oui.tsv`), not observations. None of these is, or is derived from, a real scan.

| file | what it exercises |
|---|---|
| `v3-linux.json` | a full Linux record: all three bands, hidden network, inferred vendor, multi-owner prefix, `Private`, unknown width and generation, BSS Load |
| `v3-android.json` | an Android record: no vendor keys (the viewer looks them up), `not_available_fields`, `not_applicable_fields` at record and BSS level, MLO draft keys passed through |
| `v3-unknown-codes.json` | unrecognised `*_source` / `*_basis` / band / platform codes, shown as "unknown source" |
| `v3-malicious-ssid.json` | HTML and script in every string field; must render as text |
| `v3-not-available-conflict.json` | a field listed in `not_available_fields` that carries a value: invalid |
| `v3-minimal.json` | only the required keys: everything else "not recorded" |
| `v3-empty.json` | a scan with no networks |
| `v2-unsupported.json`, `v4-newer.json` | the version gate |
| `invalid-shape.json`, `no-schema-version.json`, `not-an-object.json`, `not-json.txt` | friendly errors |
| `v3-synthetic-showcase.json` | an Android-style record with raw IEs, locally administered addresses only (no vendor prefix): MLO links over three bands, 320 MHz, hidden, OWE, Enterprise, unread width. The screenshots use it (D35, I2) |
| `rev16/` | contract rev 16, built by `scripts/make-rev16-fixtures.mjs`: Android-style snapshots with delivery times and with real hearing times, a Linux-style snapshot with `interface` "card 1", missing `associated` keys, numbers out of range, invisible characters, an unknown origin, observation fields. `windows-scan.json` and `windows-snapshot.json` are made here from the contract and stay as edge cases (a held value, an alias with spaces); the Windows app's own samples are in `handoff/windows/`. `linux-020-scan.json` and `linux-020-not-available.json` are made here from the contract too and stay as edge cases (D74); the samples Linux 0.2.0 wrote itself are in `handoff/linux/` (D75) |
| `handoff/` | the Linux, Android and Windows sample files, among them an Android-style snapshot (D71), the Windows files (D73) and the Linux 0.2.0 files (D75) with invented data, byte copies with sha256 (`handoff/PROVENANCE.md`) |

Zip fixtures are not stored: `scripts/make-zip-fixtures.mjs` builds them from
the handoff Linux bundles in the tests.
