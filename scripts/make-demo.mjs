// The demo snapshot (Phase 2a addendum 2, L6; docs/DECISIONS.md, D38): one
// invented network - SSIDs office, lab, guest and one hidden network on
// 2.4, 5 and 6 GHz - measured in five scans, the first a warm-up. Every
// address is locally administered (02:00:00:00:00:xx), so no vendor prefix
// is real. Site and area names are invented and neutral. Deterministic:
// `node scripts/make-demo.mjs` rewrites public/demo/demo-snapshot.json, and
// tests/unit/demo.test.ts fails if the file differs from what this builds.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const OUT = resolve(import.meta.dirname, "..", "public/demo/demo-snapshot.json");
const MLD = "02:00:00:00:01:01";
const START = Date.parse("2026-11-20T09:00:00Z");
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "+00:00");

/** One BSS as Android writes it with raw IEs (contract 3.2). */
function bss(i, o) {
  const open = o.security === "Open";
  const owe = o.security === "OWE";
  const n = {
    bssid: `02:00:00:00:00:${String(i).padStart(2, "0")}`,
    ssid: o.hidden ? null : o.ssid,
    hidden: !!o.hidden,
    freq_mhz: o.freq,
    band: o.band,
    channel: o.channel,
    channel_source: o.band === "6" ? "freq" : "ds",
    width_mhz: o.width,
    center_freq_mhz: o.centre,
    center_source: o.centreSource,
    signal_dbm: o.signal,
    last_seen_boottime_s: 0,
    encrypted: !open,
    security: o.security,
    generation: o.generation,
    generation_basis: { ie: o.ie, ignored: null },
    associated: !!o.associated,
    station_count: o.stations ?? null,
    channel_utilisation: o.util ?? null,
    mfp: open ? "no_rsn" : o.mfp,
    group_cipher: open ? "no_rsn" : "CCMP-128",
    pairwise_ciphers: open ? [] : ["CCMP-128"],
    akm_suites: open ? [] : o.akm,
    wps: false,
    rm_neighbor_report: true,
    bss_transition: !owe,
    ft: false,
  };
  if (o.link !== undefined) {
    n.mld_address = MLD;
    n.mlo_link_id = o.link;
    n.not_applicable_fields = ["center_freq2_mhz"];
  } else n.not_applicable_fields = ["center_freq2_mhz", "mld_address", "mlo_link_id"];
  return n;
}

const SAE_PSK = { security: "WPA2/WPA3", mfp: "capable", akm: ["PSK", "SAE"] };
const BSS = [
  bss(1, { ssid: "office", freq: 2437, band: "2.4", channel: 6, width: 20, centre: 2437, centreSource: "primary", signal: -55, generation: 7, ie: "eht", link: 0, stations: 4, util: 51, ...SAE_PSK }),
  bss(2, { ssid: "office", freq: 5180, band: "5", channel: 36, width: 80, centre: 5210, centreSource: "vht", signal: -60, generation: 7, ie: "eht", link: 1, associated: true, stations: 6, util: 33, ...SAE_PSK }),
  bss(3, { ssid: "office", freq: 6135, band: "6", channel: 37, width: 160, centre: 6185, centreSource: "he-6ghz", signal: -66, generation: 7, ie: "eht", link: 2, stations: 2, util: 12, security: "WPA3", mfp: "required", akm: ["SAE"] }),
  bss(4, { ssid: "lab", freq: 2412, band: "2.4", channel: 1, width: 20, centre: 2412, centreSource: "primary", signal: -71, generation: 6, ie: "he", security: "WPA3", mfp: "required", akm: ["SAE"] }),
  bss(5, { ssid: "lab", freq: 5500, band: "5", channel: 100, width: 80, centre: 5530, centreSource: "vht", signal: -68, generation: 6, ie: "he", security: "WPA3", mfp: "required", akm: ["SAE"], stations: 1, util: 8 }),
  bss(6, { ssid: "guest", freq: 2462, band: "2.4", channel: 11, width: 20, centre: 2462, centreSource: "primary", signal: -74, generation: 6, ie: "he", security: "OWE", mfp: "required", akm: ["OWE"], stations: 3, util: 64 }),
  bss(7, { ssid: "guest", freq: 5745, band: "5", channel: 149, width: 40, centre: 5755, centreSource: "ht", signal: -77, generation: 5, ie: "vht", security: "OWE", mfp: "required", akm: ["OWE"] }),
  bss(8, { hidden: true, freq: 5260, band: "5", channel: 52, width: 80, centre: 5290, centreSource: "vht", signal: -83, generation: 5, ie: "vht", security: "WPA2", mfp: "capable", akm: ["PSK"] }),
];

// Signal drift per scan (dB), the same small pattern shifted per BSS.
const DRIFT = [0, -1, 1, -2, 0, 2, -1];
const SCANS = 5;

export function buildDemo() {
  const scans = [];
  for (let s = 0; s < SCANS; s++) {
    const at = START + 4000 + s * 8000;
    const networks = [];
    BSS.forEach((base, i) => {
      // The hidden BSS is not returned in scan 4: absent, never "gone" (section 6).
      if (i === 7 && s === 3) return;
      const n = structuredClone(base);
      n.signal_dbm = base.signal_dbm + DRIFT[(s + i) % DRIFT.length];
      // last_seen_boottime_s grows with every fresh sample; guest on 5 GHz is a cache repeat in scan 3.
      const repeat = i === 6 && s === 2;
      n.last_seen_boottime_s = 7200 + (repeat ? s - 1 : s) * 8 + i / 10;
      if (repeat) n.signal_dbm = base.signal_dbm + DRIFT[(s - 1 + i) % DRIFT.length];
      networks.push(n);
    });
    scans.push({
      schema_version: 3,
      scanned_at: iso(at),
      source_platform: "android",
      source: "wifimanager:api35",
      not_applicable_fields: ["interface"],
      networks,
    });
  }
  return {
    kind: "snapshot",
    bundle_version: 1,
    source_platform: "android",
    meta: {
      site: { id: "default", name: "Demo site" },
      area: { id: "room-a", name: "Room A" },
      started_at: iso(START),
      ended_at: iso(START + 4000 + (SCANS - 1) * 8000 + 2000),
      warmup_scans: 1,
    },
    scans,
  };
}

export const demoText = () => JSON.stringify(buildDemo(), null, 2) + "\n";

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(OUT, demoText());
  console.log(`wrote ${OUT}`);
}
