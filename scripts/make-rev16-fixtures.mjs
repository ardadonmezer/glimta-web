// The fixtures for contract rev 16 (docs/DECISIONS.md, D62-D68, D74): synthetic
// files written here from the text of the contract. Every address is locally
// administered and every name invented. The Windows files are edge cases made
// here; the producer's own samples are in fixtures/handoff/windows/ (D73). The
// linux-020 files are edge cases made here too, before Linux 0.2.0 was released;
// its own samples are in fixtures/handoff/linux/ (D75). Deterministic:
// `node scripts/make-rev16-fixtures.mjs` rewrites fixtures/rev16/, and
// tests/unit/rev16.test.ts fails if a file differs from what this builds.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const OUT = resolve(import.meta.dirname, "..", "fixtures/rev16");
const START = Date.parse("2026-12-20T10:00:00Z");
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "+00:00");
const round = (v) => Math.round(v * 1e6) / 1e6;
const MLD = "02:00:00:16:01:00";

const PLACE = {
  "2.4": { freq_mhz: 2437, band: "2.4", channel: 6, channel_source: "ds", width_mhz: 20, center_freq_mhz: 2437, center_source: "primary" },
  5: { freq_mhz: 5180, band: "5", channel: 36, channel_source: "ht", width_mhz: 80, center_freq_mhz: 5210, center_source: "vht" },
  6: { freq_mhz: 6135, band: "6", channel: 37, channel_source: "freq", width_mhz: 160, center_freq_mhz: 6185, center_source: "he-6ghz" },
};
const SECURE = { encrypted: true, security: "WPA3", mfp: "required", group_cipher: "CCMP-128", pairwise_ciphers: ["CCMP-128"], akm_suites: ["SAE"], wps: false, rm_neighbor_report: true, bss_transition: true, ft: false };

/** A BSS with a complete element list. */
const bss = (last, ssid, band, signal, extra = {}) => ({
  bssid: `02:00:00:16:00:${last}`,
  ssid,
  hidden: false,
  ...PLACE[band],
  signal_dbm: signal,
  generation: 7,
  generation_basis: { ie: "eht", ignored: null },
  associated: false,
  station_count: null,
  channel_utilisation: null,
  ...SECURE,
  not_applicable_fields: ["center_freq2_mhz", ...("mld_address" in extra ? [] : ["mld_address", "mlo_link_id"])],
  ...extra,
});

/**
 * 4.4, case 2: the list is not empty but fails the complete-list test. RSN was
 * in it, Extended Capabilities, WPS, BSS Load and every generation element were
 * not: those keys are missing, never false or null; the generation is null.
 */
const incomplete = (last, ssid, signal) => ({
  bssid: `02:00:00:16:00:${last}`,
  ssid,
  hidden: false,
  freq_mhz: 5500,
  band: "5",
  channel: 100,
  channel_source: "freq",
  width_mhz: null,
  center_freq_mhz: null,
  center_freq2_mhz: null,
  center_source: null,
  signal_dbm: signal,
  encrypted: true,
  security: "WPA3",
  generation: null,
  generation_basis: { ie: null, ignored: null },
  associated: false,
  mfp: "required",
  group_cipher: "CCMP-128",
  pairwise_ciphers: ["CCMP-128"],
  akm_suites: ["SAE"],
  rm_neighbor_report: true,
});

/** Three members of one MLD, two of them links of the association; the third is false (3.2). */
const mldMembers = () => [
  bss("01", "Orchard", "2.4", -52, { mld_address: MLD, mlo_link_id: 0, associated: true }),
  bss("02", "Orchard", "5", -58, { mld_address: MLD, mlo_link_id: 1, associated: true }),
  bss("03", "Orchard", "6", -67, { mld_address: MLD, mlo_link_id: 2 }),
];

const record = (platform, i, head, networks) => ({ schema_version: 3, scanned_at: iso(START + 4000 + i * 8000), source_platform: platform, ...head, networks });
const bundle = (platform, scans, meta = {}) => ({
  kind: "snapshot",
  bundle_version: 1,
  source_platform: platform,
  meta: { site: { id: "default", name: "Test site" }, area: { id: "area-1", name: "Test area" }, started_at: iso(START), ended_at: iso(START + 4000 + (scans.length - 1) * 8000), warmup_scans: 0, ...meta },
  scans,
});

const DRIFT = [0, -2, 1, -1];
/** `networks` as scan i gives them: the signal drifts and `seen(i, k)` is the last_seen_boottime_s of the k-th BSS. */
const at = (networks, i, seen) => networks.map((n, k) => ({ ...n, signal_dbm: n.signal_dbm + DRIFT[(i + k) % DRIFT.length], last_seen_boottime_s: round(seen(i, k)) }));

const ANDROID = { source: "wifimanager:api35", not_applicable_fields: ["interface"] };
function android(seen) {
  const nets = [...mldMembers(), incomplete("04", "Quarry", -74), bss("05", "Meadow", "2.4", -79)];
  const scans = [0, 1, 2, 3].map((i) => record("android", i, ANDROID, at(nets, i, seen)));
  // The platform did not return Meadow in the third scan.
  scans[2].networks = scans[2].networks.filter((n) => n.ssid !== "Meadow");
  return bundle("android", scans);
}

const ALIAS = "Upstairs desk adapter";
const WINDOWS = { interface: ALIAS, source: `wlanapi:${ALIAS}` };
const windowsNets = () => [
  bss("11", "Orchard", "5", -55, { mld_address: MLD, mlo_link_id: 1, associated: true }),
  bss("12", "Orchard", "6", -63, { mld_address: MLD, mlo_link_id: 2, associated: true }),
  bss("13", null, "2.4", -71, { hidden: true }),
  bss("14", "Meadow", "2.4", -80),
];
/** Heard at different moments; Meadow's value is held in the second scan: no new frame (3.2). */
const windowsSeen = (i, k) => 90000 + (k === 3 && i === 1 ? 0 : i) * 8 + k * 0.4;

// Linux 0.2.0 (D74): the vendor keys always written, a card named by its label.
const CARD = "card 1";
const linux020 = (origin, networks, extra = {}) => record("linux", 0, { interface: CARD, source: `${origin}:${CARD}`, ...extra }, networks.map((n, k) => ({ ...n, vendor: null, vendor_basis: "unknown", last_seen_boottime_s: round(70000 - k * 1.1) })));
const linux020Scan = () =>
  linux020("nl80211", [
    // The Multi-Link element gave the MLD address but no Link ID Info (4.3).
    bss("21", "Orchard", "5", -48, { mld_address: MLD, mlo_link_id: null, associated: true }),
    bss("22", null, "2.4", -55, { ssid_hex: "48e46d" }),
    bss("23", null, "2.4", -61, { hidden: true }),
    incomplete("24", "Quarry", -66),
    // An SSID element longer than 32 octets counts as absent, in a complete list (3.3).
    bss("25", null, "6", -70),
    // 80+80: the one BSS that carries center_freq2_mhz (4.2).
    bss("26", "Meadow", "5", -74, { center_freq2_mhz: 5775, not_applicable_fields: ["mld_address", "mlo_link_id"] }),
    // A backslash of the name itself: 0.2.0 writes decoded text, never iw's escapes (3.3).
    bss("27", "Kiosk\\x41", "2.4", -78),
  ]);
/** 4.1: no BSS of the record has raw elements, so the 12 element-only keys are listed and left out, and no name was received. */
const linux020NotAvailable = () => {
  const bare = (last, signal, extra) => ({
    bssid: `02:00:00:16:00:${last}`, ssid: null, hidden: false, freq_mhz: 5180, band: "5", channel: 36, channel_source: "freq",
    width_mhz: null, center_freq_mhz: null, center_freq2_mhz: null, center_source: null, signal_dbm: signal,
    encrypted: true, security: null, generation: null, generation_basis: { ie: null, ignored: null }, associated: false, ...extra,
  });
  return linux020("iw", [bare("31", -50, { associated: true }), bare("32", -64, { encrypted: false, security: "Open" })], {
    not_available_fields: ["mld_address", "mlo_link_id", "mfp", "group_cipher", "pairwise_ciphers", "akm_suites", "wps", "rm_neighbor_report", "bss_transition", "ft", "station_count", "channel_utilisation"],
  });
};

export function rev16Fixtures() {
  const invisible = "\u061c\u200e\u200f\u2028\u2029";
  return {
    // Every record of a result carries a stamp within 1.6 ms of the others: delivery times.
    "android-delivery-snapshot.json": android((i, k) => 500000.123456 + i * 8 + k * 0.0004),
    // The same phone data with values up to 3 s apart: real hearing times.
    "android-heard-snapshot.json": android((i, k) => 500000.123456 + i * 8 - k * 0.75),
    "windows-scan.json": record("windows", 0, WINDOWS, at(windowsNets(), 0, windowsSeen)),
    "windows-snapshot.json": bundle("windows", [0, 1, 2].map((i) => record("windows", i, WINDOWS, at(windowsNets(), i, windowsSeen)))),
    "linux-card-snapshot.json": bundle("linux", [0, 1, 2].map((i) => record("linux", i, { interface: "card 1", source: "nl80211:card 1" }, at([...mldMembers(), bss("05", "Meadow", "2.4", -79)], i, (s, k) => 70000 + s * 8 - k * 1.1))), { warmup_scans: 1 }),
    "linux-020-scan.json": linux020Scan(),
    "linux-020-not-available.json": linux020NotAvailable(),
    // Two links known, the third member and a neighbour without the key.
    "associated-missing.json": record("android", 0, ANDROID, [...mldMembers(), bss("05", "Meadow", "2.4", -79)].map((n) => {
      const { associated, ...rest } = n;
      return associated ? n : rest;
    })),
    "numbers-out-of-range.json": record("linux", 0, { interface: "wlp2s0", source: "iw:wlp2s0" }, [
      bss("01", "Orchard", "2.4", -52),
      bss("06", "Loud", "2.4", 31, { last_seen_boottime_s: 1e10 }),
      bss("07", "Text", "5", "-40", { channel: "36", width_mhz: 81, last_seen_boottime_s: "soon" }),
      bss("08", "Flag", "6", true, { freq_mhz: 99, station_count: 65536, channel_utilisation: 256, channel: -1 }),
      bss("09", "Quiet", "5", -131, { center_freq_mhz: 100001, generation: "7" }),
    ]),
    "names-invisible.json": bundle("linux", [0, 1].map((i) => record("linux", i, { interface: `card${invisible}`, source: `nl80211:card${invisible}` }, at([bss("01", `A${invisible}B`, "2.4", -52, { associated: true, vendor: `V${invisible}`, vendor_basis: "oui" }), bss("02", "Meadow", "5", -70)], i, (s, k) => 1000 + s * 8 + k))), { site: { id: "s", name: `Site${invisible}` }, area: { id: "a", name: `Area${invisible}` } }),
    "unknown-origin.json": record("linux", 0, { interface: "card 1", source: "carrier-pigeon:loft 3" }, [bss("01", "Orchard", "2.4", -52)]),
    // 3.7: one BSS as the contract writes the fields, one with strange values, also listed.
    "observation-fields.json": record("linux", 0, { interface: "card 1", source: "nl80211:card 1" }, [
      bss("01", "Orchard", "2.4", -52, { element_ids: ["0", "1", "48", "255.107", "221.00-50-F2.4"], element_ids_truncated: false, elements_source: "beacon", beacon_interval_tu: 100, capability: 4401, country: "ZZ" }),
      bss("02", "Meadow", "5", -70, { element_ids: 7, element_ids_truncated: "maybe", elements_source: ["x"], beacon_interval_tu: -5, capability: null, country: { a: 1 }, not_applicable_fields: ["center_freq2_mhz", "country"] }),
    ]),
  };
}

export const fixtureText = (v) => JSON.stringify(v, null, 2) + "\n";

if (import.meta.url === `file://${process.argv[1]}`) {
  mkdirSync(OUT, { recursive: true });
  for (const [name, value] of Object.entries(rev16Fixtures())) writeFileSync(resolve(OUT, name), fixtureText(value));
  console.log(`wrote ${OUT}`);
}
