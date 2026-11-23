# Glimta shared export schema - v1 DRAFT (2026-11-22, rev 13)

Status: DRAFT for Android A1. Not frozen. Written by the Linux planning
side from (a) a read-only discovery of the Linux code at commit f71679a
(SEMA-V1, -V1b, -V1c, 2026-10-12; V1b includes a live iw 6.17 scan with
an MLO AP; SEMA-V1d, 2026-10-18: parser edge rules, ~110 synthetic cases;
SEMA-V1f/g/h, 2026-10-19..20: vendor lookup, security consistency,
single-scan export; SEMA-V1k, 2026-11-10: import of absent keys) and (b) the Linux <-> Android coordination rounds 1-13
(2026-09-24 .. 2026-10-12). Freeze happens after Android A0 and the
golden-table session.

Canonical home later: the open-core repo (docs/). Until then this file is
the reference. Where this draft and the Linux code disagree, Section 9
(Linux 0.1.0 transition) says which one a reader should trust.

Legend: [FIXED] agreed by both sides. [OPEN] waiting on a measurement or
decision; the item names what it waits for.

---

## 1. Principles

1. Do not guess. A value is written only if it was read from the air or
   derived deterministically from what was read.
2. Three ways to say "no value", never mixed:
   - `null`  = the field applies and was looked for, but could not be read
     in this record.
   - key absent = no claim (not recorded, older writer, or the producer
     cannot tell).
   - listed in `not_applicable_fields` / `not_available_fields` = an
     explicit claim (Section 4).
3. The file speaks for itself. A reader never infers platform capabilities
   from `source_platform`; it reads the claims in the file.
4. Closed value lists are owned by the shared contract. Android proposes
   new values; Linux adds them. A reader that meets an unknown value shows
   "unknown" and does NOT reject the file. [FIXED]
5. Raw information elements (IEs) are the primary source on both
   platforms. Framework / tool convenience values are fallbacks and are
   marked as such in the `*_source` / `*_basis` fields. [FIXED]

## 2. File kinds

| kind | Linux 0.1.0 | Notes |
|---|---|---|
| Single scan record (Section 3) | export + import | the only importable kind today |
| Snapshot bundle (Section 7) | not implemented | Linux import planned for 0.2.0 |
| Snapshot zip (Section 7a) | not implemented | the scan files inside are single scan records; a Linux 0.1.0 user can unzip and import them one by one (the manifest is rejected as "not a scan") |
| Anonymised share (`.anon.json`) | export only | NOT importable; not part of this contract |

Android exports its point measurement as a snapshot bundle. Until Linux
0.2.0 it SHOULD also offer "export as single scans" (one single-scan record
per scan) so that the data can be imported into Linux 0.1.0. [FIXED, D1]

## 3. Single scan record

JSON, UTF-8. One object.

### 3.1 Record-level fields

| name | type | rule |
|---|---|---|
| `schema_version` | int, = 3 | REQUIRED. Plain integer (not semver). |
| `scanned_at` | string, ISO-8601 UTC, seconds, `+00:00` suffix | REQUIRED. Wall-clock time the scan result reached the app (Linux: iw returned; Android: scan-results broadcast/callback). Per-BSS timing is in `last_seen_boottime_s`. |
| `source_platform` | `"linux"` \| `"windows"` \| `"android"` | REQUIRED, exact case |
| `networks` | list of BSS objects (3.2) | REQUIRED |
| `interface` | string \| null | Linux: interface name. Android: omit and list in `not_applicable_fields` (single interface; the phone MAC is not exposed). |
| `source` | string `"<origin>:<detail>"` \| null | Linux: `"iw:<ifname>"`. Android: `"wifimanager:api<SDK_INT>"`, e.g. `"wifimanager:api33"` (API level at scan time, not at export; it changes framework behaviour). No device model (fingerprinting). Not sent to Hedy. |
| `not_applicable_fields` | list of field names | optional, Section 4 |
| `not_available_fields` | list of field names | optional, Section 4 |

### 3.2 Per-BSS fields

"Always" = the key is always written by Linux (value may be null).
Group S = optional security block: written by any current writer; ABSENT
means "not recorded" (older record); never written as null.

| name | type | rule / source |
|---|---|---|
| `bssid` | string, lower case, colons | REQUIRED |
| `ssid` | string \| null | The SSID bytes decoded as strict UTF-8 (no other encoding is tried). null when hidden, or when the bytes are not valid UTF-8 (then `ssid_hex`, see 3.3). Linux 0.1.0 also writes null when the SSID element is missing altogether (Section 9). |
| `ssid_hex` | string | NEW, 3.3. Only when the SSID bytes are not valid UTF-8. Linux writes from 0.2.0. |
| `hidden` | bool | always. The ONLY source for "hidden": SSID element with length 0 or all bytes zero. Do not infer hidden from `ssid == null`. |
| `freq_mhz` | int \| null | primary channel frequency |
| `band` | `"2.4"` \| `"5"` \| `"6"` \| null | derived from frequency |
| `channel` | int \| null | |
| `channel_source` | `"ds"` \| `"ht"` \| `"freq"` \| null | where the channel number came from |
| `width_mhz` | int \| null | operating width of the AP (Section 5) |
| `center_freq_mhz` | int \| null | centre of the operating block (Section 5) |
| `center_freq2_mhz` | int \| null | second segment, 80+80 only; otherwise see Section 4 |
| `center_source` | closed list, Section 5 | source of width + centre (one element gives both) |
| `signal_dbm` | number \| null | |
| `last_seen_boottime_s` | number | seconds since boot when the BSS was last heard. ABSENT if unknown (never null). Android: `ScanResult.timestamp` / 1e6. Only comparable within one device and one boot. Used for the freshness rule (Section 6). |
| `encrypted` | bool | Privacy bit of Capability Information. Android cannot read the fixed fields; it derives: RSN (48) or WPA vendor element present -> true; else framework capabilities contain `[WEP` (AOSP sets it from the Privacy bit) -> true; else false. Compared in the golden table. Without raw IEs: 4.1 (may then be absent). |
| `security` | label, closed list (5.3) \| null | null = encrypted but type undeterminable; without raw IEs: 4.1 |
| `generation` | int 4..7 \| null | WiFi generation |
| `generation_basis` | object `{"ie": X, "ignored": Y}` | closed lists, 5.2 |
| `associated` | bool | this device is associated to this BSS. MLO: every link of the device's multi-link association is `true` (Android API 34+: MloLink ACTIVE or IDLE; below API 34 only the WifiInfo BSSID). Readers MUST accept more than one `associated: true` per record. |
| `vendor` | string \| null | Linux only; Android OMITS (Section 8) |
| `vendor_basis` | `"oui"` \| `"inferred-from-bssid"` \| `"unknown"` | Linux only; Android OMITS |
| `station_count` | int \| null | BSS Load element; null = element absent, or body not exactly 5 octets (both BSS Load fields null then); 0 is a real value |
| `channel_utilisation` | int 0..255 \| null | BSS Load, raw (x/255) |
| `mfp` (S) | `"required"` \| `"capable"` \| `"none"` \| `"no_rsn"` | from RSN Capabilities |
| `group_cipher` (S) | suite name (5.4) \| `"no_rsn"` | |
| `pairwise_ciphers` (S) | list of suite names; `[]` when no RSN | |
| `akm_suites` (S) | list of suite names; `[]` when no RSN | RSN element only (not WPA1, not WAPI, not OWE transition vendor IE) |
| `wps` (S) | bool | WPS vendor element present |
| `rm_neighbor_report` (S) | bool | 802.11k, RM Enabled Capabilities. A bit beyond the element's length counts as 0 (false). |
| `bss_transition` (S) | bool | 802.11v, Extended Capabilities. A bit beyond the element's length counts as 0 (false). |
| `ft` (S) | bool | 802.11r: true iff any AKM name starts with `FT-` |
| `mld_address` | string (BSSID format) \| null | NEW, Section 4.3. Linux writes from 0.2.0. |
| `mlo_link_id` | int 0..14 \| null | NEW, Section 4.3. Linux writes from 0.2.0. |
| `not_applicable_fields` | list of field names | optional, Section 4 |

### 3.3 SSID encoding [FIXED, 2026-10-17]

The SSID element carries 0-32 raw bytes with no declared encoding.

| SSID bytes | `ssid` | `ssid_hex` | `hidden` |
|---|---|---|---|
| length 0, or all bytes 0x00 | `null` | absent | `true` |
| valid UTF-8 (RFC 3629, strict) | decoded text | absent | `false` |
| not valid UTF-8 | `null` | lower-case hex of the raw bytes, no separators (e.g. `"48e46d"`) | `false` |
| SSID element absent from the IE list | `null` | absent | `false` (no evidence of hiding; readers show "name not received") |
| SSID element longer than 32 octets (malformed) | `null` | absent | `false` (treated as absent) |

- No guessing: Latin-1 or other legacy encodings are never tried.
- Valid UTF-8 may contain spaces at either end, a backslash or control
  characters; they are kept and written as normal JSON string escapes.
- Display [FIXED in principle, 2026-10-23; form OPEN]: the file stays
  lossless; neutralising happens when a name is shown. A reader never
  prints a control character (Unicode category Cc: U+0000-001F, U+007F,
  U+0080-009F) or a bidi control (U+202A-202E, U+2066-2069) raw on a
  screen, in a terminal or in a list; it shows it in a visible escaped
  form. The exact form, and whether further characters (U+2028/2029,
  U+200E/200F, U+061C, other Cf) are included, is decided together with
  Linux 0.2.0 and applies to both platforms (Section 11, item 5).
- `ssid_hex` absent = the SSID is fully given by `ssid` (or the BSS is
  hidden). It is not listed in `not_applicable_fields`.
- Privacy: `ssid_hex` carries the network name. Anonymised shares and Hedy
  treat it exactly like `ssid` (replaced by the same placeholder, never
  sent raw).
- Linux: iw prints the SSID escaped (`\xNN` for every byte outside printable
  ASCII 0x20-0x7e, for the backslash, and for a space at either end). Linux turns that text
  back into bytes before applying this table. Linux 0.1.0 does this for
  valid UTF-8, except when the decoded name holds a control or bidi
  control character (L9-21); for non-UTF-8 bytes it still writes the iw escape text in
  `ssid` and no `ssid_hex` (Section 9; full rule from 0.2.0). iw prints an
  SSID element longer than 32 octets as `SSID: <invalid: N bytes: xx ...>`
  (N >= 33 hex bytes, a text no real 32-octet SSID can produce); Linux
  0.1.0 recognises it and treats the element as absent.

### 3.4 Fixed-length elements [FIXED]

An element whose standard length is fixed is unusable when its length is
different (shorter or longer): DS Parameter set 1 octet, HT Capabilities
26, HT Operation 22, BSS Load 5. Unusable = the fields it would give are
read as missing (channel: next source; width: Section 5.1; BSS Load: both
fields null). Element presence still counts for generation (5.1b). Linux
gets this from iw, which decodes these elements only at their exact
length (per iw source; not verified on 6.17).

Not in the schema (by decision): detection ratio (X/N), method counters,
"interrupted" flag, BSSID aliases, vendor (Android), RSN Override fields.

## 4. Not applicable / not available [FIXED]

### 4.1 Lists

- `not_available_fields` (record level): "this platform cannot collect this
  field in this record". Written only when NO BSS in the record has raw
  IEs - never because of API level alone, and never when some BSSes have
  IEs. It lists every IE-only field the producer does not fill from a
  framework fallback: at least `mld_address`, `mlo_link_id`, the 8 group S
  fields and `station_count`, `channel_utilisation`. Their keys are then
  omitted on every BSS (group S is still never null).
- A single BSS without raw IEs in a record where other BSSes have them: no
  list; its IE-only keys are omitted (no claim): group S, BSS Load, MLD.
- `station_count` / `channel_utilisation` are `null` only on a BSS whose
  IEs were read and carry no (usable) BSS Load element; without IEs the
  keys are omitted (null would claim "no BSS Load").
- Without raw IEs, `encrypted` and `security` come from the framework
  capabilities string (AOSP InformationElementUtil.Capabilities; read on
  AOSP main, API 30 and 33 behaviour to be measured by Android, Section 11
  item 6):
  - `encrypted` = true if the string contains "[WEP", or at least one part
    that starts with "[WPA", "[RSN", "[OSEN" or "[WAPI" and is not
    "[RSN-OWE_TRANSITION-..." (an open OWE-transition BSS); else false.
  - `security` follows 5.3 with RSN/WPA unknown: `Open` when `encrypted` is
    false, `null` when it is true. No other label is derived from the
    framework string (no basis field; 5.3a reads only the RSN AKM set).
  - Capabilities string empty (the framework builds it from the IE list, so
    with no IEs it can be empty, without even "[ESS]") or not captured:
    both `encrypted` and `security` are omitted (no claim). The two keys are
    written together or omitted together. Linux 0.1.0 reads the absent keys
    as null (L9-22).
  Width, centre and generation use the `android-framework` fallback.
- `not_applicable_fields` (BSS or record level): "this field does not apply
  here" (example: second centre segment on a 20 MHz BSS; MLD fields on a
  non-MLD BSS).
- A field named in either list MUST NOT carry a value in the same scope.
  If it does, the file is contradictory and the validator rejects it.
- No list = no claim.

### 4.2 Which channel wins (D2)

If a field has its own "does not apply" value, that value is used and the
field is NEVER listed in `not_applicable_fields`. Per field:

| field | how "does not apply" is written |
|---|---|
| `mfp`, `group_cipher` | value `"no_rsn"` |
| `pairwise_ciphers`, `akm_suites` | `[]` |
| `station_count`, `channel_utilisation` | `null` (no BSS Load element) - Linux 0.1.0 practice, kept |
| `center_freq2_mhz` | `not_applicable_fields` |
| `mld_address`, `mlo_link_id` | `not_applicable_fields` (4.3) |
| `interface` (Android) | record-level `not_applicable_fields` |

Any new field states its rule here before it is written.

### 4.3 MLD fields and the evidence rule

A "not applicable" claim says "had the element been there, we would have
seen it". It may only be written when that is shown by the record itself.

- Evidence (record scope): at least one BSS in the record has a Basic
  Multi-Link element (ext. ID 107) in its raw IEs. Derived by the reader
  from the file (a BSS carrying the `mld_address` key, value or null); no
  separate field.
- Complete IE list: the BSS's raw IE list is non-empty AND contains the
  SSID element (0, zero length allowed) AND Supported Rates (1).

| situation | write |
|---|---|
| MLE present, MLD address read | value (also when the BSS IE list is incomplete) |
| MLE present, field unreadable (framework link id -1; Link ID Info subfield absent) | `null` |
| MLE absent, record has evidence, BSS IE list complete | BSS `not_applicable_fields` |
| MLE absent, record has no evidence | key absent |
| MLE absent, BSS IE list incomplete | key absent |
| record has no raw IEs at all | record `not_available_fields` |

Rows are per field: `mld_address` and `mlo_link_id` are judged separately
(an MLE with an MLD address but no Link ID Info gives a value + `null`).
`mld_address` is its own address, not a BSSID: in the V1b scan no MLD
address equalled any BSSID, and one AP carried two MLDs whose addresses
differ only in the first octet (locally administered variants). Hedy
tokenises it separately (`mld_<n>`) per full address.

Reader rule: `not_applicable` for an MLD field in a record where no BSS
carries the key is an unsupported claim; read it as "no claim", do not
reject the file.

Parsing the Basic Multi-Link element (MLE):
- Only the Basic variant (type 0) counts as evidence and fills the MLD
  fields; other MLE types are ignored.
- A malformed Basic MLE is still "MLE present": an MLD address read in
  full from Common Info is written, any field that cannot be read is
  `null` (row 2).
- Link ID 15 (outside 0..14) -> `mlo_link_id` null.
- Common Info longer than the defined fields is accepted (forward
  compatibility); reserved bitmap bits are ignored.
- More than one Basic MLE in one BSS: the first one counts.
- A fragmented MLE (continued in Fragment elements, 242) is not
  reassembled; it is treated as malformed (MLD address written if Common
  Info in the first fragment holds it in full, later fields null).
  Fragmented = a Fragment element follows the MLE immediately (the MLE's
  length of 255 is not checked separately).
- An MLE whose body is shorter than 2 octets has no readable type: not
  Basic, not evidence.

The pattern applies only to fields where "element present = field
applies". Optional sub-fields (e.g. EHT Operation Information, which BE90U
sends only at 320 MHz) are NOT covered: their absence proves nothing.

Linux: writes MLD fields and MLD `not_applicable` from 0.2.0. The source
is verified (SEMA-V1b, Section 8): iw 6.17 decodes the Basic Multi-Link
element in the normal dump. Until Linux reads with `-u`, hidden APs look
incomplete (their zero-length SSID element is not printed), so they get
"key absent" instead of `not_applicable` - the safe direction.

## 5. Value lists

### 5.1 Width and centre - `center_source` [FIXED]

`width_mhz` is the width the AP operates on, from its beacons / probe
responses, independent of the receiving device. Linking width is a
different quantity and is not in this field.

Order: EHT -> VHT -> HE -> HT. Each element is a width source only in
its band: EHT Operation Information and HE 6 GHz Operation Information on
6 GHz only, VHT Operation on 5 GHz only, HT Operation on 2.4 and 5 GHz
only (both for 40 MHz and for `primary` / 20 MHz; on 6 GHz HT Operation is
never a width source).

- Element ABSENT (or not a source in this band) -> go to the next one. An
  absent optional sub-field counts as absent (EHT Operation without its
  Information sub-field -> go to HE).
- Element PRESENT but unusable -> `width_mhz`, `center_freq_mhz`,
  `center_freq2_mhz`, `center_source` all `null`. Do NOT fall through:
  the next element can give a wrong value (a cut EHT element on a 320 MHz
  AP would read as HE 160).
- Unusable means: short or garbled field; reserved width code; a needed
  centre segment is 0 (VHT segment 1; HE 6 GHz / EHT segment 0 at any
  width; segment 1 at 160/320 where it is needed); VHT code 1 with
  segment 2 not 0 and a segment difference that is not 8 and not > 16;
  VHT old code 3 (80+80) with segment 2 = 0 (no difference rule for this
  old code); HE 6 GHz code 3 with a difference
  that is not 8 and not > 16; decoded lines that contradict the raw octets; HT secondary
  channel offset above/below while "STA Channel Width" is 20 MHz.
- VHT Operation width code 0 (20/40 MHz) is not unusable: it means "see
  HT" -> go to HT Operation.
- No operation element at all (also in an incomplete IE list): all four
  `null`. There is no 20 MHz default.
- `primary` / 20 MHz only from HT Operation "no secondary channel" with a
  known `freq_mhz`; without `freq_mhz` all four are `null`.
- Segment difference 8 -> 160 MHz, centre = the 160 MHz block's segment.
  Difference > 16 -> 80+80: `width_mhz` 80, `center_freq_mhz` = segment 1
  centre, `center_freq2_mhz` = segment 2 centre. Difference 16 is invalid
  (unusable).
- VHT old code 2 (160): centre = segment 1; segment 2 is not read.
- Centre from segment index: 5 GHz 5000 + 5 x n; 6 GHz 5950 + 5 x n,
  except 6 GHz index 2 -> 5935 MHz (IEEE channel 2).
- HT 40: centre = primary +10 MHz (above) or -10 MHz (below).

| value | meaning |
|---|---|
| `primary` | no operation element gave a wider block; centre = primary |
| `ht` | HT Operation (2.4 GHz 40 MHz, 5 GHz 40 MHz) |
| `vht` | VHT Operation (5 GHz 80/160) |
| `he-6ghz` | HE Operation, 6 GHz Operation Information, width code 0-2 |
| `he-6ghz-inferred` | same, width code 3, 160 vs 80+80 resolved from segment difference |
| `eht-6ghz` | EHT Operation Information (6 GHz only; 320 MHz lives only here) |
| `android-framework` | Android framework `channelWidth` fallback, used only when no IE is available (cannot see 320 on WiFi 6E phones) |

A 5 GHz EHT value does not exist. Puncturing is not modelled.
Closed 2026-10-18: a 5 GHz AP without VHT Operation that signals width only
via HE Operation's VHT sub-field was seen 0 times in 114 Android A0
records; reopens if seen.

Linux 0.1.0 differs in the unusable cases (Section 9); it aligns in 0.2.0.

### 5.1a Band, channel, `channel_source` [FIXED = Linux 0.1.0]

- Band from `freq_mhz` only, limits inclusive: 2.4 = 2401-2495, 5 =
  5150-5924, 6 = 5925-7125 MHz. Outside (4.9 GHz included): `band` null.
- Channel, first source that gives a number: DS Parameter set channel ->
  HT Operation "primary channel" -> formula from `freq_mhz`.
  `channel_source` = `ds` | `ht` | `freq`; none -> both null. Sources are
  not cross-checked (a DS channel that contradicts the frequency is
  written as given).
- Formula: 2.4: 2484 -> 14; 2412..2472 with (f-2412) % 5 == 0 ->
  (f-2407)/5. 5 GHz band: (f-5000) % 5 == 0 -> (f-5000)/5 (no further
  range check; 5900 -> 180). 6 GHz band: 5935 -> 2; 5955..7115 with
  (f-5955) % 5 == 0 -> (f-5950)/5. Otherwise null (5925 and 7125 are band
  6 with channel null).

### 5.1b Generation, `generation_basis` [FIXED = Linux 0.1.0]

Element presence only (Capabilities OR Operation; contents not read):
- EHT -> 7 (`eht`); else HE -> 6 (`he`); else VHT on band 5 or 6 -> 5
  (`vht`); else HT -> 4 (`ht`).
- VHT on band 2.4 (no HE/EHT): HT present -> 4, `ie` `ht`, `ignored`
  `vht-on-2.4`; no HT -> generation null, `ie` null, `ignored`
  `vht-on-2.4`. Band unknown: the same with `vht-band-unknown`. With HE or
  EHT present VHT is not noted (`ignored` null).
- None of EHT/HE/VHT/HT, but Supported rates or Extended supported rates
  present -> null, `legacy-rates`. None of them at all -> null,
  `no-generation-ie`.

### 5.2 Other source / basis lists

- `channel_source`: `ds` | `ht` | `freq` | null.
- `generation_basis.ie`: `eht` | `he` | `vht` | `ht` | `legacy-rates` |
  `no-generation-ie` | `android-framework` (fallback to getWifiStandard,
  only without raw IEs) | null.
- `generation_basis.ignored`: `vht-on-2.4` | `vht-band-unknown` | null.
- `vendor_basis` (Linux only): `oui` | `inferred-from-bssid` | `unknown`.

### 5.3 Security labels

`Open` | `WPA` | `WPA2` | `WPA3` | `WPA2/WPA3` | `OWE` | `WPA2-Enterprise`,
and `WPA/<label>` when an old WPA element is present alongside RSN; null
when encrypted but undeterminable.
Cross-BSS consistency is NOT stored; it
is derived when reading (`consistent` | `expected_6ghz` | `inconsistent`).

### 5.3a Label derivation [FIXED for v1 = Linux 0.1.0 behaviour]

Read from the Linux code (iw_parser `_rsn_label` / `_parse_security`,
f71679a) and run as a truth table (SEMA-V1c). Android implements the same
sets and the same order 1:1, so mixed APs get the same label.

Inputs: RSN element present?, its AKM list (canonical names, 5.4), WPA
(vendor) element present?, Privacy bit. MFP and ciphers NEVER change the
label (they fill their own fields). The WPA element's own AKMs are never
read.

    SAE_SET = {SAE, FT-SAE, SAE-EXT-KEY, FT-SAE-EXT-KEY}
    PSK_SET = {PSK, FT-PSK, PSK-SHA256, PSK-SHA384, FT-PSK-SHA384}

    rsn_label(akms):                      # akms = RSN AKM list
        if RSN "Authentication suites" field is absent: akms = [802.1X]
        if any in SAE_SET and any in PSK_SET:  return "WPA2/WPA3"
        if any in SAE_SET:                     return "WPA3"
        if "OWE" in akms:                      return "OWE"
        if any name contains "802.1X":         return "WPA2-Enterprise"
        if any in PSK_SET:                     return "WPA2"
        return null

    label:
        if RSN present:
            L = rsn_label(akms)
            return ("WPA/" + L) if (WPA present and L != null) else L
        if WPA present:   return "WPA"
        if Privacy bit:   return null      # encrypted, type undeterminable
        return "Open"

`encrypted` = true whenever RSN or WPA is present (even with Privacy off),
else the Privacy bit.

Reference rows (all verified on Linux):

| RSN AKMs (no WPA unless noted) | label |
|---|---|
| PSK / PSK-SHA256 / FT-PSK | WPA2 |
| SAE / SAE-EXT-KEY / FT-SAE / FT-SAE-EXT-KEY / SAE+SAE-EXT-KEY | WPA3 |
| PSK+SAE / PSK+PSK-SHA256+SAE+SAE-EXT-KEY | WPA2/WPA3 |
| OWE | OWE |
| 802.1X / 802.1X-SHA256 / FT-802.1X / 802.1X-SUITE-B / 802.1X-SUITE-B-192 | WPA2-Enterprise |
| PSK+802.1X | WPA2-Enterprise |
| SAE+OWE | WPA3 |
| OWE+802.1X | OWE |
| DPP, FILS-*, FT-FILS-*, TDLS, APPEERKEY, raw (e.g. 00-0F-AC:21) | null |
| empty AKM list | null |
| suites field absent (default 802.1X) | WPA2-Enterprise |
| PSK+SAE with WPA element | WPA/WPA2/WPA3 |
| raw AKM with WPA element | null (WPA presence not visible in the label) |
| WPA element only | WPA |
| Privacy bit, no RSN/WPA | null |
| no Privacy, no RSN/WPA | Open |

Known limitations of v1 (kept on purpose for parity; candidates for a
coordinated change in Linux 0.2.0 + Android):
- No `WPA3-Enterprise` label: 802.1X-SHA256 (with MFP required) and
  802.1X-SUITE-B-192 are WPA3-Enterprise modes but are labelled
  `WPA2-Enterprise`.
- Mixed sets lose information by precedence (PSK+802.1X ->
  WPA2-Enterprise; SAE+OWE -> WPA3).
- WPA-only networks are not split into WPA-PSK / WPA-Enterprise.
- A null label means "Privacy bit without RSN/WPA" OR "RSN without any
  PSK/SAE/OWE/802.1X AKM"; `akm_suites` tells them apart.

### 5.3b RSN element parsing [FIXED for v1 = Linux 0.1.0 behaviour]

Fields in order: version, group cipher, pairwise count + list, AKM count +
list, RSN Capabilities, PMKID count + list, group management cipher.
- Element ends at a field boundary: the remaining fields take the short
  element defaults (5.4).
- A count runs past the end of the element: stop there; that field and
  all later ones take the defaults; the remaining bytes are ignored.
- Element shorter than 2 octets: all defaults.
- Group S fields are never null.
Known limitation of v1: a malformed element is read as if the AP had left
the fields out (e.g. an AKM overrun gives `akm_suites` [`802.1X`] and the
label `WPA2-Enterprise`). Linux reads iw text, where an overrun shows as a
"bogus tail data" line (per iw source; not verified on 6.17) and the later
fields are missing. Candidate for a coordinated change in Linux 0.2.0 +
Android.

### 5.3c Security consistency [FIXED = Linux 0.1.0] - derived, not stored

Group: the user's own network = every heard BSS whose SSID equals the
SSID of the connected BSS (or the SSID the user picked), all APs / mesh
nodes included. Not grouped by MLD; links that are only announced (not
heard) are not in the group. Own network hidden -> `unknown`
(`own_network_hidden`); no own network -> `unknown` (`no_own_network`).

Inputs: only the label (5.3) and the band of each BSS. AKM, MFP,
`encrypted` and flags are not used. A null label is a label of its own; a
null band is never 6.

1. One distinct label in the group -> `consistent` (a single BSS too).
2. Drop BSSes on band 6 whose label is `WPA3` or `OWE`. Exactly one
   distinct label left (any label: `WPA2/WPA3`, `WPA2`, `Open`, ...) ->
   `expected_6ghz` (6 GHz allows only WPA3 / OWE).
3. Otherwise `inconsistent`. Common label = the most frequent (tie: the
   first in record order); differing BSSes = label != common.

| group (band:label) | result |
|---|---|
| 2.4:WPA2/WPA3, 5:WPA2/WPA3, 6:WPA3 | expected_6ghz |
| 2.4:WPA2, 5:WPA2 | consistent |
| 2.4:WPA2, 5:WPA2/WPA3 | inconsistent (common WPA2, differing 5) |
| 2.4:WPA2, 6:WPA3 | expected_6ghz |
| 2.4:WPA2/WPA3, 6:OWE | expected_6ghz |
| 2.4:Open, 6:OWE | expected_6ghz |
| 5:WPA3 (one BSS) | consistent |
| 2.4:WPA2/WPA3, 5:null | inconsistent |
| 2.4:WPA2/WPA3, band null:WPA2 | inconsistent |
| 5:WPA2, 5:WPA2/WPA3 | inconsistent (tie: first in order) |
| 2.4:WPA2/WPA3, 5:WPA3, 6:WPA3 | inconsistent (differing 2.4) |
| 6:WPA3, 6:OWE | inconsistent (nothing left after step 2) |
| 2.4:WPA2/WPA3, 6:WPA3, 6:OWE | expected_6ghz |
| 6:WPA2/WPA3, 2.4:WPA2/WPA3 | consistent |

### 5.4 Suite names [FIXED, A-K19]

Names tied to IEEE suite selectors 00-0F-AC:N. A suite not in the list is
written raw: `00-0F-AC:<n>` (decimal) or `<OUI-UPPER-DASHED>:<n>` for
vendor suites. Readers show "unknown suite", never reject.

AKM: 1 `802.1X`, 2 `PSK`, 3 `FT-802.1X`, 4 `FT-PSK`, 5 `802.1X-SHA256`,
6 `PSK-SHA256`, 7 `TDLS`, 8 `SAE`, 9 `FT-SAE`, 10 `APPEERKEY`,
11 `802.1X-SUITE-B`, 12 `802.1X-SUITE-B-192`, 13 `FT-802.1X-SHA384`,
14 `FILS-SHA256`, 15 `FILS-SHA384`, 16 `FT-FILS-SHA256`,
17 `FT-FILS-SHA384`, 18 `OWE`, 19 `FT-PSK-SHA384`, 20 `PSK-SHA384`,
24 `SAE-EXT-KEY`, 25 `FT-SAE-EXT-KEY`. 21-23 (incl. PASN) stay raw.

Cipher: 1 `WEP-40`, 2 `TKIP`, 4 `CCMP-128`, 5 `WEP-104`, 6 `BIP-CMAC-128`,
8 `GCMP-128`, 9 `GCMP-256`, 10 `CCMP-256`, 11 `BIP-GMAC-128`,
12 `BIP-GMAC-256`, 13 `BIP-CMAC-256`.

Short RSN element defaults (fields omitted in the element): AKM
[`802.1X`], pairwise [`CCMP-128`], group `CCMP-128`, RSN Capabilities 0
(-> `mfp` `"none"`; not told apart from a Capabilities field without MFP
bits).

Linux canonical copy: docs/kararlar.md "Guvenlik suite adlari - kapali
kanonik liste (R4c)"; tests/test_suites.py keeps code and doc equal.

### 5.5 Vendor lookup [FIXED = Linux 0.1.0]

Table: the open core's `glimta/core/data/oui.tsv` - IEEE RA MA-L + MA-M +
MA-S, fetched 2026-09-02T11:00:31Z; sha256
`7827b1a19b0a026a5ba81b82999fcef7cbb6d6b6ed3612c806c739b0d7e87f62`,
1827024 bytes, 53787 lines (24 bit 40049, 28 bit 6573, 36 bit 7165).
Line: `<prefix hex>\t<bits>\t<name>`, no header. Until the open core is
public the file is handed over directly with this hash; the v0.1.0 tag is
then checked against it.

- Global BSSID (12 hex): prefix 36 -> 28 -> 24 bits, first hit (longest
  wins); a prefix with several owners gives the names joined by " / ".
  Hit -> `vendor_basis` `oui`; none -> vendor null, `unknown`.
- Locally administered BSSID (first octet & 0x02): its own prefix is
  never looked up. From the GLOBAL BSSIDs of the same scan, take those
  with the same key (octet 4, octet 5, octet 6 & 0xF0) and collect their
  vendor names; exactly one distinct name -> that name,
  `inferred-from-bssid`; zero or several -> null, `unknown`. Octets 1-3
  are not compared (known limit: 16-bit collision space). Same scan only.
- 18 table prefixes have the LA bit set themselves; in a scan they follow
  the LA rule.

## 6. Signal and freshness [FIXED]

Aggregates are NOT stored. A reader computes them from the scans of a
bundle:
- A sample is fresh if `last_seen_boottime_s` is greater than in the
  previous scan of the same BSS, or the BSS was absent from the previous
  scan. Repeats served from a cache are not samples.
- So a producer writes, in each scan, every BSS the platform returned for
  that scan, cache repeats included, each with its `last_seen_boottime_s`.
  Absence from a scan means the platform did not return the BSS; it never
  means "returned but not fresh". This also keeps the associated BSS in
  every scan (5.3c, rule engine) and gives 4.3 the whole record.
- A result delivered twice (same results, no fresh sample) is not written
  as a second scan; a scan with an empty `networks` list would lower every
  BSS's detection count.
- A BSS missing from one scan is not evidence that it is gone; readers
  report presence over the bundle (count of scans with a fresh sample),
  not from a single scan.
- min / max / mean only over fresh samples; one fresh sample = one value
  (never a fake range); no fresh sample = "seen, current signal could not
  be read".

## 7. Snapshot bundle - DRAFT [FIXED shape, OPEN details]

Linux import: 0.2.0. Base: Linux M12 design (docs/m12-tasarim.md,
"Disa aktarim bicimi"), adapted here.

```json
{
  "kind": "snapshot",
  "bundle_version": 1,
  "source_platform": "android",
  "meta": {
    "site":  {"id": "default", "name": "Home"},
    "area":  {"id": "living-room", "name": "Living room"},
    "started_at": "2026-10-12T07:30:00+00:00",
    "ended_at":   "2026-10-12T07:30:41+00:00",
    "warmup_scans": 0
  },
  "scans": [ { single scan record, Section 3 }, ... ]
}
```

- `meta` [FIXED, 2026-11-15]: `site` REQUIRED (`id` + `name`);
  `area` optional (`id` + `name`), key absent = measurement not tied to an
  area; `started_at`, `ended_at` REQUIRED (format as `scanned_at`);
  `warmup_scans` REQUIRED (Android 0).
- `site` / `area`: there is always a site; the default site id is
  `default`. Ids are opaque strings, unique only within one device
  (Android: `default` or a UUID; the example's slug is only an example).
  Display names are separate from ids. Import never merges by id; every
  import is its own source.
- `scans`: complete single-scan records, REQUIRED, in the order the
  producer received the results. `scanned_at` is expected to be
  non-decreasing along that order; readers use the order as given and do
  not re-sort (Section 6 compares each scan with the previous one). The
  reader derives scan count, timing and intervals from them; there is no
  `interval` field (closes the "interval not applicable" item).
- `warmup_scans`: number of leading scans the producer considers warm-up.
  Android: 0. [OPEN] Linux keeps a warm-up scan (scan_00) and its
  detection logic uses it as reference; whether the bundle carries it
  (recommended: yes, with `warmup_scans: 1`) is decided when Linux
  implements the export.
- Method counters, "interrupted" flag, aliases: not in the bundle.
- Reading [FIXED, 2026-11-22]: `kind`, `bundle_version` (1) and `meta`
  are checked first; if they fail, the bundle is rejected. Each scan is
  then checked as a single scan record (Section 3); a scan that fails is
  skipped and the reader shows how many were skipped. A bundle with no
  valid scan left is rejected. An unknown `bundle_version` is rejected
  ("made by a newer Glimta"), like an unknown `schema_version`.
- [OPEN] Further validator details (own gate; separate from the scan
  schema version).

## 7a. Snapshot zip [FIXED, 2026-11-22]

The same snapshot as Section 7, with each scan in its own file. Android
offers it so that Linux 0.1.0, which cannot read Section 7, can import the
scans one by one (D1). Once Linux reads Section 7 (0.2.0) the zip may be
dropped by the producer; readers keep reading it.

- File: extension `.zip`; MIME `application/zip`. Some transports send
  `application/octet-stream`, so a reader detects the zip by its content
  (local file header signature `PK\x03\x04`), not by MIME.
  Android name: `glimta-scans-YYYYMMDDTHHMMSSZ.zip` (measurement start,
  UTC); the name is not part of the contract.
- `manifest.json` in the root, REQUIRED. It is the Section 7 object with
  `scans` replaced by `scan_files`: a list of entry names in the same
  order as `scans` in Section 7 (order received; readers do not re-sort).
  Everything else as Section 7: `kind` "snapshot", `bundle_version` 1,
  `source_platform`, `meta`. There is no separate `kind` for the
  manifest: a file with `scan_files` is a manifest, a file with `scans`
  is a Section 7 bundle; having both, or neither, is invalid. A manifest
  read on its own (outside its zip) is rejected, never shown as a
  snapshot without scans. `scans` is not allowed in a zip manifest.
- Scan entries: each a complete single scan record (Section 3,
  `schema_version` 3). Names: printable ASCII, end in `.json`, no `/` or
  `\`, not starting with `.`, at most 100 characters, unique ignoring
  case; `manifest.json` is reserved. The pattern is free (Android:
  `scan-NN-YYYYMMDDTHHMMSSZ.json`, NN from 01, time = that scan's
  `scanned_at`); readers take names only from `scan_files`.
- Container: entries in the root only; no directory entries, no nested
  archives, no files other than `manifest.json` and the listed scans.
  Compression method 8 (deflate) or 0 (stored) only. General-purpose flag
  bit 3 (data descriptor) and bit 11 (UTF-8 name) are allowed; encryption
  (bit 0) is not. Extra fields, entry dates and the archive comment carry
  no meaning and are ignored. ZIP64 is not needed within the limits below;
  a reader may reject it.
- Limits (reader): at most 512 entries; at most 8 MiB uncompressed per
  entry; at most 64 MiB uncompressed in total. Enforce them while
  decompressing (stop at the limit), not only from the sizes in the
  headers, which can be wrong. No ratio rule; real files compress 15-20x.
  For scale: about 1.2 KB per BSS; Android 4 scans of about 20 BSS are
  about 100 KB uncompressed, 5-7 KB zipped; about 250 KB per scan in a
  crowded place (about 200 BSS).
- Reading: reject the zip if `manifest.json` is missing or invalid, if an
  entry is not listed in `scan_files`, if a listed entry is missing, or
  if a container rule above is broken. Then each scan as in Section 7
  "Reading": a scan that fails is skipped and counted; no valid scan
  left -> reject.
- Linux 0.1.0: has no zip import. A user who unzips and imports every
  file gets the scans; `manifest.json` is rejected as "not a scan".

## 8. Platform notes

Android:
- vendor / vendor_basis: omitted. The desktop computes the vendor from the
  BSSID with its own OUI table on import (Linux 0.2.0; see Section 9).
  For its own UI Android uses the same table and rule (5.5).
- Width, centre, generation, security, MLD: parsed from raw IEs
  (`getInformationElements`, API 30+). Framework values only as fallback.
- Never pass a framework 0 through as a value; map it to null or to the
  rules of Section 4.
- `interface`: omitted + record-level `not_applicable_fields`.
- Scans: every scan result delivered to the app is a scan, including
  results of scans other apps triggered; the reader derives timing from
  `scanned_at`. The app cannot tell a partial result from a full one (no
  public API signal). AOSP broadcasts results to apps only after full-band
  scans (2.4 + 5 + DFS; WifiScanner "band scanned"); whether that covers
  6 GHz and whether vendor builds (Sony) behave the same is not verified
  (Section 11 item 7).

Linux:
Verified on iw 6.17 with a live scan (SEMA-V1b, 19 BSS, 2.4/5/6 GHz, two
MLDs on the RT-BE90U):
- Basic Multi-Link element: decoded by iw itself, identical with and
  without `-u`:
      Multi-Link:
          MLD MAC: <address>      -> mld_address
          Link ID: <n>            -> mlo_link_id
              EML Capabilities: 0x....
  No per-STA profile output. iw does not decode the Reduced Neighbor
  Report (IE 201), so a link that was not heard directly is invisible on
  Linux (no affiliated-link list).
- Hidden SSID: with `-u` the zero-length SSID element is printed as a bare
  `Unknown IE (0):` line (no data). Without `-u` nothing about the SSID
  element is printed. So the "complete IE list" test needs `-u` on Linux;
  without it 3 of 19 BSSes were false incompletes in the V1b scan.
  Linux 0.2.0 reads with `-u`.
- Undecoded elements are printed only with `-u`: `Unknown IE (N)` or
  `Unknown Extension ID (N)` (seen: IE 76, 201, 244; Ext 38, 39, 59, 110).
- A BSS can appear with an empty element list (no SSID, no Supported
  Rates; seen once in V1b). Linux 0.1.0 records it as `hidden: true`
  (Section 9).

## 9. Linux 0.1.0 transition (what a Linux 0.1.0 reader/writer does)

Ids (L9-n) are used in the golden-table report: a difference listed here
is "known-L", not a failure. W = what Linux writes (matters for the golden
table); R = what Linux does when it reads an imported file.

| id | kind | topic | Linux 0.1.0 behaviour |
|---|---|---|---|
| L9-1 | R | Unknown keys in an imported scan (MLD fields, `not_*_fields`) | accepted, not type-checked; dropped in memory (not shown, not used by Hedy, not re-exported); raw file bytes kept on disk under `scans/imported/` |
| L9-2 | R | Closed lists (`mfp`, `*_source`, `*_basis`, labels) on import | not value-checked; misspelt codes are accepted silently. Android should test its output against this document. |
| L9-3 | R | Type errors in several per-BSS fields | not checked (validator gap; 0.2.0) |
| L9-4 | W | `center_freq2_mhz` on non-80+80 BSSes | written as `null` (Android: `not_applicable_fields`); in Linux 0.1.0 files read that `null` as "no claim" |
| L9-5 | R | vendor on Android files | not computed on import; shows unknown (0.2.0 computes from OUI) |
| L9-6 | R | `android-framework` source value | unknown value -> shown as unknown |
| L9-7 | R | Snapshot bundle import | rejected ("not a scan"); import single scans instead |
| L9-8 | W | hidden vs empty IE list | both recorded as `hidden: true` (cannot tell apart) |
| L9-9 | W | SSID bytes not valid UTF-8 | `ssid` holds iw's escape text (e.g. `"H\\xe4m"` in JSON), no `ssid_hex`; readers show it as-is and do not try to decode it. Valid UTF-8 is decoded (3.3). |
| L9-10 | W | LA-bit BSSIDs | not separated from "not in table" (0.2.0) |
| L9-11 | W | SSID element absent | `hidden: true` (without `-u` a real hidden AP also shows no SSID line; 0.2.0 reads with `-u` and applies 3.3) |
| L9-12 | W | Width: element present but unusable | falls through to the next element (often HT 40) instead of `null` (5.1) |
| L9-13 | W | Width: HE 6 GHz / EHT segment 0 = 0 at 20-80 MHz | accepted; centre written as 5950 MHz |
| L9-14 | W | Width: HT offset with "STA Channel Width" 20 | read as 40 MHz (the STA width line is not read) |
| L9-15 | W | Width: VHT or HT Operation on 6 GHz | used as a width source |
| L9-16 | W | Width: 6 GHz segment index 2 | centre written as 5960 MHz (not 5935) |
| L9-17 | W | Width: HT "no secondary" without `freq_mhz` | `width_mhz` 20 with centre and source `null` |
| L9-18 | W | MLD fields | `mld_address`, `mlo_link_id` never written (0.2.0) |
| L9-19 | W | `not_applicable_fields` / `not_available_fields` | never written (0.2.0) |
| L9-20 | W | `-u` not used | follows from L9-11: hidden APs look incomplete; with L9-18 there are no MLD keys anyway (0.2.0 reads with `-u`) |
| L9-21 | W | Valid UTF-8 SSID holding a control or bidi control character | the whole `ssid` keeps iw's escape text exactly as iw printed it (not re-escaped by Linux), e.g. `"Caf\\xc3\\xa9\\x0a"` in JSON for "Café" + LF; `hidden: false`, no `ssid_hex`. Trigger: at least one character of Unicode category Cc (U+0000-001F, U+007F, U+0080-009F) or one of U+202A-202E, U+2066-2069; nothing else (U+2028/2029, U+200E/200F, U+061C, ZWJ/ZWNJ and other Cf are decoded). Hidden is decided on the bytes first, so an all-zero SSID is still `hidden: true`. Readers treat it like L9-9. Reason: Linux 0.1.0 prints decoded names unescaped to a terminal and into CSV. 0.2.0 writes 3.3 (decoded text) and escapes on display |
| L9-22 | R | Absent per-BSS keys on import | only `bssid` is required; every other key may be absent and the file is still accepted, with no warning (Linux 0.1.0 has no "accepted with gaps" signal). An absent core key from 3.2 (e.g. `channel`, `station_count`, `channel_utilisation`) becomes `null` in memory, so the UI and Hedy treat "no claim" as "read but unreadable". Linux 0.1.0 cannot re-export an imported scan (the single-scan download is the last live scan only); the in-memory model would write that key as `null`. Absent group S keys and `last_seen_boottime_s` stay absent in the model; a partial group S is kept as given, with no consistency check. The copy kept on disk stays byte-identical. A BSS with no width, centre or signal is listed but not drawn in the spectrum. |
| L9-23 | R | `bssid` not in lower case with colons | not normalised on import: the value is kept as given. Only matters for files that break 3.2; such a BSS gets a different spectrum colour and sort position than the same BSS from a live Linux scan. |

Not differences (by design, Section 8): Linux writes `vendor` /
`vendor_basis` and `interface`, Android omits them; `source` and
`source_platform` differ.

## 10. Golden table (parser test) [FIXED]

Expected values come from the AP's own configuration (ASUS RT-BE90U),
one row per configuration; fields not visible in the admin UI are marked
"no independent truth" and compared parser vs parser. Only the RT-BE90U's
BSSIDs are compared (the AiMesh nodes carry the same SSIDs with their own
capabilities). Android keeps raw IE bytes as fixtures.

When: after the Linux 0.1.0 tag (target mid-November 2026).

Configurations (one change per row from B0; 6 GHz allows only WPA3/OWE):
B0 2.4 GHz 20 / 5 GHz 80 / 6 GHz 160 MHz, 2.4+5 WPA2/WPA3, 6 WPA3, MLO SSID
on; B1 2.4 GHz 40; B2 5 GHz 160 (DFS: no capture before CAC ends);
B3 6 GHz 320; B4 2.4+5 WPA2; B5 2.4+5 WPA3; B6 2.4+5 Open (plus OWE if the
router offers it); B7 MLO SSID off; B8 optional WPA/WPA2 if offered.
Each row: 2-3 minutes after the change, then in the same minute Linux
(`glimta-scan --interface wlp2s0 --scan-via pkexec --json`, plus a raw
`iw dev wlp2s0 scan dump -u` as reference only), Pixel and Xperia
(phones associated to the RT-BE90U).

Report: field | expected | Linux | Android | verdict, verdict = match /
diff / known-L (L9-n id) / no-truth. Measured quantities (signal,
`last_seen_boottime_s`, BSS Load values) are not compared for equality.
Files with real SSIDs/BSSIDs stay on the desk; reports are masked.

## 11. Open items

1. Android A0: framework-0 fields (not applicable vs unreadable),
   timestamp behaviour, throttling, encrypted/associated sources,
   incomplete-IE counts, hidden-SSID element presence.
2. Snapshot bundle details (Section 7): further validator rules; Linux
   `warmup_scans`.
3. Linux reader: more than one `associated: true` (MLO) - check rule
   engine subject selection (0.2.0).
4. Freeze, after the golden-table session.
5. Display form of control and bidi control characters in SSIDs (3.3,
   "Display"); decided with Linux 0.2.0, same on both platforms.
6. Android: framework capabilities without raw IEs (4.1) on API 30 and 33
   (emulator + Xperia), and the count of IE-less records with an empty
   string in the A0 data.
7. Android: per-band BSS counts in results triggered by other apps (Pixel
   and Xperia), to check that they are full-band scans incl. 6 GHz (8).
