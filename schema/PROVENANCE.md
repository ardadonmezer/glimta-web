# Provenance of `schema/`

Everything in this directory is vendored from the Glimta repository
(`glimta`, the Linux application) at one named commit. Nothing here is edited
by hand; to update, re-vendor against a newer commit and change this note.

| file                     | source in `glimta`                                   | commit    |
|--------------------------|------------------------------------------------------|-----------|
| `oui.tsv`                | `glimta/core/data/oui.tsv` (byte-identical copy)     | `f71679a` |
| `oui-meta.json`          | `glimta/core/data/oui-meta.json` (byte-identical)    | `f71679a` |
| `export-schema-v3.md`    | derived - see below                                  | `f71679a` |

SHA-256 of `oui.tsv` at vendoring: `7827b1a19b0a026a...` (first 16 hex digits;
run `sha256sum schema/oui.tsv` for the full value).

## The schema contract is derived, not copied

At commit `f71679a` the Glimta repository has no single export-schema
document. The scan record format is defined by code and decision records,
and `export-schema-v3.md` restates them in one place. Every section names
the source it was derived from:

- field list, types, nullability and omission rules:
  `glimta/core/models/network.py` (`Network.to_dict`, `ScanResult.to_dict`,
  `OPTIONAL_SECURITY_FIELDS`, `SCHEMA_VERSION`);
- validation rules and the version gate:
  `glimta/core/scan_schema.py` (`_TOP_REQUIRED`, `_TOP_OPTIONAL`,
  `_NETWORK_REQUIRED`, `_NETWORK_OPTIONAL`, `MIN_SUPPORTED_SCHEMA`,
  `CURRENT_SCHEMA`, `_UPGRADERS`, `upgrade`, `validate`);
- closed value lists: `glimta/core/scanner/generation.py`,
  `glimta/core/scanner/iw_parser.py` (channel, centre and MFP codes),
  `glimta/core/vendor.py` (`vendor_basis`), `glimta/core/models/frequency.py`
  (bands), `glimta/core/scanner/suites.py` (suite names);
- the OUI table format: `glimta/core/data/README.md`;
- the export decisions (platform and version stamps, the upgrade chain
  starting at 3, JSON as the only import format, canonical suite names):
  `docs/kararlar.md`, section "EXPORT SÖZLEŞMESİ";
- the record-level status lists (`not_available_fields`,
  `not_applicable_fields`): the shared-schema rule agreed between the Linux
  and Android applications, recorded in the Android repository's decision log
  (rule K-A0-19) and restated in `docs/DECISIONS.md` here.

The IEEE registries behind `oui.tsv` are public data published by the IEEE
Registration Authority; `oui-meta.json` records which registries, from where,
and when they were fetched.
