/**
 * Whether a Dropbox or Google script is in this page (docs/DECISIONS.md, D83).
 * Such a script stays until the page is loaded anew, and could read a file
 * opened after it. It counts from the moment it is added, whatever it leaves
 * in `window`; one that failed to load never ran and does not count.
 */
const present = new Set<string>();

export const cloudScriptAdded = (url: string): void => void present.add(url);
export const cloudScriptFailed = (url: string): void => void present.delete(url);
export const cloudScriptPresent = (): boolean => present.size > 0;

/** What the page says after it was loaded anew: a fixed code in the address, nothing of a file. */
export const NOTICES = {
  "dropbox-cancelled": { card: "dropbox", key: "status.cancelled" },
  "gdrive-cancelled": { card: "gdrive", key: "status.cancelled" },
  reopen: { card: "local", key: "status.reopen" },
} as const;
export type Notice = keyof typeof NOTICES;
const PARAM = "notice";

/** The address of a clean page: this one without its fragment and without `?demo`, which would open the demo again. */
export function cleanUrl(address: string, notice?: Notice): string {
  const url = new URL(address);
  url.hash = "";
  url.searchParams.delete("demo");
  url.searchParams.delete(PARAM);
  if (notice) url.searchParams.set(PARAM, notice);
  return url.toString();
}

/** Load the page anew: the only way to be rid of a script that has run. */
export function cleanPage(notice?: Notice): void {
  location.replace(cleanUrl(location.href, notice));
}

/** The notice this page was loaded with, taken out of the address. */
export function takeNotice(): (typeof NOTICES)[Notice] | undefined {
  const code = new URLSearchParams(location.search).get(PARAM);
  if (code === null) return undefined;
  const url = new URL(location.href);
  url.searchParams.delete(PARAM);
  history.replaceState(null, "", url);
  return Object.hasOwn(NOTICES, code) ? NOTICES[code as Notice] : undefined;
}
