/** Session packages made from the contract's text (7b), for the unit and the browser tests. Every name, address and time is made up. */
import { createHash } from "node:crypto";
import { buildZip } from "../scripts/make-zip-fixtures.mjs";

export type Raw = Record<string, unknown>;
export const START = Date.UTC(2027, 0, 2, 9, 0, 0);
/** As a writer writes it: UTC with the offset +00:00. */
export const stamp = (ms: number): string => new Date(ms).toISOString().replace(".000Z", "+00:00");
export const mac = (i: number): string => `02:00:00:7b:${(i >> 8).toString(16).padStart(2, "0")}:${(i & 255).toString(16).padStart(2, "0")}`;
export const scanOf = (ms: number, networks: Raw[], extra: Raw = {}): Raw => ({ schema_version: 3, scanned_at: stamp(ms), source_platform: "linux", source: "iw", networks, ...extra });

export interface SessionSpec {
  /** One entry per turn: the networks of a scan, a raw scan, or why there is none. */
  turns: Array<Raw[] | { scan: unknown } | { skip: unknown; at?: unknown } | { unread: unknown }>;
  intervalS?: number;
  startMs?: number;
  meta?: Raw;
  top?: Raw;
  /** Edits the manifest as text. */
  edit?: (text: string) => string;
}

/** The manifest and the scan files of a session; `change` edits the manifest last, after the digests. */
export function sessionZip({ turns, intervalS = 300, startMs = START, meta = {}, top = {}, edit = (text) => text }: SessionSpec, change: (manifest: Raw) => void = () => {}): Buffer {
  const files: Array<{ name: string; data: string }> = [];
  const skipped: Raw[] = [];
  const unread: Raw[] = [];
  let recorded = 0;
  turns.forEach((turn, i) => {
    const at = startMs + i * intervalS * 1000;
    if ("skip" in turn) return skipped.push({ turn: i + 1, at: "at" in turn ? turn.at : stamp(at), code: turn.skip });
    recorded += 1;
    if ("unread" in turn) return unread.push({ scan: recorded, code: turn.unread });
    const scan = Array.isArray(turn) ? scanOf(at, turn) : turn.scan;
    return files.push({ name: `scan-${String(recorded).padStart(3, "0")}.json`, data: typeof scan === "string" ? scan : JSON.stringify(scan) });
  });
  const manifest: Raw = {
    kind: "session",
    bundle_version: 1,
    source_platform: "linux",
    meta: { started_at: stamp(startMs), ended_at: stamp(startMs + (turns.length - 1) * intervalS * 1000), interval_s: intervalS, state: "completed", end_code: null, planned_turns: turns.length, recorded_scans: recorded, skipped_turns: skipped, unread_scans: unread, ...meta },
    scan_files: files.map((f) => f.name),
    files: files.map((f) => ({ name: f.name, size: Buffer.byteLength(f.data), sha256: createHash("sha256").update(f.data).digest("hex") })),
    ...top,
  };
  change(manifest);
  return buildZip([{ name: "manifest.json", data: edit(JSON.stringify(manifest)) }, ...files]);
}

/** A repeatable number from 0 to 1. */
const noise = (a: number, b: number): number => {
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/** `count` networks over `turns` turns: the strongest first, each now and then absent, the one at `connected` associated. */
export function manyNetworks(turns: number, count: number, options: { connected?: number; gaps?: (i: number) => SessionSpec["turns"][number] | undefined; absent?: number; address?: (i: number) => string } = {}): SessionSpec["turns"] {
  const { connected = -1, gaps = () => undefined, absent = 0.05, address = mac } = options;
  return Array.from({ length: turns }, (_, i) => {
    const gap = gaps(i);
    if (gap) return gap;
    const networks: Raw[] = [];
    for (let n = 0; n < count; n++) {
      if (noise(n, i) < absent) continue;
      const five = n % 2 === 0;
      networks.push({
        bssid: address(n),
        ssid: `Sample-${n + 1}`,
        signal_dbm: Math.round(-40 - (45 * n) / count - 6 * noise(i, n) + 4 * Math.sin(i / 9 + n)),
        last_seen_boottime_s: 1000 + i * 60 + n / 10,
        band: five ? "5" : "2.4",
        channel: five ? 36 : 6,
        freq_mhz: five ? 5180 : 2437,
        width_mhz: 20,
        center_freq_mhz: five ? 5180 : 2437,
        security: "WPA2",
        associated: n === connected,
      });
    }
    return networks;
  });
}

/** The longest session a writer may make: 399 scans with 50,000 entries together (7b, "Limits"). */
export const longest = (): SessionSpec => ({ turns: manyNetworks(399, 126, { absent: 0, connected: 60 }).map((nets, i) => (nets as Raw[]).slice(0, i < 125 ? 126 : 125)), intervalS: 60 });
