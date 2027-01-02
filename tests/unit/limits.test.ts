/** What a file may hold (docs/DECISIONS.md, D80, D81): each limit at the limit and one above it. */
import { describe, expect, it } from "vitest";
import { buildZip, bundleEntries } from "../../scripts/make-zip-fixtures.mjs";
import { MAX_DEPTH, MAX_LIST, MAX_NETWORKS, MAX_NOTED, MAX_NOTED_CHARS, MAX_PROBLEMS, MAX_PROBLEM_CHARS, MAX_SCANS, MAX_STAMP_CHARS, MAX_TEXT_CHARS, MAX_TOTAL_NETWORKS, Problems, cut } from "../../src/reader/limits";
import { readDocument, readDocumentBytes, readScanData } from "../../src/reader/read";
import { summarise } from "../../src/reader/snapshot";
import { ScanReadError, type ReadError, type SnapshotBundle } from "../../src/reader/types";
import { errorText } from "../../src/ui/errors";
import { noteItems } from "../../src/ui/notes";

type Raw = Record<string, unknown>;
const mac = (i: number): string => `02:00:00:${[i >> 16, (i >> 8) & 255, i & 255].map((b) => b.toString(16).padStart(2, "0")).join(":")}`;
const networks = (n: number): Raw[] => Array.from({ length: n }, (_, i) => ({ bssid: mac(i) }));
const scan = (nets: Raw[], extra: Raw = {}): Raw => ({ schema_version: 3, scanned_at: "2026-12-20T10:00:00+00:00", source_platform: "linux", networks: nets, ...extra });
const bundle = (scans: unknown[], meta: Raw = {}, extra: Raw = {}): Raw => ({ kind: "snapshot", bundle_version: 1, meta: { site: { id: "s", name: "Site" }, started_at: "2026-12-20T10:00:00+00:00", ended_at: "2026-12-20T10:05:00+00:00", warmup_scans: 0, ...meta }, scans, ...extra });
const text = (n: number): string => "x".repeat(n);

function refusal(run: () => unknown): ReadError {
  try {
    run();
  } catch (err) {
    if (err instanceof ScanReadError) return err.error;
    throw err;
  }
  throw new Error("not refused");
}
function snapshot(data: Raw): SnapshotBundle {
  const doc = readDocument(JSON.stringify(data));
  if (doc.kind !== "snapshot") throw new Error("not a snapshot");
  return doc.bundle;
}
const notes = (data: Raw, masked = false): string => noteItems(readScanData(data), { masked }).join("\n");

describe("the limits themselves", () => {
  it("are the ones the decision names", () => {
    expect([MAX_NETWORKS, MAX_SCANS, MAX_TOTAL_NETWORKS, MAX_STAMP_CHARS, MAX_TEXT_CHARS, MAX_DEPTH, MAX_LIST, MAX_NOTED, MAX_NOTED_CHARS, MAX_PROBLEMS]).toEqual([5000, 512, 50_000, 64, 256, 64, 64, 20, 64, 50]);
  });
});

describe("networks in a scan", () => {
  it("5000 open; 5001 are refused with both numbers", () => {
    expect(readScanData(scan(networks(MAX_NETWORKS))).networks).toHaveLength(MAX_NETWORKS);
    const error = refusal(() => readScanData(scan(networks(MAX_NETWORKS + 1))));
    expect(error).toEqual({ code: "too_many_networks", found: "5001" });
    expect(errorText(error)).toBe("This scan lists 5001 networks. This viewer opens scans with up to 5000.");
  });
  it("a larger scan inside a snapshot is skipped and counted", () => {
    const b = snapshot(bundle([scan(networks(1)), scan(networks(MAX_NETWORKS + 1)), scan(networks(MAX_NETWORKS))]));
    expect(b.scans.map((s) => s.ok)).toEqual([true, false, true]);
    expect(summarise(b).invalid).toBe(1);
    expect(b.scans[1]).toMatchObject({ error: { code: "too_many_networks" }, networkCount: 5001 });
  });
  it("a snapshot of such scans alone is refused and says why", () => {
    expect(refusal(() => snapshot(bundle([scan(networks(MAX_NETWORKS + 1))])))).toEqual({ code: "bundle_no_valid_scan", problems: ["scans[0]: more than 5000 networks (5001)"] });
  });
});

describe("scans and network entries in a snapshot", () => {
  const many = (n: number): Raw[] => Array.from({ length: n }, () => scan([]));
  it("512 scans open; 513 are refused, as a single file too", () => {
    expect(snapshot(bundle(many(MAX_SCANS))).scans).toHaveLength(MAX_SCANS);
    const error = refusal(() => snapshot(bundle(many(MAX_SCANS + 1))));
    expect(error).toEqual({ code: "too_many_scans", found: "513" });
    expect(errorText(error)).toBe("This snapshot holds 513 scans. This viewer opens snapshots with up to 512.");
  });
  it("a zip opens with 512 entries, the manifest among them", async () => {
    const zip = (scans: number) => new Uint8Array(buildZip(bundleEntries(bundle(many(scans)))));
    const doc = await readDocumentBytes(zip(511));
    expect(doc.kind === "snapshot" && doc.bundle.scans.length).toBe(511);
    await expect(readDocumentBytes(zip(512))).rejects.toMatchObject({ error: { code: "zip", reason: "too_many_entries", found: "513" } });
  });
  it("50,000 network entries in total open; one more is refused, in a zip as well", async () => {
    const full = Array.from({ length: 10 }, () => scan(networks(MAX_NETWORKS)));
    expect(snapshot(bundle(full)).scans.every((s) => s.ok)).toBe(true);
    const over = bundle([...full, scan(networks(1))]);
    const error = refusal(() => snapshot(over));
    expect(error).toEqual({ code: "too_many_entries", found: "50001" });
    expect(errorText(error)).toBe("The scans in this snapshot list 50001 networks in total. This viewer opens up to 50000.");
    const zip = new Uint8Array(buildZip(bundleEntries(over)));
    await expect(readDocumentBytes(zip)).rejects.toMatchObject({ error: { code: "too_many_entries" } });
  });
  it("the entries of a skipped scan count too, but not those of a scan over its own limit (7b, D90)", () => {
    const bad = scan(networks(MAX_NETWORKS), { scanned_at: text(65) });
    const scans = [scan(networks(1)), ...Array.from({ length: 9 }, () => bad)];
    expect(snapshot(bundle(scans)).scans.filter((s) => s.ok)).toHaveLength(1);
    expect(refusal(() => snapshot(bundle([...scans, scan(networks(MAX_NETWORKS))])))).toEqual({ code: "too_many_entries", found: "50001" });
    const large = Array.from({ length: 11 }, () => scan(networks(MAX_NETWORKS + 1)));
    expect(snapshot(bundle([scan(networks(1)), ...large])).scans.filter((s) => s.ok)).toHaveLength(1);
  });
});

describe("scanned_at", () => {
  it("64 characters open; 65 refuse the scan, as a wrong type does", () => {
    expect(readScanData(scan([], { scanned_at: text(64) })).scannedAt).toBe(text(64));
    const error = refusal(() => readScanData(scan([], { scanned_at: text(65) })));
    expect(error.code).toBe("invalid");
    expect(error.problems).toHaveLength(1);
    expect(error.problems![0]).toMatch(/^scanned_at is longer than 64 characters: "x+\.\.\.$/);
  });
  it("in a snapshot such a scan is skipped, and its time is not shown", () => {
    const b = snapshot(bundle([scan([]), scan([], { scanned_at: text(65) })]));
    expect(b.scans[1]).toMatchObject({ ok: false, error: { code: "invalid" }, scannedAt: undefined });
  });
});

describe("other text fields", () => {
  const FIELDS: Array<[string, (value: string) => Raw, (r: ReturnType<typeof readScanData>) => { kind: string }]> = [
    ["ssid", (v) => scan([{ bssid: mac(1), ssid: v }]), (r) => r.networks[0]!.ssid],
    ["vendor", (v) => scan([{ bssid: mac(1), vendor: v }]), (r) => r.networks[0]!.vendor],
    ["security", (v) => scan([{ bssid: mac(1), security: v }]), (r) => r.networks[0]!.security],
    ["band", (v) => scan([{ bssid: mac(1), band: v }]), (r) => r.networks[0]!.band],
    ["group_cipher", (v) => scan([{ bssid: mac(1), group_cipher: v }]), (r) => r.networks[0]!.groupCipher],
    ["interface", (v) => scan([], { interface: v }), (r) => r.interface],
    ["source", (v) => scan([], { source: v }), (r) => r.source],
  ];
  for (const [name, make, get] of FIELDS)
    it(`${name}: 256 characters are read; 257 are unknown, named in the notes, and the file opens`, () => {
      expect(get(readScanData(make(text(MAX_TEXT_CHARS)))).kind).toBe("value");
      const over = make(text(MAX_TEXT_CHARS + 1));
      expect(get(readScanData(over))).toEqual({ kind: "unusable" });
      expect(notes(over)).toContain(`shown as "unknown" (field names): ${name}.`);
      expect(notes(over)).not.toContain(text(30));
    });
  it("ssid_hex: 256 digits are read; 258 are unknown", () => {
    const name = (n: number) => scan([{ bssid: mac(1), ssid: null, ssid_hex: "e4".repeat(n / 2) }]);
    expect(readScanData(name(256)).networks[0]!.ssidHex).toHaveLength(256);
    expect(readScanData(name(258)).networks[0]!.ssidHex).toBeUndefined();
    expect(notes(name(258))).toContain('shown as "unknown" (field names): ssid_hex.');
  });
  it("source_platform is a required text: 256 characters are read; 257 refuse the scan, in a snapshot that scan alone (7b, D90)", () => {
    expect(readScanData(scan([], { source_platform: text(256) })).sourcePlatform.code).toBe(text(256));
    const over = scan([], { source_platform: text(257) });
    expect(refusal(() => readScanData(over)).problems![0]).toMatch(/^source_platform is longer than 256 characters: /);
    expect(snapshot(bundle([scan([]), over])).scans.map((s) => s.ok)).toEqual([true, false]);
  });
  it("a code list with an entry over 256 characters is unknown as a whole, like one with a wrong type", () => {
    const suites = (n: number) => scan([{ bssid: mac(1), akm_suites: ["PSK", text(n)] }]);
    expect(readScanData(suites(256)).networks[0]!.akmSuites.kind).toBe("value");
    expect(readScanData(suites(257)).networks[0]!.akmSuites).toEqual({ kind: "unusable" });
  });
  it("required texts of the manifest: times have 64 characters, ids, names and source_platform 256; one more refuses the file (7b, D90)", () => {
    const cases: Array<[string, number, (n: number) => Raw]> = [
      ["meta.started_at", 64, (n) => bundle([scan([])], { started_at: text(n) })],
      ["meta.ended_at", 64, (n) => bundle([scan([])], { ended_at: text(n) })],
      ["meta.site.id", 256, (n) => bundle([scan([])], { site: { id: text(n), name: "S" } })],
      ["meta.site.name", 256, (n) => bundle([scan([])], { site: { id: "s", name: text(n) } })],
      ["meta.area.id", 256, (n) => bundle([scan([])], { area: { id: text(n), name: "A" } })],
      ["meta.area.name", 256, (n) => bundle([scan([])], { area: { id: "a", name: text(n) } })],
      ["source_platform", 256, (n) => bundle([scan([])], {}, { source_platform: text(n) })],
    ];
    for (const [name, max, make] of cases) {
      expect(snapshot(make(max)).scans, name).toHaveLength(1);
      const error = refusal(() => snapshot(make(max + 1)));
      expect(error.code, name).toBe("bundle_invalid");
      expect(error.problems, name).toHaveLength(1);
      expect(error.problems![0], name).toContain(`${name} is longer than ${max} characters: `);
    }
  });
  it("characters are code points, not UTF-16 units (D90)", () => {
    const wide = (n: number): string => "\u{1f4f6}".repeat(n);
    expect(readScanData(scan([{ bssid: mac(1), ssid: wide(256) }])).networks[0]!.ssid).toEqual({ kind: "value", value: wide(256) });
    expect(readScanData(scan([{ bssid: mac(1), ssid: wide(257) }])).networks[0]!.ssid).toEqual({ kind: "unusable" });
    expect(snapshot(bundle([scan([], { scanned_at: wide(64) })], { site: { id: "s", name: wide(256) } })).site.name).toBe(wide(256));
    expect(refusal(() => snapshot(bundle([scan([])], { site: { id: "s", name: wide(257) } }))).code).toBe("bundle_invalid");
    expect(refusal(() => readScanData(scan([], { scanned_at: wide(65) }))).code).toBe("invalid");
  });
});

describe("lists", () => {
  const names = (n: number, prefix = "field"): string[] => Array.from({ length: n }, (_, i) => `${prefix}_${i}`);
  for (const key of ["akm_suites", "pairwise_ciphers", "not_applicable_fields"] as const)
    it(`${key} on a network keeps its first 64 entries, and the notes say so`, () => {
      const make = (n: number) => scan([{ bssid: mac(1), [key]: names(n) }]);
      const length = (data: Raw): number => {
        const n = readScanData(data).networks[0]!;
        const f = key === "akm_suites" ? n.akmSuites : key === "pairwise_ciphers" ? n.pairwiseCiphers : { kind: "value" as const, value: n.notApplicable };
        return f.kind === "value" ? f.value.length : -1;
      };
      expect(length(make(64))).toBe(64);
      expect(notes(make(64))).not.toContain("Only the first");
      expect(length(make(65))).toBe(64);
      expect(notes(make(65))).toContain(`Only the first 64 entries of these lists were read (field names): ${key}.`);
    });
  for (const key of ["not_available_fields", "not_applicable_fields"] as const)
    it(`${key} on the record: the same`, () => {
      const make = (n: number) => scan([], { [key]: names(n) });
      const kept = (data: Raw) => readScanData(data)[key === "not_available_fields" ? "notAvailable" : "notApplicable"];
      expect(kept(make(64))).toHaveLength(64);
      expect(readScanData(make(64)).cutLists).toEqual([]);
      expect(kept(make(65))).toEqual(names(64));
      expect(notes(make(65))).toContain(`(field names): ${key}.`);
    });
});

describe("names in the notes", () => {
  const keys = (n: number): Raw => Object.fromEntries(Array.from({ length: n }, (_, i) => [`later_${i}`, 1]));
  it("20 unknown fields are named; from 21 on the rest is counted", () => {
    expect(notes(scan([], keys(20)))).toContain("later_18, later_19.");
    expect(notes(scan([], keys(20)))).not.toContain("more");
    expect(notes(scan([], keys(21)))).toContain("later_19, and 1 more.");
    expect(notes(scan([], keys(21)))).not.toContain("later_20");
  });
  it("the same for unknown codes and for the names in a not_* list; known names are all given", () => {
    const suites = (n: number) => notes(scan([{ bssid: mac(1), akm_suites: Array.from({ length: n }, (_, i) => `S${i}`) }]));
    expect(suites(20)).toContain("akm_suites=S19.");
    expect(suites(21)).toContain("akm_suites=S19, and 1 more.");
    expect(notes(scan([], { not_available_fields: [...Object.keys(keys(21)), "wps", "ft"] }))).toMatch(/later_19, wps, ft, and 1 more/);
  });
  it("a name of 64 characters is given in full; a longer one is cut at 64", () => {
    expect(notes(scan([], { [text(64)]: 1 }))).toContain(`ignored: ${text(64)}.`);
    expect(notes(scan([], { [text(65)]: 1 }))).toContain(`ignored: ${text(63)}….`);
    expect(notes(scan([{ bssid: mac(1), security: text(65) }]))).toContain(`security=${text(63)}….`);
  });
  it("a cut never leaves half a character", () => {
    expect(cut(`${text(62)}\u{1f4f6}yz`, 64)).toBe(`${text(62)}…`);
    expect(cut(text(64), 64)).toBe(text(64));
  });
});

describe("problem lists (D81)", () => {
  const broken = (n: number): Raw => scan(Array.from({ length: n }, () => ({})));
  it("50 problems are all kept; of 51 the first 50, with the total", () => {
    expect(refusal(() => readScanData(broken(50)))).toMatchObject({ code: "invalid", problems: { length: 50 } });
    expect(refusal(() => readScanData(broken(50))).problemCount).toBeUndefined();
    const error = refusal(() => readScanData(broken(51)));
    expect(error.problems).toHaveLength(MAX_PROBLEMS);
    expect(error.problemCount).toBe(51);
    expect(error.problems![49]).toBe("networks[49] missing bssid");
  });
  it("a line of 200 characters is given in full; one of 201 is cut to 200", () => {
    const line = (n: number): string => {
      const problems = new Problems();
      problems.add(() => text(n));
      return problems.report.problems[0]!;
    };
    expect(line(MAX_PROBLEM_CHARS)).toBe(text(200));
    expect(line(MAX_PROBLEM_CHARS + 1)).toBe(`${text(199)}…`);
  });
  it("the joined problems of a skipped scan are cut the same way", () => {
    const name = text(300);
    const error = refusal(() => snapshot(bundle([scan([{ bssid: 5 }, { bssid: 6 }, { bssid: 7 }, { bssid: 8 }, { bssid: 9 }], { [name]: 1 })])));
    expect(error.problems![0]!.length).toBe(MAX_PROBLEM_CHARS);
    expect(error.problems![0]!.endsWith("…")).toBe(true);
  });
  it("a snapshot without a valid scan names its first 50 scans", () => {
    const error = refusal(() => snapshot(bundle(Array.from({ length: 60 }, () => ({})))));
    expect(error.problems).toHaveLength(50);
    expect(error.problemCount).toBe(60);
  });
});
