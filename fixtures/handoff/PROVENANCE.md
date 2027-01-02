# Handoff samples

Byte copies of the sample files the Linux and Android sides handed over for
the web viewer (2026-11-22), each written against contract rev 11, and the two section 7a zips
the Android app wrote on two phones (2026-11-26, Glimta for Android 0.1.10,
commit 0b99df5, under contract rev 13; D46), and files the Windows app's own
writers made from invented data (2026-12-27, contract rev 16; D73), and two
scans written by the Linux 0.2.0 export from invented data (2026-12-27; D75),
and the five packages that came with contract rev 17 (2027-01-01; D88).
They are never edited here;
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
  invented (D71). `linux-0.2.0-scan.json` and `linux-0.2.0-scan-no-elements.json`
  were written by the export of the released Linux 0.2.0 from invented data; every
  address is `02:00:00:00:00:...`. They carry `age_s`, agreed for contract rev 17
  (D75, D76). `rev17/` holds example packages for contract rev 17; every name,
  address and place in them is invented.
- `android/`: synthetic (`02:00:00:...` addresses, invented names). The
  `-pixel` and `-xperia` zips are the app's own java.util.zip output from
  its test fixture (flags 0x0808, deflate; the Xperia's entries carry a
  9-byte `UT` extra field, the Pixel's none); the suffix is added here.
  `02-single-scan-with-ies.json` is derived from a real scan's channels,
  widths and security values: it is used in tests and never in the demo,
  screenshots or documentation.
- `windows/`: written by the Windows app's own code over a made-up radio and
  a made-up clock; every name, address (`d6:e7:a1:...`, locally administered)
  and time is invented. Two single scans, one of a multi-link and one of a
  single-link connection, and one snapshot folder (`snapshot-meta.json`, the
  warm-up `scan_00.json` and ten scans). The viewer does not open the folder;
  the tests assemble a section 7 bundle from its scans. Only these 14 of the
  32 files handed over are copied, under the paths they came with, each
  checked against the Windows side's own SHA256SUMS.txt.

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
| `fixtures/handoff/linux/linux-0.2.0-scan.json` | `a518539ca95e4c515e1fc2083ba98c4261f04cef74b6737a15d5a14169905474` | Linux 0.2.0 single scan, 7 BSS: "card 1", `ssid_hex`, BSS-level `not_applicable_fields`, `mlo_link_id: null`, an incomplete element list, a BSS without an SSID element, a hidden one, `age_s` | 3, 4.2, 4.3, 4.4 |
| `fixtures/handoff/linux/linux-0.2.0-scan-no-elements.json` | `09c6a39dc812fec7b4393dac1b8ff04e06009c0175754f896b94ba8e0bc7f00a` | Linux 0.2.0 single scan without raw elements, 2 BSS: record-level `not_available_fields` (12), no names received, `age_s` | 4.1, 3.3 |
| `fixtures/handoff/linux/rev17/1-session.zip` | `a655d039c2d1b3c102c5d7cb4c82364464bc33a75965bef08948a8daadf9e6f3` | session package, 7 turns, the 4th skipped, 6 scans | 7b |
| `fixtures/handoff/linux/rev17/2-snapshot.zip` | `f612e77dce9baf24b02b89ea13f2793bca546f1b17254fefcb6a5e87d0fa764d` | snapshot package, 1 warm-up scan and 10 more, `files`, `producer`, `last_heard_basis` | 7a, 7b |
| `fixtures/handoff/linux/rev17/3-snapshot-single.json` | `e7683337cd5c49c397830420c18b46cd71bbf9f12aae929f037df6c1e3e996e5` | the same snapshot as one JSON file | 7 |
| `fixtures/handoff/linux/rev17/4-walktest.zip` | `600e92f6ab2574d2e9baced9f118754e00442c2154834e340c415e6a0762410c` | walk test package: refused as an unknown kind | 7b |
| `fixtures/handoff/linux/rev17/5-snapshot-masked.zip` | `6b63564222ad7503fc08c5bdd634b6e61e9da04235781aaf9b049d147ae26768` | masked snapshot package | 7b |
| `fixtures/handoff/android/01-single-scan-no-ies.json` | `6dc9d6e752b4a0229fbddc9e857dd59d4f8e87971d9b1ec21072a7482253cc5a` | Android, no raw IEs: `not_available_fields`, `not_applicable_fields`, `android-framework` | 4.1, 8 |
| `fixtures/handoff/android/02-single-scan-with-ies.json` | `a8bdea303c3619dd5f27d936f072b4417d556b1849f01f9dc9edea9a7e766747` | Android with IEs: group S, BSS Load, MLD, 320 MHz, hidden; tests only | 3.2, 4.3 |
| `fixtures/handoff/android/03-edge-single-scan.json` | `7c1b1d414bde6b251ed4cdd412819e3814f5bf5bc6ce595423ca90addf69ed78` | unknown closed-list values, absent keys, `ssid_hex`, unknown keys | 1.4, 3.3 |
| `fixtures/handoff/android/04-edge-snapshot-no-area.json` | `b91b037a0c4d9703d9e9770718fdd481811ac2ca7713cfcdaf18d2967ff42ef3` | snapshot without area, UUID site id, non-ASCII site name | 7 |
| `fixtures/handoff/android/glimta-snapshot-20261114T210005Z.json` | `51d79e1dc907ab8cc1d6298301061d52d759f6052f81d889c747354e8700561c` | snapshot, 3 scans, site + area | 7 |
| `fixtures/handoff/android/glimta-scans-20261114T210005Z.zip` | `62a0c00a7954ef6edef26e0d037cf1a3266e85b953c56e115d96ab1fcab96866` | pre-7a single scans in a zip, no manifest: must be rejected (`manifest_missing`) | 7a |
| `fixtures/handoff/android/glimta-scans-20261114T210005Z-pixel.zip` | `8ffa4ceb825624257b58db29a3cc4d1d7637ce5e37dced00c250f7a0162bb8a1` | Android 0.1.10 on a Pixel 8 Pro (Android 17): section 7a zip, 3 scans, flags 0x0808, no extra field | 7a, 7, 5.5 |
| `fixtures/handoff/android/glimta-scans-20261114T210005Z-xperia.zip` | `cfb5d00df1f67ffe6eb9a19b0e5237e7439d16c904bd19a8632ca98c023a045e` | Android 0.1.10 on an Xperia 1 IV (Android 13): section 7a zip, 1 scan, flags 0x0808, 9-byte `UT` extra field | 7a, 7, 5.5 |
| `fixtures/handoff/windows/a-scan-multi-link/glimta-20300301-090008.json` | `a422a1fabe1132b22f35a733e07b60140d8f62ea28d9edda96727fe84894fdd9` | Windows single scan, 14 BSS, two links of one MLD associated, a hidden BSS, one without a name | 3, 4.3, 4.4 |
| `fixtures/handoff/windows/c-snapshot-multi-link/2030-03-01_09-00-05/scan_00.json` | `6f675e56fde35aa6ce02960a1338c2e2955d9e0d677c3aba4cb078671d4eaa1b` | the folder's warm-up scan, 14 BSS | 3, 7 |
| `fixtures/handoff/windows/c-snapshot-multi-link/2030-03-01_09-00-05/scan_01.json` | `29444b875432532a8e620be2a80399a18e552b9fbf82ec75dccf5d84b6f13c35` | scan 1 of 10 of the folder, 14 BSS | 3, 6 |
| `fixtures/handoff/windows/c-snapshot-multi-link/2030-03-01_09-00-05/scan_02.json` | `9ba04e9d3318113f49827bf0f5ddaa6779ba035cf8a10f9027770a8a11f44b3f` | scan 2 of 10 of the folder, 14 BSS | 3, 6 |
| `fixtures/handoff/windows/c-snapshot-multi-link/2030-03-01_09-00-05/scan_03.json` | `0eb4df5524401851986656084e16b88169b777e27f509aa591d12cc2f1e19afb` | scan 3 of 10 of the folder, 14 BSS | 3, 6 |
| `fixtures/handoff/windows/c-snapshot-multi-link/2030-03-01_09-00-05/scan_04.json` | `6a756185d8414e234c592ed7e1ae8cd2c610617d77c37aea414d312a88b93a02` | scan 4 of 10 of the folder, 14 BSS | 3, 6 |
| `fixtures/handoff/windows/c-snapshot-multi-link/2030-03-01_09-00-05/scan_05.json` | `e0d4a8f659d0e0d4879643c7971ebc78a55d53f36564c7ee3733731535ecccf9` | scan 5 of 10 of the folder, 14 BSS | 3, 6 |
| `fixtures/handoff/windows/c-snapshot-multi-link/2030-03-01_09-00-05/scan_06.json` | `12806573a0e779a1b5efecd1f914985e9b54493714eea916dcb32855c527c52a` | scan 6 of 10 of the folder, 14 BSS | 3, 6 |
| `fixtures/handoff/windows/c-snapshot-multi-link/2030-03-01_09-00-05/scan_07.json` | `1763d156da3dd910fa9915c717b4ead2dd32a4f2fe5aff79f2ee289e96afe099` | scan 7 of 10 of the folder, 14 BSS | 3, 6 |
| `fixtures/handoff/windows/c-snapshot-multi-link/2030-03-01_09-00-05/scan_08.json` | `5607d8353fdd835504c16a37b69d74def1ba03cee215549ee300b358cb4c6bcc` | scan 8 of 10 of the folder, 14 BSS | 3, 6 |
| `fixtures/handoff/windows/c-snapshot-multi-link/2030-03-01_09-00-05/scan_09.json` | `e46113254904bd3be4403f2e4c6a1e7cee131080c7cda45cf57410440c34d3e1` | scan 9 of 10 of the folder, 14 BSS | 3, 6 |
| `fixtures/handoff/windows/c-snapshot-multi-link/2030-03-01_09-00-05/scan_10.json` | `5231dd238a788e142017dadb624e798503a6e719ad80e3d9c5fa8db0456e5fa5` | scan 10 of 10 of the folder, 14 BSS | 3, 6 |
| `fixtures/handoff/windows/c-snapshot-multi-link/2030-03-01_09-00-05/snapshot-meta.json` | `685d5d28e8d9ac7e2e2311f062858589398f875e48e0b44aa11659f6ab3d14bf` | the record of the snapshot folder: refused with its own message | D73 |
| `fixtures/handoff/windows/e-scan-single-link/glimta-20300301-090008.json` | `bebd234c873fac824e6544067de8739cc22ecba0400f6454ff38ae5d05bd06d7` | the same surroundings on a single-link connection, one BSS associated | 3 |
