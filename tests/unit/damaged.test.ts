/**
 * The reader rules for damaged files shared with Linux (docs/DECISIONS.md,
 * D70, D72). Every broken scan is read twice: as a file of its own, and inside a
 * bundle between two good scans.
 */
import { describe, expect, it } from "vitest";
import { readDocument } from "../../src/reader/read";
import { securityConsistency } from "../../src/reader/security";
import { summarise } from "../../src/reader/snapshot";
import { ScanReadError, type NetworkRecord, type ReadError, type ScanRecord, type SnapshotBundle } from "../../src/reader/types";
import { createMasker, unmasked } from "../../src/mask";
import { noteItems } from "../../src/ui/notes";
import { nameText } from "../../src/ui/names";
import { generationSegments, securitySegments } from "../../src/ui/overview";
import { presenceText, snapshotNoteItems } from "../../src/ui/snapshot";
import { planColumns } from "../../src/ui/table";
import { vendorWords } from "../../src/ui/vendor";
import { resolveVendors } from "../../src/vendor/resolve";

type Raw = Record<string, unknown>;
const A = "02:00:00:70:00:0a";
const scan = (networks: unknown, extra: Raw = {}): Raw => ({ schema_version: 3, scanned_at: "2026-12-20T10:00:00+00:00", source_platform: "android", ...extra, networks });
const GOOD = scan([{ bssid: A, ssid: "Orchard", signal_dbm: -50 }]);
const bundleOf = (scans: unknown[]): Raw => ({ kind: "snapshot", bundle_version: 1, meta: { site: { id: "s", name: "S" }, started_at: "a", ended_at: "b", warmup_scans: 0 }, scans });

function openBundle(scans: unknown[]): SnapshotBundle {
  const doc = readDocument(JSON.stringify(bundleOf(scans)));
  if (doc.kind !== "snapshot") throw new Error("not a snapshot");
  return doc.bundle;
}

/** The scan opens both ways, with the same reading; the record is returned. */
function opens(raw: Raw): ScanRecord {
  const doc = readDocument(JSON.stringify(raw));
  if (doc.kind !== "scan") throw new Error("not a scan");
  const bundle = openBundle([GOOD, raw, GOOD]);
  expect(bundle.scans.map((s) => s.ok)).toEqual([true, true, true]);
  const inside = bundle.scans[1]!;
  expect(inside.ok && inside.record).toEqual(doc.record);
  return doc.record;
}

/** The scan is refused as a file, and skipped and counted in a bundle, for the same reasons; they are returned. */
function refused(raw: Raw): string[] {
  let error: ReadError | undefined;
  try {
    readDocument(JSON.stringify(raw));
  } catch (err) {
    if (!(err instanceof ScanReadError)) throw err;
    error = err.error;
  }
  if (!error) throw new Error("expected the file to be refused");
  expect(error.code).toBe("invalid");
  const bundle = openBundle([GOOD, raw, GOOD]);
  expect(bundle.scans.map((s) => s.ok)).toEqual([true, false, true]);
  const inside = bundle.scans[1]!;
  expect(!inside.ok && inside.error).toEqual(error);
  const summary = summarise(bundle);
  expect([summary.invalid, summary.counted]).toEqual([1, 2]);
  expect(snapshotNoteItems(bundle, summary).join(" ")).toMatch(/skipped|could not be read/i);
  return error.problems!;
}

const one = (net: Raw, extra: Raw = {}): NetworkRecord => opens(scan([{ bssid: A, ...net }], extra)).networks[0]!;
const vendorOf = (net: Raw) => {
  const r = opens(scan([{ bssid: "00:00:0c:11:22:31", ...net }]));
  return resolveVendors(r).get(r.networks[0]!)!;
};

const NOT_STRING = [5, true, false, ["x"], { a: 1 }];
const NOT_BOOL = ["yes", "false", 0, 1, [], {}];
const NOT_STRING_LIST = ["CCMP-128", 5, true, {}, [1], ["CCMP-128", 1], ["CCMP-128", null]];

describe("rule 1: a wrong type does not refuse the file", () => {
  const TEXT: Record<string, (n: NetworkRecord) => unknown> = {
    ssid: (n) => n.ssid, band: (n) => n.band, channel_source: (n) => n.channelSource, center_source: (n) => n.centerSource, security: (n) => n.security,
    vendor: (n) => n.vendor, vendor_basis: (n) => n.vendorBasis, mfp: (n) => n.mfp, group_cipher: (n) => n.groupCipher, mld_address: (n) => n.mldAddress,
  };
  for (const [key, get] of Object.entries(TEXT))
    it(`${key}: unknown, and named in the notes`, () => {
      for (const v of NOT_STRING) {
        const r = opens(scan([{ bssid: A, [key]: v }]));
        expect(get(r.networks[0]!), JSON.stringify(v)).toEqual({ kind: "unusable" });
        expect(noteItems(r).join(" ")).toContain(`shown as "unknown" (field names): ${key}.`);
      }
      expect(get(one({ [key]: null }))).toEqual({ kind: "unread" });
    });

  const FLAGS: Record<string, (n: NetworkRecord) => unknown> = {
    encrypted: (n) => n.encrypted, associated: (n) => n.associated, wps: (n) => n.wps, ft: (n) => n.ft, bss_transition: (n) => n.bssTransition, rm_neighbor_report: (n) => n.rmNeighborReport,
  };
  for (const [key, get] of Object.entries(FLAGS))
    it(`${key}: as if the key were absent, never true or false`, () => {
      for (const v of NOT_BOOL) {
        expect(get(one({ [key]: v })), JSON.stringify(v)).toEqual({ kind: "not_recorded" });
        // The whole reading is the one without the key.
        expect(opens(scan([{ bssid: A, ssid: "x", [key]: v }]))).toEqual(opens(scan([{ bssid: A, ssid: "x" }])));
      }
      expect(get(one({ [key]: true }))).toEqual({ kind: "value", value: true });
      expect(get(one({ [key]: false }))).toEqual({ kind: "value", value: false });
    });
  it("associated is never null (3.2): that is no claim either", () => {
    expect(one({ associated: null }).associated).toEqual({ kind: "not_recorded" });
  });

  it("pairwise_ciphers and akm_suites: the whole list is unknown, never empty, never the good part", () => {
    for (const v of NOT_STRING_LIST) {
      expect(one({ pairwise_ciphers: v }).pairwiseCiphers, JSON.stringify(v)).toEqual({ kind: "unusable" });
      expect(one({ akm_suites: v }).akmSuites, JSON.stringify(v)).toEqual({ kind: "unusable" });
    }
    expect(one({ akm_suites: [] }).akmSuites).toEqual({ kind: "value", value: [] });
  });

  it("generation_basis: part by part", () => {
    const parts = (v: unknown) => [one({ generation_basis: v }).generationIe, one({ generation_basis: v }).generationIgnored];
    for (const v of ["eht", 5, true, ["eht"]]) expect(parts(v), JSON.stringify(v)).toEqual([{ kind: "unusable" }, { kind: "unusable" }]);
    expect(parts({ ie: "eht", ignored: 5 })).toEqual([{ kind: "value", value: { code: "eht", recognised: true } }, { kind: "unusable" }]);
    expect(parts({ ie: 5, ignored: null })).toEqual([{ kind: "unusable" }, { kind: "unread" }]);
    expect(parts({ ie: 5 })).toEqual([{ kind: "unusable" }, { kind: "not_recorded" }]);
    expect(one({ generation_basis: { ie: 5 } }).unusable).toEqual(["generation_basis"]);
  });

  it("interface and source: unknown on the record", () => {
    for (const v of NOT_STRING) {
      const r = opens(scan([{ bssid: A }], { interface: v, source: v }));
      expect([r.interface, r.source, r.unusable]).toEqual([{ kind: "unusable" }, { kind: "unusable" }, ["interface", "source"]]);
      expect(noteItems(r).join(" ")).toContain('shown as "unknown" (field names): interface, source.');
    }
  });

  it("ssid: unknown, not hidden and not 'name not received'; hidden: no claim", () => {
    expect(nameText(one({ ssid: 5, hidden: false }), unmasked)).toBe("unknown");
    expect(nameText(one({ ssid: null, hidden: "yes" }), unmasked)).toBe("unread");
    const n = one({ ssid: "Orchard", hidden: 1 });
    expect([n.hidden, n.hiddenRecorded, nameText(n, unmasked)]).toEqual([false, false, "Orchard"]);
    // A masked report gives the unknown name a token of its own.
    const m = createMasker();
    expect(nameText(one({ ssid: 5 }), m)).toBe("network_1");
  });

  it("ssid_hex that is not hex: the bytes are unknown, so the null name is too", () => {
    for (const v of ["48E46", "xyz", "4", "", 48, null, ["48"]]) {
      const n = one({ ssid: null, hidden: false, ssid_hex: v });
      expect([n.ssidHex, nameText(n, unmasked)], JSON.stringify(v)).toEqual([undefined, "unknown"]);
    }
    expect(one({ ssid: "Orchard", ssid_hex: 5 }).ssid).toEqual({ kind: "value", value: "Orchard" });
  });

  it("never Open and never none in the counts", () => {
    expect(securitySegments([one({ encrypted: "no", security: false })])).toEqual([{ label: "unknown", count: 1 }]);
    expect(securitySegments([one({ encrypted: "yes", security: null })])).toEqual([{ label: "unread", count: 1 }]);
    expect(generationSegments([one({ generation: "7" })])).toEqual([{ label: "unknown", count: 1 }]);
  });

  it("a vendor of the wrong type is unknown and not looked up; the absent key still is", () => {
    for (const v of NOT_STRING) {
      expect(vendorOf({ vendor: v }), JSON.stringify(v)).toEqual({ kind: "file_unusable" });
      expect(vendorWords(vendorOf({ vendor: v }))).toMatchObject({ text: "unknown", named: false, derived: false });
    }
    expect(vendorOf({})).toEqual({ kind: "derived", name: "Cisco Systems, Inc", inferred: false });
    // The column stays, and nothing says that this viewer looked it up.
    const r = opens(scan([{ bssid: "00:00:0c:11:22:31", vendor: 5 }]));
    const vendors = resolveVendors(r);
    expect(planColumns(r.networks, vendors).shown).toContain("vendor");
    expect(noteItems(r, { vendors }).join(" ")).not.toMatch(/registry/);
  });

  it("5.3c: a label of the wrong type is no claim, like a missing key", () => {
    const own = (label: unknown) => securityConsistency(opens(scan([{ bssid: A, ssid: "own", hidden: false, associated: true, security: "WPA2" }, { bssid: "02:00:00:70:00:0b", ssid: "own", hidden: false, associated: false, security: label }])));
    const c = own(5);
    expect(c.result === "consistent" && [c.compared.length, c.group.length]).toEqual([1, 2]);
    expect(own(null).result).toBe("inconsistent");
  });
});

describe("rule 2: only the required fields and contradictions refuse a record", () => {
  it("each required field, missing or of the wrong type", () => {
    const without = (key: string): Raw => Object.fromEntries(Object.entries(GOOD).filter(([k]) => k !== key));
    for (const key of ["scanned_at", "source_platform", "networks"]) {
      expect(refused(without(key))).toEqual([`missing ${key}`]);
      expect(refused({ ...GOOD, [key]: 5 })).toEqual([`${key} has the wrong type: 5`]);
      expect(refused({ ...GOOD, [key]: null })).toEqual([`${key} has the wrong type: null`]);
    }
    expect(refused(scan(["x"]))).toEqual(["networks[0] is not an object"]);
    for (const bad of [without("schema_version"), { ...GOOD, schema_version: "3" }]) {
      expect(() => readDocument(JSON.stringify(bad))).toThrow("schema_missing");
      expect(openBundle([GOOD, bad]).scans.map((s) => s.ok)).toEqual([true, false]);
    }
  });
});

describe("rule 3: a list that is not a list of strings is no list", () => {
  const BAD = ["ft", 5, true, null, { ft: true }, ["ft", 5], ["ft", null], [["ft"]]];
  it("on the record: no claim, no refusal, and the good entries go too", () => {
    for (const key of ["not_available_fields", "not_applicable_fields"])
      for (const v of BAD) {
        const r = opens(scan([{ bssid: A }], { [key]: v }));
        expect([r.notAvailable, r.notApplicable, r.networks[0]!.ft], JSON.stringify(v)).toEqual([[], [], { kind: "not_recorded" }]);
        // What the bad list names may carry a value: there is no list to contradict.
        expect(opens(scan([{ bssid: A, ft: true }], { [key]: v })).networks[0]!.ft).toEqual({ kind: "value", value: true });
      }
  });
  it("on a BSS", () => {
    for (const v of BAD) {
      expect(one({ not_applicable_fields: v }).ft, JSON.stringify(v)).toEqual({ kind: "not_recorded" });
      expect(one({ not_applicable_fields: v }).notApplicable).toEqual([]);
      expect(one({ not_applicable_fields: v, ft: true }).ft).toEqual({ kind: "value", value: true });
    }
  });
  it("one good list keeps its claim beside a bad one", () => {
    const n = opens(scan([{ bssid: A }], { not_available_fields: ["ft"], not_applicable_fields: ["wps", 5] })).networks[0]!;
    expect([n.ft, n.wps]).toEqual([{ kind: "not_available" }, { kind: "not_recorded" }]);
  });
});

describe("rule 4: contradictions are looked for after the values are read", () => {
  const LISTED: Array<[string, unknown, unknown, (n: NetworkRecord) => unknown]> = [
    ["station_count", 65536, 5, (n) => n.stationCount],
    ["signal_dbm", "-40", -40, (n) => n.signalDbm],
    ["ft", 1, true, (n) => n.ft],
    ["encrypted", "yes", false, (n) => n.encrypted],
    ["akm_suites", [1], [], (n) => n.akmSuites],
    ["security", 5, "Open", (n) => n.security],
    ["generation_basis", { ie: 5 }, { ie: "eht" }, (n) => n.generationIe],
    ["vendor", 5, "V", (n) => n.vendor],
  ];
  for (const [key, unknown, value, get] of LISTED)
    it(`${key}: an unknown value or null beside a listing is the listing; a value is a contradiction`, () => {
      for (const v of [unknown, null]) {
        for (const [extra, own, kind] of [[{ not_available_fields: [key] }, {}, "not_available"], [{ not_applicable_fields: [key] }, {}, "not_applicable"], [{}, { not_applicable_fields: [key] }, "not_applicable"]] as const) {
          const n = one({ [key]: v, ...own }, extra);
          expect(get(n), JSON.stringify([key, v, kind])).toEqual({ kind });
          expect(n.unusable).toEqual([]);
        }
      }
      expect(refused(scan([{ bssid: A, [key]: value }], { not_available_fields: [key] }))).toEqual([`networks[0].${key} is listed in the record's not_available_fields but carries a value`]);
      expect(refused(scan([{ bssid: A, [key]: value }], { not_applicable_fields: [key] }))).toEqual([`networks[0].${key} is listed in the record's not_applicable_fields but carries a value`]);
      expect(refused(scan([{ bssid: A, [key]: value, not_applicable_fields: [key] }]))).toEqual([`networks[0].${key} is listed in its not_applicable_fields but carries a value`]);
    });
  it("interface, on the record", () => {
    expect(opens(scan([], { interface: 5, not_applicable_fields: ["interface"] })).interface).toEqual({ kind: "not_applicable" });
    expect(refused(scan([], { interface: "wlan0", not_applicable_fields: ["interface"] }))).toEqual(["interface is listed in not_applicable_fields but carries a value"]);
  });
});

describe("rule 5: bssid", () => {
  it("upper or mixed case is accepted and kept in lower case", () => {
    expect(one({ bssid: "02:00:00:70:00:0A" }).bssid).toBe(A);
    expect(opens(scan([{ bssid: "AA:bB:CC:dd:Ee:FF" }])).networks[0]!.bssid).toBe("aa:bb:cc:dd:ee:ff");
  });

  it("the same network matches across scans, whatever the case", () => {
    const at = (bssid: string, i: number): Raw => scan([{ bssid, ssid: "Orchard", signal_dbm: -50 - i, last_seen_boottime_s: 10 * i }], { scanned_at: `2026-12-20T10:00:0${i}+00:00`, last_heard_basis: "heard" });
    const b = openBundle([at(A.toUpperCase(), 0), at(A, 1), at("02:00:00:70:00:0A", 2)]);
    const s = summarise(b);
    expect(s.stats.map((st) => [st.bssid, presenceText(st, s), st.values])).toEqual([[A, "reported as fresh in 3 of 3 scans", [-50, -51, -52]]]);
    const m = createMasker();
    m.seedBundle(b);
    expect(b.scans.map((x) => (x.ok ? m.ap(x.record.networks[0]!.bssid) : ""))).toEqual(["ap_1", "ap_1", "ap_1"]);
  });

  const FORMS: Array<[string, string]> = [
    ["dashes", "02-00-00-70-00-0a"],
    ["dots", "0200.0070.000a"],
    ["no separator", "02000070000a"],
    ["mixed separators", "02:00:00-70:00:0a"],
    ["five pairs", "02:00:00:70:00"],
    ["seven pairs", "02:00:00:70:00:0a:0b"],
    ["one digit", "2:0:0:70:0:a"],
    ["not hex", "02:00:00:70:00:0g"],
    ["a space before", " 02:00:00:70:00:0a"],
    ["a newline after", "02:00:00:70:00:0a\n"],
    ["empty", ""],
    ["other text", "router"],
  ];
  for (const [what, bssid] of FORMS)
    it(`${what}: the record is refused, the good network beside it too`, () => {
      expect(refused(scan([{ bssid: A }, { bssid }]))).toEqual([`networks[1].bssid is not an address (six pairs of hex digits with colons): ${JSON.stringify(bssid)}`]);
    });
  it("missing, null or not a string", () => {
    expect(refused(scan([{ bssid: A }, { ssid: "x" }]))).toEqual(["networks[1] missing bssid"]);
    for (const v of [null, 5, true, [A]]) expect(refused(scan([{ bssid: v }]))).toEqual([`networks[0].bssid has the wrong type: ${JSON.stringify(v)}`]);
  });
});

describe("rule 6: a vendor_basis without a vendor name", () => {
  const basis = (net: Raw) => one(net).vendorBasis;
  const UNKNOWN = { kind: "value", value: { code: "unknown", recognised: true } };
  it("oui and inferred-from-bssid read as unknown when the name is null, absent or unknown", () => {
    for (const vendor_basis of ["oui", "inferred-from-bssid"]) for (const v of [{ vendor: null }, {}, { vendor: 5 }]) expect(basis({ ...v, vendor_basis }), JSON.stringify([v, vendor_basis])).toEqual(UNKNOWN);
    expect(vendorOf({ vendor: null, vendor_basis: "oui" })).toEqual({ kind: "file_unread", basis: UNKNOWN.value });
  });
  it("with a name the basis stands; an unknown code stays one", () => {
    expect(basis({ vendor: "V", vendor_basis: "oui" })).toEqual({ kind: "value", value: { code: "oui", recognised: true } });
    expect(basis({ vendor: null, vendor_basis: "tea-leaves" })).toEqual({ kind: "value", value: { code: "tea-leaves", recognised: false } });
  });
});

describe("D72, rules 1 and 2: mld_address", () => {
  const MLD = "02:00:00:70:01:0c";
  const BAD = [...NOT_STRING, "", "router", "02-00-00-70-01-0c", "02000070010c", "02:00:00:70:01", "02:00:00:70:01:0c:0d", "02:00:00:70:01:0g", " 02:00:00:70:01:0c", "02:00:00:70:01:0c\n"];
  const B = "02:00:00:70:00:0b";
  const two = (value: unknown, extra: Raw = {}) => opens(scan([{ bssid: A, mld_address: value, ...extra }, { bssid: B, not_applicable_fields: ["mld_address", "mlo_link_id"] }]));

  it("a value that cannot be read is no evidence for 4.3, so a not_applicable claim beside it is no claim", () => {
    for (const v of BAD) {
      const r = two(v);
      expect([r.networks[1]!.mldAddress, r.networks[1]!.mloLinkId, r.networks[1]!.notApplicable], JSON.stringify(v)).toEqual([{ kind: "not_recorded" }, { kind: "not_recorded" }, []]);
      expect(noteItems(r).join(" ")).not.toContain("Not applicable here");
    }
  });
  it("null and an address, in either case, are evidence", () => {
    for (const v of [null, MLD, MLD.toUpperCase()]) expect([two(v).networks[1]!.mldAddress, two(v).networks[1]!.mloLinkId], String(v)).toEqual([{ kind: "not_applicable" }, { kind: "not_applicable" }]);
  });
  it("any other form is unknown and named, and never refuses the scan", () => {
    for (const v of BAD) {
      const r = two(v);
      expect([r.networks[0]!.mldAddress, r.networks[0]!.unusable], JSON.stringify(v)).toEqual([{ kind: "unusable" }, ["mld_address"]]);
    }
    // Beside its own listing it carries no value, so there is no contradiction; the claim has no evidence either.
    expect(two("router", { not_applicable_fields: ["mld_address"] }).networks[0]!.mldAddress).toEqual({ kind: "unusable" });
    expect(one({ mld_address: "router" }, { not_available_fields: ["mld_address"] }).mldAddress).toEqual({ kind: "not_available" });
  });
  it("upper case is the same address, on the page and as a token", () => {
    const r = opens(scan([{ bssid: A, mld_address: MLD.toUpperCase() }, { bssid: B, mld_address: MLD }]));
    const seen = r.networks.map((n) => (n.mldAddress.kind === "value" ? n.mldAddress.value : ""));
    expect(seen).toEqual([MLD, MLD]);
    const m = createMasker();
    m.seedRecord(r);
    expect(seen.map((a) => m.mld(a))).toEqual(["mld_1", "mld_1"]);
  });
});

describe("D72, rule 3: ssid_hex", () => {
  it("upper or mixed case is the same bytes, on the page and as a token", () => {
    const r = opens(scan(["48e46d", "48E46D", "48e46D"].map((ssid_hex, i) => ({ bssid: `02:00:00:70:00:0${i}`, ssid: null, hidden: false, ssid_hex }))));
    expect(r.networks.map((n) => n.ssidHex)).toEqual(["48e46d", "48e46d", "48e46d"]);
    expect(noteItems(r).join(" ")).not.toContain("ssid_hex");
    const m = createMasker();
    m.seedRecord(r);
    expect(r.networks.map((n) => m.network(n))).toEqual(["network_1", "network_1", "network_1"]);
  });
  it("not hex, or an odd number of digits: ignored, and a valid ssid beside it is kept", () => {
    for (const v of ["48E46", "xyz", "48 e4", "0x48", ""]) {
      const n = one({ ssid: "Orchard", hidden: false, ssid_hex: v });
      expect([n.ssid, n.ssidHex, n.nameConflict], v).toEqual([{ kind: "value", value: "Orchard" }, undefined, false]);
    }
  });
});

describe("D72, rule 4: a text ssid beside a valid ssid_hex", () => {
  const both = { bssid: A, ssid: "Orchard", hidden: false, ssid_hex: "48E46D" };
  it("the name is unknown and neither form is left in the record", () => {
    for (const ssid of ["Orchard", ""]) {
      const r = opens(scan([{ ...both, ssid }]));
      expect(nameText(r.networks[0]!, unmasked)).toBe("unknown");
      expect(JSON.stringify(r)).not.toMatch(/orchard|48e46d/i);
      expect(noteItems(r)).toContain('1 network(s) carry both ssid and ssid_hex; the two contradict each other, so the name is shown as "unknown".');
    }
  });
  it("it takes a token of its own, not the one of a network with either name", () => {
    const r = opens(scan([{ ...both, bssid: "02:00:00:70:00:0b", ssid_hex: undefined }, both, { ...both, bssid: "02:00:00:70:00:0c", ssid: null }]));
    const m = createMasker();
    m.seedRecord(r);
    expect(r.networks.map((n) => m.network(n))).toEqual(["network_1", "network_2", "network_3"]);
  });
  it("5.3c: it does not join the own network by name, and as the connected BSS it names none", () => {
    const own = { ...both, bssid: "02:00:00:70:00:0b", ssid_hex: undefined, associated: true, security: "WPA2" };
    const c = securityConsistency(opens(scan([own, { ...both, associated: false, security: "WPA3" }])));
    expect(c.result === "consistent" && c.group.map((n) => n.bssid)).toEqual(["02:00:00:70:00:0b"]);
    expect(securityConsistency(opens(scan([{ ...both, associated: true, security: "WPA2" }, { ...own, associated: false }]))).result).toBe("unknown");
  });
  it("null beside the hex, or a name of the wrong type, is no contradiction; hidden stays hidden", () => {
    expect(one({ ...both, ssid: null })).toMatchObject({ ssidHex: "48e46d", nameConflict: false });
    expect(one({ ...both, ssid: 5 })).toMatchObject({ ssid: { kind: "unusable" }, ssidHex: "48e46d", nameConflict: false });
    expect(nameText(one({ ...both, hidden: true }), unmasked)).toBe("hidden");
  });
});
