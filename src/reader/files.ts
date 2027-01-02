/**
 * The `files` list of a package (contract 7b; docs/DECISIONS.md, D92): name,
 * size and SHA-256 of every file except the manifest. Where the list is there,
 * all of it holds or the package is refused.
 */
import { Problems } from "./limits";
import { ScanReadError } from "./types";
import { MANIFEST } from "./zip";

export interface ListedFile {
  name: string;
  size: number;
  sha256: string;
}

const isListed = (v: unknown): v is ListedFile => {
  const f = v as Partial<Record<keyof ListedFile, unknown>> | null;
  return typeof f === "object" && f !== null && typeof f.name === "string" && Number.isInteger(f.size) && (f.size as number) >= 0 && typeof f.sha256 === "string" && /^[0-9a-f]{64}$/.test(f.sha256);
};

/** The list, checked against the names of the files that are there (the manifest is not one of them). */
export function readFileList(value: unknown, present: readonly string[]): ListedFile[] {
  const problems = new Problems();
  const listed: ListedFile[] = [];
  const seen = new Set<string>();
  if (!Array.isArray(value)) problems.add(() => "files is not a list");
  else
    value.forEach((entry: unknown, i) => {
      if (!isListed(entry)) return problems.add(() => `files[${i}] needs a name, a size in bytes and a sha256 of 64 lower-case hex digits`);
      const key = entry.name.toLowerCase();
      if (key === MANIFEST) problems.add(() => `files[${i}] is the manifest itself`);
      else if (seen.has(key)) problems.add(() => `files[${i}] repeats a name: ${entry.name}`);
      else if (!present.includes(entry.name)) problems.add(() => `files[${i}] is not in the file: ${entry.name}`);
      seen.add(key);
      listed.push(entry);
    });
  if (!problems.count) for (const name of present) if (!seen.has(name.toLowerCase())) problems.add(() => `files does not list ${name}`);
  if (problems.count) throw new ScanReadError({ code: "files", reason: "invalid", ...problems.report });
  return listed;
}

/** Compares every listed file with its bytes: the size first, then the digest. */
export async function checkFiles(listed: ListedFile[], contents: ReadonlyMap<string, Uint8Array>): Promise<void> {
  const differs = (name: string): never => {
    throw new ScanReadError({ code: "files", reason: "mismatch", found: name });
  };
  for (const { name, size } of listed) if (contents.get(name)!.length !== size) differs(name);
  const subtle = globalThis.crypto?.subtle as SubtleCrypto | undefined;
  if (listed.length && !subtle) throw new ScanReadError({ code: "files", reason: "browser" });
  for (const { name, sha256 } of listed) {
    const digest = new Uint8Array(await subtle!.digest("SHA-256", contents.get(name)! as Uint8Array<ArrayBuffer>));
    if (Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("") !== sha256) differs(name);
  }
}
