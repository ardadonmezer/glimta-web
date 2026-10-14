/** Six colon-separated hex octets, as every Glimta writer spells a BSSID. */
export const BSSID_RE = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i;

/** True when the address was assigned by the device, not a manufacturer: bit 1 of the first octet. */
export function isLocallyAdministered(bssid: string): boolean {
  const first = bssid.split(":")[0];
  if (first === undefined || !/^[0-9a-f]{1,2}$/i.test(first)) return false;
  return (parseInt(first, 16) & 0b10) !== 0;
}
