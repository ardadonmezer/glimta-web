/**
 * Every sentence the page shows lives in a locale file; the code carries
 * keys. English is a locale like any other, so adding a language is one file.
 * A missing key renders as the key itself - visible and searchable, where a
 * blank label would read as a rendering bug.
 */
import en from "./en.json";

type Catalogue = Record<string, string>;

const catalogues: Record<string, Catalogue> = { en };
let active: Catalogue = en;

export function setLocale(code: string): void {
  active = catalogues[code] ?? en;
}

export function availableLocales(): string[] {
  return Object.keys(catalogues);
}

/** Look a key up; `{name}` placeholders are filled from `params`. */
export function t(key: string, params?: Record<string, string | number>): string {
  const text = active[key] ?? key;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}
