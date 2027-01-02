/**
 * Masking for the printed report, mirroring Linux `glimta/core/anonymise.py`
 * (`Mapping`; docs/DECISIONS.md, D30). One masker per document: it is seeded
 * in file order before anything renders, so a token names the same network,
 * access point, card or place in the tiles, charts, tables and every scan of
 * a snapshot.
 *
 * - SSIDs -> `network_<n>` by first appearance; a hidden BSS, or one whose
 *   name is null, takes its own per-BSSID token from the same counter
 *   (`Mapping.hidden_token`); `ssid_hex` is a name like `ssid` (contract 3.3).
 * - BSSIDs -> `ap_<n>`; MLD addresses -> `mld_<n>` (contract 4.3).
 * - Interface names -> `card_<n>`; site and area names -> `area_<n>`.
 * - `source` -> its kind before the first colon, as `anonymise()` does.
 * - Colours and the order of overlapping shapes follow the tokens (ui/hue.ts, D78).
 * - Vendor names and the locally administered flag are not shown (D30).
 */
import type { NetworkRecord, Place, ScanRecord, SessionBundle, SnapshotBundle } from "./reader/types";

export interface Masker {
  readonly masked: boolean;
  /** The SSID token of a network that has a name (`ssid` or `ssid_hex`), or undefined when it has none to mask. */
  network(n: NetworkRecord): string | undefined;
  ap(bssid: string): string;
  mld(address: string): string;
  card(name: string): string;
  area(name: string): string;
  source(value: string): string;
  /** Free text: any embedded MAC-like run is removed. */
  text(value: string): string;
}

/** The number in a token: what a masked report sorts by. */
export const tokenNumber = (token: string): number => Number(/(\d+)$/.exec(token)?.[1] ?? 0);

/** A MAC written with separators, or 12 bare hex digits (Linux names a USB adapter wlx<mac>). */
const MAC_IN_TEXT_RE = /\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b|(?<=\b[a-z]*)[0-9a-f]{12}\b/gi;

/** The identity masker: what the file says. */
export const unmasked: Masker = {
  masked: false,
  network: () => undefined,
  ap: (b) => b,
  mld: (m) => m,
  card: (c) => c,
  area: (a) => a,
  source: (s) => s,
  text: (v) => v,
};

export interface SeededMasker extends Masker {
  seedRecord(record: ScanRecord): void;
  seedBundle(bundle: SnapshotBundle | SessionBundle): void;
}

/** A session names no place (7b). */
const placesOf = (bundle: SnapshotBundle | SessionBundle): Array<Place | undefined> => (bundle.kind === "snapshot" ? [bundle.site, bundle.area] : []);

/** The names a masked package gives itself (contract 7b), and the number in them when it is one a token can have (D94). */
const ownNumber = (name: string, pattern: RegExp): number | undefined => {
  const n = Number(pattern.exec(name)?.[1]);
  return Number.isSafeInteger(n) ? n : undefined;
};
const OWN_NETWORK = /^network_([1-9]\d*)$/;
const OWN_PLACE = /^(?:site|area)_([1-9]\d*)$/;

/** `keepOwn`: for a masked package, whose own names stay as they are, so that page and report agree (D94). */
export function createMasker(keepOwn = false): SeededMasker {
  // SSID key -> token, and BSSID -> token for the per-BSSID (hidden / unnamed) ones; one counter (Mapping._new).
  const ssids = new Map<string, string>();
  const hidden = new Map<string, string>();
  let networkCounter = 0;
  let areaCounter = 0;
  // The numbers the file's own names hold; no other name gets one of them.
  const takenNetworks = new Set<number>();
  const takenAreas = new Set<number>();
  const aps = new Map<string, string>();
  const mlds = new Map<string, string>();
  const cards = new Map<string, string>();
  const areas = new Map<string, string>();

  const next = (): string => {
    do networkCounter += 1;
    while (takenNetworks.has(networkCounter));
    return `network_${networkCounter}`;
  };
  const tokenFrom = (table: Map<string, string>, prefix: string, key: string): string => {
    let token = table.get(key);
    if (!token) table.set(key, (token = `${prefix}${table.size + 1}`));
    return token;
  };
  /** The name a network is keyed by, or undefined when it takes a per-BSSID token. */
  const nameKey = (n: NetworkRecord): string | undefined => {
    if (n.hidden) return undefined;
    if (n.ssid.kind === "value") return `s:${n.ssid.value}`;
    if (n.ssidHex !== undefined) return `x:${n.ssidHex}`;
    return undefined;
  };
  /** Keeps the file's own names before any other name gets a token. */
  const keepNames = (bundle: SnapshotBundle | SessionBundle): void => {
    for (const scan of bundle.scans)
      for (const n of scan.ok ? scan.record.networks : []) {
        const number = n.hidden || n.ssid.kind !== "value" ? undefined : ownNumber(n.ssid.value, OWN_NETWORK);
        if (number === undefined) continue;
        ssids.set(nameKey(n)!, `network_${number}`);
        takenNetworks.add(number);
      }
    for (const place of placesOf(bundle)) {
      const number = place && ownNumber(place.name, OWN_PLACE);
      if (number === undefined) continue;
      areas.set(place!.name, place!.name);
      takenAreas.add(number);
    }
  };

  const masker: SeededMasker = {
    masked: true,
    network(n) {
      const key = nameKey(n);
      if (key !== undefined) {
        let token = ssids.get(key);
        if (!token) ssids.set(key, (token = next()));
        return token;
      }
      let token = hidden.get(n.bssid);
      if (!token) hidden.set(n.bssid, (token = next()));
      return token;
    },
    ap: (bssid) => tokenFrom(aps, "ap_", bssid),
    mld: (address) => tokenFrom(mlds, "mld_", address),
    card: (name) => tokenFrom(cards, "card_", name),
    area(name) {
      let token = areas.get(name);
      if (!token) {
        do areaCounter += 1;
        while (takenAreas.has(areaCounter));
        areas.set(name, (token = `area_${areaCounter}`));
      }
      return token;
    },
    source: (value) => value.split(":")[0]!.replace(MAC_IN_TEXT_RE, ""),
    text: (value) => value.replace(MAC_IN_TEXT_RE, ""),
    seedRecord(record) {
      if (record.interface.kind === "value") masker.card(record.interface.value);
      for (const n of record.networks) {
        masker.network(n);
        masker.ap(n.bssid);
        if (n.mldAddress.kind === "value") masker.mld(n.mldAddress.value);
      }
    },
    seedBundle(bundle) {
      if (keepOwn) keepNames(bundle);
      for (const place of placesOf(bundle)) if (place) masker.area(place.name);
      for (const scan of bundle.scans) if (scan.ok) masker.seedRecord(scan.record);
    },
  };
  return masker;
}
