# Handoff samples

Byte copies of the sample files the Linux and Android sides handed over for
the web viewer (2026-11-22), each written against contract rev 11
(`schema/shared-export-schema-v1-draft.md`), and the two section 7a zips
the Android app wrote on two phones (2026-11-26, Glimta for Android 0.1.10,
commit 0b99df5, under contract rev 13; D46). They are never edited here;
`scripts/check-provenance.mjs` checks each against the sha256 below, and
`tests/unit/golden.test.ts` holds the expected reading of every file,
written from the contract.

- `linux/`: made from the Linux 0.1.0 code. Network names and addresses
  were replaced with made-up ones, but the vendor prefix of each BSSID was
  kept, so a lookup can find a name; the hand-made bundles invent signal and
  timing values (the Linux side's README says so). Because the prefixes are
  real, these files stay out of the demo and the screenshots (D38).
  `android-snapshot-synthetic-v1.json` came later (2026-12-24, contract rev
  16): an Android-style snapshot in which every name, address and time is
  invented (D71).
- `android/`: synthetic (`02:00:00:...` addresses, invented names). The
  `-pixel` and `-xperia` zips are the app's own java.util.zip output from
  its test fixture (flags 0x0808, deflate; the Xperia's entries carry a
  9-byte `UT` extra field, the Pixel's none); the suffix is added here.
  `02-single-scan-with-ies.json` is derived from a real scan's channels,
  widths and security values: it is used in tests and never in the demo,
  screenshots or documentation.

The two READMEs that came with the files were not copied (they describe
other repositories); their sha256 for reference: `linux/README.md`
`3a201454fdee576d8263b88a416d9fcbeb6affa15f45101181a235123239f303`,
`android/README.md`
`122a9bf3757f4cb4590de4d164af4bc96768704b30ed3d53d4654ebb2191cad1` (2026-11-22),
`119c13db32638f9d76bc8a4783058d8a79c9822a75af7e0b315558ab38906170` (2026-11-26,
with the phone zips).

<!-- provenance-table -->
| file | sha256 | what it is | contract |
|---|---|---|---|
| `fixtures/handoff/linux/linux-scan.json` | `fcc2fb90b70308d6ecec4a19d26b12702b55d9cacb74e47e20b4a9cfeab5d612` | Linux 0.1.0 single scan, 8 BSS, 3 hidden, vendor in the file | 3, 9 |
| `fixtures/handoff/linux/contract-scan-not-available.json` | `8f6fa56b0f20f99f3b1bffd14faa58fb245ab938fabfe0c8807d0072b87eb933` | record-level `not_available_fields` (12 IE-only fields) | 4.1 |
| `fixtures/handoff/linux/contract-snapshot.json` | `564a1cb3cb31c0d7296e12379a446971cdf99e6341cd719b6fc740b72f9d4bd6` | snapshot, site + area, 5 scans, `warmup_scans: 1`, one BSS missing from scan 4 | 7, 6 |
| `fixtures/handoff/linux/contract-snapshot-one-scan.json` | `e8d6264cc7a7318801006f187e419ac52d4b13ecdc2889159aa4970e1b7c1c80` | snapshot, one scan, `started_at == ended_at` | 7 |
| `fixtures/handoff/linux/contract-snapshot-no-area.json` | `cfb6170bca4bad2d9bd938bcb435eeb3378d8694d3673297c4d6bcb86f1ba21b` | snapshot without `meta.area`, 3 scans | 7 |
| `fixtures/handoff/linux/edge-unsupported-version.json` | `01f837b89490b6bfc7f0b96fbadaad2ce6480c9396ab0013ff014d7c3d895a7f` | `schema_version: 4`: refused as newer | 3.1 |
| `fixtures/handoff/linux/edge-unknown-enum.json` | `7be9a2d36fd6896ed878740edac21be9f931dac1cf392fd3bcf8eba0f40a7b49` | `center_source: "future-value"`: shown as unknown, file kept | 1.4 |
| `fixtures/handoff/linux/edge-snapshot-bad-scan.json` | `1f7be8ff7882ee7815880309051fb3de1fdadbe2cd1017436e46907eaeb4165d` | snapshot, `scans[1]` has a BSS without `bssid` | 3.2, D27 |
| `fixtures/handoff/linux/android-snapshot-synthetic-v1.json` | `5f6fd2165f6c15a3b3df6264d153db19c41dd69ed4fd46d026b092208acdb4f7` | Android-style snapshot, 4 scans (14, 11, 14, 14 BSS), two links of one MLD associated, delivery times, no vendor keys, 84830 bytes | 5.5, 6, 7 |
| `fixtures/handoff/android/01-single-scan-no-ies.json` | `6dc9d6e752b4a0229fbddc9e857dd59d4f8e87971d9b1ec21072a7482253cc5a` | Android, no raw IEs: `not_available_fields`, `not_applicable_fields`, `android-framework` | 4.1, 8 |
| `fixtures/handoff/android/02-single-scan-with-ies.json` | `a8bdea303c3619dd5f27d936f072b4417d556b1849f01f9dc9edea9a7e766747` | Android with IEs: group S, BSS Load, MLD, 320 MHz, hidden; tests only | 3.2, 4.3 |
| `fixtures/handoff/android/03-edge-single-scan.json` | `7c1b1d414bde6b251ed4cdd412819e3814f5bf5bc6ce595423ca90addf69ed78` | unknown closed-list values, absent keys, `ssid_hex`, unknown keys | 1.4, 3.3 |
| `fixtures/handoff/android/04-edge-snapshot-no-area.json` | `b91b037a0c4d9703d9e9770718fdd481811ac2ca7713cfcdaf18d2967ff42ef3` | snapshot without area, UUID site id, non-ASCII site name | 7 |
| `fixtures/handoff/android/glimta-snapshot-20261114T210005Z.json` | `51d79e1dc907ab8cc1d6298301061d52d759f6052f81d889c747354e8700561c` | snapshot, 3 scans, site + area | 7 |
| `fixtures/handoff/android/glimta-scans-20261114T210005Z.zip` | `62a0c00a7954ef6edef26e0d037cf1a3266e85b953c56e115d96ab1fcab96866` | pre-7a single scans in a zip, no manifest: must be rejected (`manifest_missing`) | 7a |
| `fixtures/handoff/android/glimta-scans-20261114T210005Z-pixel.zip` | `8ffa4ceb825624257b58db29a3cc4d1d7637ce5e37dced00c250f7a0162bb8a1` | Android 0.1.10 on a Pixel 8 Pro (Android 17): section 7a zip, 3 scans, flags 0x0808, no extra field | 7a, 7, 5.5 |
| `fixtures/handoff/android/glimta-scans-20261114T210005Z-xperia.zip` | `cfb5d00df1f67ffe6eb9a19b0e5237e7439d16c904bd19a8632ca98c023a045e` | Android 0.1.10 on an Xperia 1 IV (Android 13): section 7a zip, 1 scan, flags 0x0808, 9-byte `UT` extra field | 7a, 7, 5.5 |
