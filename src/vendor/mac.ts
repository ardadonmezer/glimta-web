/** Six colon-separated hex octets, as every Glimta writer spells a BSSID. */
export const BSSID_RE = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i;

/** The six octets of a MAC written with colons or dashes (any case), or undefined. */
export function macOctets(address: string): number[] | undefined {
  const digits = address.replace(/[:-]/g, "");
  if (!/^[0-9a-f]{12}$/i.test(digits)) return undefined;
  return Array.from({ length: 6 }, (_, i) => parseInt(digits.slice(2 * i, 2 * i + 2), 16));
}

/** True when the address was assigned locally, not by a manufacturer: bit 1 of the first octet (5.5). */
export function isLocallyAdministered(bssid: string): boolean {
  const first = macOctets(bssid)?.[0];
  return first !== undefined && (first & 0b10) !== 0;
}
