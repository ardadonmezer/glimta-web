# Glimta scan export - schema version 3

The JSON file a Glimta application writes for one scan, as a reader has to
understand it. Derived from the Glimta repository at commit `f71679a`; see
`PROVENANCE.md` for which source each section comes from.

## 1. Record

A scan record is one JSON object:

| key                     | type               | required | notes |
|-------------------------|--------------------|----------|-------|
| `schema_version`        | integer            | yes      | `3` for this document. |
| `scanned_at`            | string             | yes      | ISO 8601 with offset, second precision (`2026-10-14T12:00:00+00:00`). |
| `source_platform`       | string             | yes      | `linux`, `windows` or `android`. |
| `networks`              | array of objects   | yes      | One object per BSS (section 2). May be empty. |
| `interface`             | string or null     | no       | The adapter the scan ran on. Android writes none (see 4). |
| `source`                | string or null     | no       | `<origin>:<detail>`, e.g. `iw:wlan0`, `wifimanager:api34`, `mock:<fixture>`. Only the `mock:` prefix carries meaning to readers. |
| `not_available_fields`  | array of strings   | no       | Field names this platform cannot collect (section 4). |
| `not_applicable_fields` | array of strings   | no       | Field names that are meaningless for this record, with evidence (section 4). |

A key the reader does not know is ignored, never an error: a newer writer may
add optional keys without bumping the version.

## 2. Network (one BSS)

The primary key is `bssid`, not `ssid`: one SSID is served by many BSSes.
Written in this order by the Linux application; order is not significant.

| key                    | type                     | nullable | notes |
|------------------------|--------------------------|----------|-------|
| `bssid`                | string, required         | no       | Six lowercase hex octets, colon separated. |
| `ssid`                 | string                   | yes      | `null` with `hidden: true` for a hidden network. The word "hidden" is never written into the data. |
| `hidden`               | boolean                  | no       | |
| `freq_mhz`             | integer                  | yes      | Primary channel frequency. |
| `band`                 | string                   | yes      | `2.4`, `5` or `6`. |
| `channel`              | integer                  | yes      | |
| `channel_source`       | string                   | yes      | Which element the channel came from: `ds`, `ht`, `freq`. |
| `width_mhz`            | integer                  | yes      | 20/40/80/160/320. `null` when it could not be derived - no default 20 is written. |
| `center_freq_mhz`      | integer                  | yes      | The frequency the channel is centred on, not the primary channel frequency. |
| `center_freq2_mhz`     | integer                  | yes      | Second segment centre for 80+80; `null` otherwise. |
| `center_source`        | string                   | yes      | `vht`, `ht`, `primary`, `he-6ghz`, `he-6ghz-inferred`, `eht-6ghz`. Android adds `android-framework` as a fallback source. |
| `signal_dbm`           | number                   | yes      | |
| `encrypted`            | boolean                  | no       | |
| `security`             | string                   | yes      | A label: `Open`, `WPA`, `WPA2`, `WPA3`, `WPA2/WPA3`, `OWE`, `WPA2-Enterprise`, or `WPA/<label>` when a WPA element sits beside RSN. `null` when encrypted but the type could not be derived. |
| `generation`           | integer                  | yes      | 4, 5, 6 or 7 (Wi-Fi generation), or `null`. |
| `generation_basis`     | object                   | yes      | `{"ie": <code or null>, "ignored": <code or null>}`. `ie`: `eht`, `he`, `vht`, `ht`, `legacy-rates`, `no-generation-ie`, Android `android-framework`. `ignored`: `vht-on-2.4`, `vht-band-unknown`. |
| `associated`           | boolean                  | no       | This BSS is the one the device is connected to. |
| `vendor`               | string                   | yes      | Organisation name from the IEEE registry, or `null`. Android writes neither `vendor` nor `vendor_basis`; the reader computes them. |
| `vendor_basis`         | string                   | no       | `oui`, `inferred-from-bssid` (borrowed from a globally administered sibling in the same scan), `unknown`. |
| `station_count`        | integer                  | yes      | From the BSS Load element. `null` when the AP does not publish it - not the same as `0`. |
| `channel_utilisation`  | integer                  | yes      | Raw 0-255 numerator (`N/255`), kept undivided. |
| `last_seen_boottime_s` | number                   | no       | **Omitted** when never measured; never written as `null`. |
| `mfp`                  | string                   | no       | `required`, `capable`, `none`, `no_rsn`. Omitted when not recorded. |
| `group_cipher`         | string                   | no       | A canonical cipher name, a raw selector, or `no_rsn`. Omitted when not recorded. |
| `pairwise_ciphers`     | array of strings         | no       | Canonical names; `[]` when there is no RSN element. Omitted when not recorded. |
| `akm_suites`           | array of strings         | no       | Canonical names; `[]` when there is no RSN element. Omitted when not recorded. |
| `wps`                  | boolean                  | no       | Omitted when not recorded. |
| `rm_neighbor_report`   | boolean                  | no       | 802.11k. Omitted when not recorded. |
| `bss_transition`       | boolean                  | no       | 802.11v. Omitted when not recorded. |
| `ft`                   | boolean                  | no       | 802.11r: any AKM whose canonical name starts with `FT-`. Omitted when not recorded. |
| `not_applicable_fields`| array of strings         | no       | BSS-level list, same meaning as the record-level one (section 4). |

Fields a writer may add later (draft, Android): `mld_address` (a MAC, not
the BSSID) and `mlo_link_id` (0-14). A reader that does not know them ignores
them.

## 3. Closed value lists

A `*_source` / `*_basis` code outside its list is **shown as "unknown
source", never rejected**: a newer writer may add a code, and a reader must
not refuse a file over a label.

Canonical security suite names (selector -> name). A suite outside the list is
written as its raw selector: `00-0F-AC:<n>` or `<OUI, upper, dashed>:<n>`.
Readers never reject an unknown name.

AKM: `00-0F-AC:1` 802.1X · `:2` PSK · `:3` FT-802.1X · `:4` FT-PSK ·
`:5` 802.1X-SHA256 · `:6` PSK-SHA256 · `:7` TDLS · `:8` SAE · `:9` FT-SAE ·
`:10` APPEERKEY · `:11` 802.1X-SUITE-B · `:12` 802.1X-SUITE-B-192 ·
`:13` FT-802.1X-SHA384 · `:14` FILS-SHA256 · `:15` FILS-SHA384 ·
`:16` FT-FILS-SHA256 · `:17` FT-FILS-SHA384 · `:18` OWE · `:19` FT-PSK-SHA384 ·
`:20` PSK-SHA384 · `:24` SAE-EXT-KEY · `:25` FT-SAE-EXT-KEY ·
`50-6F-9A:1` OSEN · `50-6F-9A:2` DPP. (`00-0F-AC:21`, PASN, stays raw.)

Cipher: `00-0F-AC:0` USE-GROUP · `:1` WEP-40 · `:2` TKIP · `:4` CCMP-128 ·
`:5` WEP-104 · `:6` BIP-CMAC-128 · `:7` NO-GROUP-ADDRESSED · `:8` GCMP-128 ·
`:9` GCMP-256 · `:10` CCMP-256 · `:11` BIP-GMAC-128 · `:12` BIP-GMAC-256 ·
`:13` BIP-CMAC-256.

## 4. What a missing value means

Four states, and a reader keeps them apart:

| state            | in the file                                               | meaning |
|------------------|-----------------------------------------------------------|---------|
| value            | key present, non-null                                     | read it. `0` is a real count, `[]` a real empty list. |
| unknown          | key present, `null`                                       | measured, could not be determined. Never guessed or interpolated. |
| not recorded     | key absent                                                | the writer made no claim (an older recording, a field this writer never parsed). |
| not available    | name listed in record-level `not_available_fields`        | the platform cannot collect it at all. A listed field that **carries a value makes the file invalid**: the two claims contradict. |
| not applicable   | name listed in `not_applicable_fields` (record or BSS)    | meaningless for this record, with evidence in the record (for example `interface` on Android). |

Fields that have their own "not applicable" value are never put in a list:
`mfp` / `group_cipher` carry `no_rsn`, `pairwise_ciphers` / `akm_suites`
carry `[]`, `station_count` / `channel_utilisation` carry `null`.

## 5. Versioning

- `schema_version` is a plain integer. `3` is the first version any released
  Glimta wrote; versions 1 and 2 were never released and their shape is not
  documented, so there is no upgrader for them.
- A reader keeps an upgrade chain that starts at 3 and is empty. Each future
  step takes `(version, record)` and returns `(version + 1, record)`, and
  **invents nothing**: a field the older version did not carry becomes
  `null`, never a default. The original version is kept alongside the
  upgraded record so a reader can say why a field is unknown.
- `schema_version` below 3: refused with a clear message ("never released").
- `schema_version` above the reader's current: refused ("written by a newer
  Glimta"); there is no downgrade.
- Upgrades happen in memory; a file on disk is never rewritten.
- Only JSON is an import/exchange format. CSV is an export only and is lossy.

## 6. Vendor lookup (`oui.tsv`)

`oui.tsv`: UTF-8, one entry per line, `<prefix>\t<bits>\t<organisation>`,
no header. `<prefix>` is bare uppercase hex: 6 digits for a 24-bit MA-L
block, 7 for a 28-bit MA-M block, 9 for a 36-bit MA-S block. `<bits>` is
authoritative. The longest matching prefix wins (36, then 28, then 24 bits).
A prefix may appear on more than one line (historical multi-assignments);
the names are joined with ` / `. `Private` is a real name - IEEE's marker
for an undisclosed registrant - distinct from "not in the registry".

A locally administered BSSID (bit 1 of the first octet set) has no OUI. In
the Linux writer it may borrow the vendor of a globally administered sibling
seen in the same scan (`vendor_basis: inferred-from-bssid`). A reader that
has to compute the vendor itself shows such an address as **not a vendor
address**, distinct from unknown.
