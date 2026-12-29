import { describe, expect, it } from "vitest";
import { parseHeaders } from "../../scripts/headers.mjs";
import { DROPINS_URL } from "../../src/sources/dropbox";
import { source } from "./helpers";

const rules = parseHeaders(source("public/_headers"));
const all = Object.fromEntries(rules.find((r) => r.pattern === "/*")!.headers);
const csp: Record<string, string[]> = Object.fromEntries(
  all["Content-Security-Policy"]!.split(";").map((d): [string, string[]] => {
    const [name, ...values] = d.trim().split(/\s+/);
    return [name ?? "", values];
  }),
);

describe("_headers", () => {
  it("sends the headers D2 asks for", () => {
    expect(all["Referrer-Policy"]).toBe("strict-origin"); // the origin only, for the referrer-restricted Picker key (D52)
    expect(all["X-Content-Type-Options"]).toBe("nosniff");
    expect(all["X-Frame-Options"]).toBe("DENY");
    expect(csp["default-src"]).toEqual(["'none'"]);
    expect(csp["object-src"]).toEqual(["'none'"]);
    expect(csp["base-uri"]).toEqual(["'none'"]);
    expect(csp["frame-ancestors"]).toEqual(["'none'"]);
    expect(csp["script-src"]).not.toContain("'unsafe-inline'");
    expect(csp["script-src"]).not.toContain("'unsafe-eval'");
    expect(csp["style-src"]).toEqual(["'self'"]);
    expect(csp["worker-src"]).toEqual(["'none'"]);
  });

  it("names no feature browsers do not know in Permissions-Policy (D84)", () => {
    expect(all["Permissions-Policy"]).toBe("camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  });

  it("allows no third-party origin except the ones Dropbox (D6) and Google Drive (D51) need", () => {
    const origins = new Set<string>();
    for (const values of Object.values(csp)) for (const v of values) if (v.startsWith("http")) origins.add(v);
    expect([...origins].sort()).toEqual([
      "https://*.dropboxusercontent.com",
      "https://accounts.google.com/gsi/client",
      "https://apis.google.com",
      "https://docs.google.com",
      "https://www.dropbox.com",
      "https://www.dropbox.com/static/api/2/dropins.js",
      "https://www.googleapis.com",
    ]);
    expect(csp["script-src"]).toEqual(["'self'", DROPINS_URL, "https://apis.google.com", "https://accounts.google.com/gsi/client"]);
    expect(csp["connect-src"]).toEqual(["'self'", "https://*.dropboxusercontent.com", "https://www.googleapis.com"]);
    expect(csp["frame-src"]).toEqual(["https://www.dropbox.com", "https://docs.google.com"]);
  });
});
