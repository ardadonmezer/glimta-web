/**
 * Masking for the printed page: SSIDs become stable tokens in order of first
 * appearance, MAC addresses keep their vendor prefix and lose the device
 * part. Deterministic within one render so a token means the same network
 * everywhere on the page.
 */
export interface Masker {
  ssid(name: string): string;
  mac(address: string): string;
  /** Free text (interface, source): any embedded MAC-like run is masked. */
  text(value: string): string;
}

const BSSID_RE = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i;
/** A MAC written with separators, or 12 bare hex digits (Linux names a USB adapter wlx<mac>). */
const MAC_IN_TEXT_RE = /\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b|(?<=\b[a-z]*)[0-9a-f]{12}\b/gi;

export function createMasker(): Masker {
  const tokens = new Map<string, string>();
  return {
    ssid(name) {
      let token = tokens.get(name);
      if (!token) {
        token = `network_${tokens.size + 1}`;
        tokens.set(name, token);
      }
      return token;
    },
    mac(address) {
      if (!BSSID_RE.test(address)) return "xx:xx:xx:xx:xx:xx";
      return [...address.split(":").slice(0, 3), "xx", "xx", "xx"].join(":");
    },
    text(value) {
      return value.replace(MAC_IN_TEXT_RE, (m) => (m.length === 12 ? "xxxxxxxxxxxx" : "xx:xx:xx:xx:xx:xx"));
    },
  };
}

/** The identity masker: what the file says. */
export const unmasked: Masker = { ssid: (s) => s, mac: (m) => m, text: (v) => v };
