// Checks every vendored file against the sha256 recorded for it. The tables
// live in schema/PROVENANCE.md and fixtures/handoff/PROVENANCE.md; a table
// follows a `<!-- provenance-table -->` line, and each row's first two cells
// are the file (repository-relative, in backticks) and its sha256.
// Exit 1 on any mismatch, a missing file, or a table with no rows.
// Usage: node scripts/check-provenance.mjs [provenance file ...]
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const DEFAULT_FILES = ["schema/PROVENANCE.md", "fixtures/handoff/PROVENANCE.md"];

/** The rows of every marked table: [{ file, sha256 }]. */
export function parseProvenance(text) {
  const rows = [];
  let inTable = false;
  let tables = 0;
  for (const line of text.split("\n")) {
    if (line.includes("<!-- provenance-table -->")) {
      inTable = true;
      tables += 1;
      continue;
    }
    if (!inTable) continue;
    if (!line.startsWith("|")) {
      // A blank line ends the table once it has started.
      if (line.trim() === "" && rows.length) inTable = false;
      continue;
    }
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    const file = /^`([^`]+)`$/.exec(cells[0] ?? "")?.[1];
    const sha = /^`([0-9a-f]{64})`$/.exec(cells[1] ?? "")?.[1];
    if (file && sha) rows.push({ file, sha256: sha });
  }
  return { rows, tables };
}

export async function checkProvenance(files = DEFAULT_FILES) {
  const failures = [];
  let checked = 0;
  for (const name of files) {
    const { rows, tables } = parseProvenance(await readFile(resolve(ROOT, name), "utf8"));
    if (!tables || !rows.length) failures.push(`${name}: no provenance rows found`);
    for (const { file, sha256 } of rows) {
      let actual;
      try {
        actual = createHash("sha256").update(await readFile(resolve(ROOT, file))).digest("hex");
      } catch {
        failures.push(`${file}: missing (listed in ${name})`);
        continue;
      }
      checked += 1;
      if (actual !== sha256) failures.push(`${file}: sha256 ${actual}, recorded ${sha256} (${name})`);
    }
  }
  return { failures, checked };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = process.argv.slice(2);
  const { failures, checked } = await checkProvenance(files.length ? files : undefined);
  if (failures.length) {
    console.error("provenance check failed:\n  " + failures.join("\n  "));
    process.exit(1);
  }
  console.log(`provenance check passed: ${checked} files match their recorded sha256`);
}
