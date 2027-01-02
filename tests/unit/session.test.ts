/** Sessions (contract rev 17, section 7b; docs/DECISIONS.md, D97-D100). Every file here is made from the contract's text. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { createMasker } from "../../src/mask";
import { readDocument, readDocumentBytes } from "../../src/reader/read";
import { summarise } from "../../src/reader/snapshot";
import { ScanReadError, type ReadError, type SessionBundle } from "../../src/reader/types";
import { errorText } from "../../src/ui/errors";
import { spanText } from "../../src/ui/format";
import { offsetText, timeTicks, turnTimes, writtenOffset, type Offset } from "../../src/ui/timeline";
import { START, longest, mac, manyNetworks, scanOf, sessionZip, stamp, type Raw, type SessionSpec } from "../session-files";
import { ROOT } from "./helpers";

const net = (signal = -50, seen = 1, i = 1): Raw => ({ bssid: mac(i), ssid: "Sample", signal_dbm: signal, last_seen_boottime_s: seen });
const plain: SessionSpec = { turns: [[net()], [net(-51, 2)], [net(-52, 3)]] };
const mixed: SessionSpec = { turns: [[net()], { skip: "scan_in_progress" }, { unread: "record_invalid" }, [net(-52, 3)]] };
async function open(spec: SessionSpec = plain, change?: (m: Raw) => void): Promise<SessionBundle> {
  const doc = await readDocumentBytes(new Uint8Array(sessionZip(spec, change)));
  if (doc.kind !== "session") throw new Error(doc.kind);
  return doc.bundle;
}
async function refused(run: () => unknown): Promise<ReadError> {
  try {
    await run();
  } catch (err) {
    if (err instanceof ScanReadError) return err.error;
    throw err;
  }
  throw new Error("not refused");
}
const withMeta = (key: string, value: unknown) => (m: Raw): void => void ((m["meta"] as Raw)[key] = value);
const without = (key: string) => (m: Raw): void => void delete (m["meta"] as Raw)[key];
const badManifest = async (spec: SessionSpec, change: ((m: Raw) => void) | undefined, problem: RegExp): Promise<void> => {
  const error = await refused(() => open(spec, change));
  expect(error).toMatchObject({ code: "zip", reason: "manifest_invalid" });
  expect(error.problems!.join("\n")).toMatch(problem);
};

describe("a session that opens", () => {
  it("has its turns and scans under the record's numbers", async () => {
    const b = await open(mixed);
    expect(b.turns).toEqual([
      { turn: 1, kind: "scan", scan: 0 },
      { turn: 2, kind: "skipped", at: stamp(START + 300_000), code: "scan_in_progress" },
      { turn: 3, kind: "scan", scan: 1 },
      { turn: 4, kind: "scan", scan: 2 },
    ]);
    expect(b.scans.map((s) => (s.ok ? "ok" : [s.error.code, s.error.reason]))).toEqual(["ok", ["unread", "record_invalid"], "ok"]);
    expect([b.intervalS, b.state, b.endCode, b.plannedTurns, b.masked, b.unknownKeys, b.warmupScans]).toEqual([300, "completed", undefined, 4, undefined, [], 0]);
  });
  it("whole numbers may be written 5.0", async () => {
    const edit = (text: string): string => text.replace(/"(bundle_version|interval_s|planned_turns|recorded_scans|turn|scan|size)":(\d+)/g, '"$1":$2.0');
    const b = await open({ ...mixed, edit });
    expect(b.turns).toHaveLength(4);
  });
  it("every state and code is read; another one is unknown and not kept", async () => {
    for (const state of ["completed", "stopped", "interrupted"]) expect((await open(plain, withMeta("state", state))).state).toBe(state);
    for (const code of ["scan_failed", "scan_in_progress", "write_denied", "disk_full", "write_failed", "internal_error", "unknown"]) expect(await open({ ...plain, meta: { state: "aborted", end_code: code } })).toMatchObject({ state: "aborted", endCode: code });
    for (const odd of ["<b>x</b>", "Scan_failed", "", 5, {}, true]) expect((await open({ ...plain, meta: { state: "aborted", end_code: odd } })).endCode).toBe("unknown");
    for (const odd of ["paused", "Completed", "", 5, null, []]) {
      expect(await open({ ...plain, meta: { state: odd } })).toMatchObject({ state: "unknown", endCode: undefined });
      expect(await open({ ...plain, meta: { state: odd, end_code: "disk_full" } })).toMatchObject({ state: "unknown", endCode: "disk_full" });
      expect(await open({ ...plain, meta: { state: odd, end_code: "fire" } })).toMatchObject({ state: "unknown", endCode: "unknown" });
    }
    for (const code of ["nap", null, 7]) {
      const b = await open({ turns: [[net()], { skip: code }, { unread: code }] });
      expect([b.turns[1], !b.scans[1]!.ok && b.scans[1]!.error.reason]).toEqual([expect.objectContaining({ code: "unknown" }), "unknown"]);
    }
  });
  it("an end of null is not known, in every state; so is a time that is none, and an `at` that cannot be read", async () => {
    for (const state of ["completed", "stopped", "interrupted"]) expect((await open({ ...plain, meta: { state, ended_at: null } })).endedAt).toBeUndefined();
    expect((await open({ ...plain, meta: { ended_at: "later" } })).endedAt).toBeUndefined();
    for (const at of ["noon", null, 5, undefined, "2027-13-01T00:00:00Z", "2027-01-02T09:05:00"]) expect((await open({ turns: [[net()], { skip: "scan_failed", at }, [net()]] })).turns[1]).toMatchObject({ kind: "skipped", at: undefined });
  });
  it("planned_turns may be null or more than were made", async () => {
    expect((await open(plain, withMeta("planned_turns", null))).plannedTurns).toBeUndefined();
    expect((await open(plain, withMeta("planned_turns", 100_000))).plannedTurns).toBe(100_000);
  });
  it("a scan this viewer cannot read keeps its number; unknown keys are named, known ones are not", async () => {
    const b = await open({ turns: [[net()], { scan: "{" }, { scan: { schema_version: 3 } }, [net()]], top: { producer: "glimta/9", colour: 1 } });
    expect(b.scans.map((s) => s.ok)).toEqual([true, false, false, true]);
    expect(b.unknownKeys).toEqual(["colour"]);
  });
  it("masked is judged as in a snapshot, and its report keeps the names", async () => {
    const made: Raw = { bssid: "02:4d:4b:00:00:01", ssid: "network_3", signal_dbm: -50 };
    const b = await open({ turns: [[made], { unread: "record_missing" }, [made]], top: { masked: true } });
    expect(b.masked).toBe("yes");
    const m = createMasker(true);
    m.seedBundle(b);
    expect(b.scans[0]!.ok && m.network(b.scans[0]!.record.networks[0]!)).toBe("network_3");
    expect((await open({ turns: [[made], [net()]], top: { masked: true } })).masked).toBe("doubtful");
    expect((await open({ turns: [[made]], top: { masked: "true" } })).masked).toBeUndefined();
  });
});

describe("a session that is refused (D97)", () => {
  it("as one JSON object, and as a manifest alone", async () => {
    const json = { kind: "session", bundle_version: 1, source_platform: "linux", meta: {}, scans: [scanOf(START, [])] };
    const error = await refused(() => readDocument(JSON.stringify(json)));
    expect(error).toEqual({ code: "session_json" });
    expect(errorText(error)).toContain("exists only as a .zip");
    const { scans: _scans, ...rest } = json;
    expect(await refused(() => readDocument(JSON.stringify({ ...rest, scan_files: [] })))).toEqual({ code: "manifest_alone" });
  });
  it("without files, or with a list that does not hold", async () => {
    for (const change of [(m: Raw) => delete m["files"], (m: Raw) => (m["files"] = null), (m: Raw) => (m["files"] as unknown[]).pop()]) expect(await refused(() => open(plain, change))).toMatchObject({ code: "files", reason: "invalid" });
    expect(await refused(() => open(plain, (m) => ((m["files"] as Raw[])[1]!["sha256"] = "0".repeat(64))))).toMatchObject({ code: "files", reason: "mismatch", found: "scan-002.json" });
  });
  it("a newer bundle_version is newer, another one invalid", async () => {
    expect(await refused(() => open(plain, (m) => (m["bundle_version"] = 2)))).toMatchObject({ code: "bundle_version", version: 2 });
    expect(await refused(() => open(plain, (m) => (m["bundle_version"] = "1")))).toEqual({ code: "bundle_version", found: '"1"' });
  });
  it("when a required key is missing", async () => {
    for (const key of ["started_at", "ended_at", "interval_s", "state", "end_code", "planned_turns", "recorded_scans", "skipped_turns", "unread_scans"]) await badManifest(plain, without(key), new RegExp(`missing meta\\.${key}`));
    await badManifest(plain, (m) => delete m["source_platform"], /missing source_platform/);
    await badManifest(plain, (m) => delete m["meta"], /missing meta/);
  });
  it("when a value is out of bounds or of the wrong type", async () => {
    const bad: Array<[string, unknown[]]> = [
      ["interval_s", [0, -1, 86400.1, "300", null]],
      ["planned_turns", [0, 2, 100_001, 3.5, "3"]],
      ["recorded_scans", [0, 2, 4, 3.5, "3", null]],
      ["started_at", [null, 5, "x".repeat(65)]],
      ["ended_at", [5, "x".repeat(65)]],
      ["skipped_turns", [null, {}, [5], [{ at: null, code: "unknown" }]]],
      ["unread_scans", [null, {}]],
      ["state", ["x".repeat(257)]],
    ];
    for (const [key, values] of bad) for (const value of values) await badManifest(plain, withMeta(key, value), new RegExp(key));
    for (const ok of [0.5, 86400]) expect((await open(plain, withMeta("interval_s", ok))).intervalS).toBe(ok);
  });
  it("when end_code does not fit a known state", async () => {
    await badManifest(plain, withMeta("state", "aborted"), /end_code is null/);
    for (const state of ["completed", "stopped", "interrupted"]) for (const code of ["disk_full", "unknown", "other", 5]) await badManifest({ ...plain, meta: { state, end_code: code } }, undefined, /end_code belongs to an aborted session/);
  });
  it("when turns or scans repeat or are out of range", async () => {
    const skip = (turn: unknown): Raw => ({ turn, at: null, code: "unknown" });
    for (const list of [[skip(2), skip(2)], [skip(0), skip(1)], [skip(6), skip(1)], [skip("2"), skip(1)]]) await badManifest({ ...plain, meta: { skipped_turns: list, planned_turns: null } }, undefined, /skipped_turns\[\d\]\.turn/);
    const gone = (scan: unknown): Raw => ({ scan, code: "unknown" });
    for (const list of [[gone(2), gone(2)], [gone(0), gone(1)], [gone(6), gone(1)], [5, gone(1)]]) await badManifest({ ...plain, meta: { unread_scans: list, recorded_scans: 5, planned_turns: null } }, undefined, /unread_scans\[\d\]\.scan/);
  });
  it("with an empty scan_files, and with no scan that can be read", async () => {
    await badManifest({ turns: [{ unread: "unknown" }] }, undefined, /scan_files is empty/);
    expect(await refused(() => open({ turns: [{ scan: "{" }, { unread: "record_missing" }] }))).toMatchObject({ code: "bundle_no_valid_scan", problems: ["scans[0]: not_json", "scans[1]: not read when the file was written (record_missing)"] });
  });
  it("over the limits on scans, entries, depth and turns", async () => {
    const empty = { scan: scanOf(START, []) };
    expect((await open({ turns: Array.from({ length: 511 }, () => empty) })).scans).toHaveLength(511);
    const many = Array.from({ length: 5000 }, (_, i) => ({ bssid: mac(i) }));
    expect(await refused(() => open({ turns: [...Array.from({ length: 10 }, () => many), [net()]] }))).toMatchObject({ code: "too_many_entries" });
    let deep: unknown = 1;
    for (let i = 0; i < 65; i++) deep = [deep];
    await badManifest(plain, (m) => (m["x"] = deep), /nested deeper/);
    await badManifest({ ...plain, meta: { planned_turns: null, skipped_turns: Array.from({ length: 100_000 }, (_, i) => ({ turn: i + 1, at: null, code: "x" })) } }, undefined, /more than 100000 turns/);
  });
});

describe("section 6 in a session (D98)", () => {
  const heard = { last_heard_basis: "heard" };
  it("a skipped turn is no gap; after an unreadable scan only a time that moved forward is fresh", async () => {
    const samples = async (turns: SessionSpec["turns"]) => summarise(await open({ turns, meta: heard })).series[0]!.samples.map((x) => x.freshness);
    expect(await samples([[net(-50, 1)], { skip: "scan_failed" }, [net(-50, 1)], [net(-50, 2)]])).toEqual(["fresh", "repeat", "fresh"]);
    for (const gap of [{ unread: "unknown" }, { scan: "{" }]) expect(await samples([[net(-50, 1)], gap, [net(-50, 1)]])).toEqual(["fresh", "undecided"]);
    expect(await samples([[net(-50, 1)], { unread: "unknown" }, [net(-50, 2)]])).toEqual(["fresh", "fresh"]);
  });
  it("counts the scans that were read, and the verdict follows meta", async () => {
    const s = summarise(await open({ ...mixed, meta: { last_heard_basis: "delivered" } }));
    expect([s.times, s.counted, s.invalid, s.warmup]).toEqual(["delivered", 2, 1, 0]);
  });
});

describe("where the turns stand in time (D99)", () => {
  const at = (minute: number) => START + minute * 60_000;
  const minutes = async (spec: SessionSpec) => turnTimes(await open(spec))?.map((v) => Math.round((v - START) / 600) / 100);
  const scanAt = (minute: number) => ({ scan: scanOf(at(minute), [net()]) });
  it("scans by scanned_at, skipped turns by at", async () => {
    expect(await minutes({ turns: [scanAt(0), { skip: "unknown", at: stamp(at(6)) }, scanAt(11)] })).toEqual([0, 6, 11]);
  });
  it("turns without a time stand evenly between their neighbours, and at the ends by start and interval", async () => {
    expect(await minutes({ turns: [scanAt(0), { unread: "unknown" }, { skip: "unknown", at: "?" }, scanAt(30)] })).toEqual([0, 10, 20, 30]);
    expect(await minutes({ turns: [{ unread: "unknown" }, { unread: "unknown" }, scanAt(12), { unread: "unknown" }] })).toEqual([0, 6, 12, 17]);
    expect(await minutes({ turns: [{ unread: "unknown" }, scanAt(12)], meta: { started_at: "?" } })).toEqual([7, 12]);
  });
  it("backwards, unusable or all the same: no clock", async () => {
    expect(await minutes({ turns: [scanAt(0), scanAt(9), scanAt(8)] })).toBeUndefined();
    expect(await minutes({ turns: [scanAt(0), { skip: "unknown", at: stamp(at(9)) }, scanAt(8)] })).toBeUndefined();
    expect(await minutes({ turns: [scanAt(0), { scan: { ...scanOf(START, [net()]), scanned_at: "noon" } }] })).toBeUndefined();
    expect(await minutes({ turns: [scanAt(3), scanAt(3)] })).toBeUndefined();
    expect(await minutes({ turns: [scanAt(0), scanAt(0), scanAt(5)] })).toEqual([0, 0, 5]);
    expect(await minutes({ turns: [scanAt(4)] })).toEqual([4]);
  });
});

describe("the marks of the clock axis (D99)", () => {
  const MIN = 60_000;
  const DAY = 1440 * MIN;
  const utc: Offset = () => 0;
  const from = Date.UTC(2027, 0, 2, 9, 3, 10);
  const marks = (span: number, width = 800, offset = utc, start = from) => timeTicks(start, start + span, width, offset);
  const labels = (...args: Parameters<typeof marks>) => marks(...args).map((m) => (m.date ? `${m.label}|${m.date}` : m.label));
  it("fits a few minutes to many months", () => {
    expect(labels(2 * MIN).slice(0, 3)).toEqual(["09:03:10", "09:03:20", "09:03:30"]);
    expect(labels(60 * MIN)[0]).toBe("09:05");
    expect(labels(26 * 60 * MIN, 800)).toContain("00:00|2027-01-03");
    expect(labels(10 * DAY)[0]).toBe("2027-01-04");
    expect(labels(14 * 30 * DAY)).toContain("2027-07");
    expect(labels(4000 * DAY)).toContain("2030");
  });
  it("never crowds or runs out of range, at any span and width, and always has a mark", () => {
    for (const width of [180, 260, 560, 1000])
      for (let span = 1; span < 9e13; span = span * 1.7 + 1) {
        const list = marks(span, width);
        expect(list.length, `${span} at ${width}`).toBeGreaterThan(0);
        list.forEach((m, i) => {
          expect(m.ms).toBeGreaterThanOrEqual(from);
          expect(m.ms).toBeLessThanOrEqual(from + span);
          // A day is 23 to 25 hours and a month 28 to 31 days: a little less room than the step's mean.
          if (i) expect(((m.ms - list[i - 1]!.ms) / span) * width, `${m.label} over ${span} at ${width}`).toBeGreaterThan(m.label.length * 6.6);
        });
        const dated = list.filter((m) => m.date);
        dated.forEach((m, i) => i && expect(((m.ms - dated[i - 1]!.ms) / span) * width).toBeGreaterThan(70));
      }
  });
  it("the date stands under the first mark and where the day changes, and only when there are two days", () => {
    expect(marks(60 * MIN).some((m) => m.date)).toBe(false);
    const night = marks(8 * 60 * MIN, 1000, utc, Date.UTC(2027, 0, 2, 20));
    expect(night.filter((m) => m.date).map((m) => [m.label, m.date])).toEqual([["20:00", "2027-01-02"], ["00:00", "2027-01-03"]]);
  });
  it("follows the clock over a change of the hour: no mark twice, none that the clock skips", () => {
    const change = Date.UTC(2027, 2, 28, 1);
    const spring: Offset = (at) => (at < change ? 60 : 120) * MIN;
    expect(labels(6 * 60 * MIN, 400, spring, Date.UTC(2027, 2, 27, 23))).toEqual(["00:00", "01:00", "03:00", "04:00", "05:00", "06:00", "07:00"]);
    const back = Date.UTC(2027, 9, 31, 1);
    const autumn: Offset = (at) => (at < back ? 120 : 60) * MIN;
    const list = labels(5 * 60 * MIN, 400, autumn, Date.UTC(2027, 9, 30, 22));
    expect(new Set(list).size).toBe(list.length);
  });
  it("as written: the offset of the time itself", () => {
    expect(writtenOffset("2027-01-02T09:00:00+05:30")(0)).toBe(330 * MIN);
    expect(writtenOffset("2027-01-02T09:00:00.5-03:00")(0)).toBe(-180 * MIN);
    for (const none of ["2027-01-02T09:00:00Z", "noon", "x+05:30"]) expect(writtenOffset(none)(0)).toBe(0);
    expect([330, -180, 0].map((m) => [offsetText(m * MIN), offsetText(m * MIN, true)])).toEqual([["GMT+5:30", "+05:30"], ["GMT-3", "-03:00"], ["GMT", "+00:00"]]);
  });
});

describe("spans in words", () => {
  it("from fractions of a second to many days", () => {
    expect([0, 0.25, 2.5, 60, 90, 300, 3600, 86400, 172800, 187260, 200000].map(spanText)).toEqual(["0 s", "0.25 s", "2.5 s", "1 min", "1 min 30 s", "5 min", "1 h", "24 h", "2 d", "2 d 4 h 1 min", "2 d 7 h 33 min"]);
  });
});

describe("the example of rev 17 and the longest session a writer makes", () => {
  it("the example opens with its skipped turn", async () => {
    const doc = await readDocumentBytes(new Uint8Array(readFileSync(resolve(ROOT, "fixtures/handoff/linux/rev17/1-session.zip"))));
    if (doc.kind !== "session") throw new Error(doc.kind);
    expect([doc.bundle.scans.length, doc.bundle.turns.length, doc.bundle.turns[3], summarise(doc.bundle).times]).toEqual([6, 7, { turn: 4, kind: "skipped", at: "2026-01-10T09:15:00+00:00", code: "scan_in_progress" }, "heard"]);
  });
  it("399 scans with 50,000 entries open", async () => {
    const b = await open(longest());
    expect([b.scans.length, b.scans.reduce((n, s) => n + (s.ok ? s.record.networks.length : 0), 0)]).toEqual([399, 50_000]);
    expect(manyNetworks(2, 3)).toHaveLength(2);
  });
});
