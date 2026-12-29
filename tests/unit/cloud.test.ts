/** The address of a clean page (docs/DECISIONS.md, D83). */
import { describe, expect, it } from "vitest";
import { NOTICES, cleanUrl } from "../../src/sources/cloud";
import en from "../../src/i18n/en.json";

describe("a clean page", () => {
  it("keeps the address, without the demo, an old notice or a fragment", () => {
    expect(cleanUrl("https://web.example/?gdrive&demo&notice=reopen#main")).toBe("https://web.example/?gdrive=");
    expect(cleanUrl("https://web.example/")).toBe("https://web.example/");
  });
  it("carries one of three fixed codes and nothing else", () => {
    expect(Object.keys(NOTICES)).toEqual(["dropbox-cancelled", "gdrive-cancelled", "reopen"]);
    expect(cleanUrl("https://web.example/?demo", "reopen")).toBe("https://web.example/?notice=reopen");
  });
  it("asks for the file again in one short sentence", () => {
    expect(en["status.reopen"]).toBe("The page was refreshed to keep your file private; please open it again.");
  });
});
