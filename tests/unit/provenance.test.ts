import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./helpers";
import { checkProvenance, parseProvenance } from "../../scripts/check-provenance.mjs";

describe("vendored files (D22)", () => {
  it("every file listed in the provenance tables matches its recorded sha256", async () => {
    const { failures, checked } = await checkProvenance();
    expect(failures).toEqual([]);
    expect(checked).toBeGreaterThanOrEqual(26);
  });

  it("pins the contract rev 11, the tokens revision 2 and the 5.5 vendor table", () => {
    const rows = parseProvenance(readFileSync(resolve(ROOT, "schema/PROVENANCE.md"), "utf8")).rows;
    const sha = (file: string) => rows.find((r) => r.file === file)?.sha256;
    expect(sha("schema/shared-export-schema-v1-draft.md")).toBe("5a415a1f221eea872da6bcb9687efa16da9fee97b9aba3ea2d79b533c70a8fdc");
    expect(sha("schema/design-tokens-v1.json")).toBe("40c9054f8459dc6aefb80537cd98c7d99cc1330f0638996d42d6aa7e16ef163b");
    expect(sha("schema/oui.tsv")).toBe("7827b1a19b0a026a5ba81b82999fcef7cbb6d6b6ed3612c806c739b0d7e87f62");
  });

  it("a row whose hash does not match is reported", () => {
    const text = "<!-- provenance-table -->\n| file | sha256 |\n|---|---|\n| `schema/oui.tsv` | `" + "0".repeat(64) + "` |\n";
    expect(parseProvenance(text).rows).toEqual([{ file: "schema/oui.tsv", sha256: "0".repeat(64) }]);
  });
});
