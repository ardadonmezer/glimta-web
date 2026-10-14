/**
 * Masking for the printed page: SSIDs become stable tokens in order of first
 * appearance, MAC addresses keep their vendor prefix and lose the device
 * part. Deterministic within one render so a token means the same network
 * everywhere on the page.
 */
export interface Masker {
  ssid(name: string): string;
  mac(address: string): string;
}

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
      const octets = address.split(":");
      if (octets.length !== 6) return "xx:xx:xx:xx:xx:xx";
      return [...octets.slice(0, 3), "xx", "xx", "xx"].join(":");
    },
  };
}

/** The identity masker: what the file says. */
export const unmasked: Masker = { ssid: (s) => s, mac: (m) => m };
