export interface ZipEntrySpec {
  name: string;
  data: string | Uint8Array;
  method?: 0 | 8;
  descriptor?: boolean;
  utf8?: boolean;
  extra?: Uint8Array;
  encrypted?: boolean;
  zip64?: boolean;
}
export function buildZip(entries: ZipEntrySpec[]): Buffer;
export function bundleEntries(bundle: unknown, options?: Partial<ZipEntrySpec>): ZipEntrySpec[];
export function zipFixtures(): Record<string, Buffer>;
