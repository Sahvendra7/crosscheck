import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openLedger, type LedgerEvent } from "./ledger.js";
import { exportLedger } from "./ledger-jsonl.js";
import { verifyExport, verifyRun } from "./verify.js";

const AT = "2026-01-01T00:00:00.000Z";

describe("ledger export and verifyExport", () => {
  let dir: string;
  let db: string;
  let out: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-jsonl-"));
    db = join(dir, "x.db");
    out = join(dir, "nested", "ledger.jsonl");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const events: LedgerEvent[] = [
    { type: "RUN_STARTED", at: AT, runId: "r1" },
    { type: "UNIT_QUEUED", at: AT, unitId: "u1", detail: { z: [1, { b: 2, a: "é" }], a: null } },
    { type: "PR_OPENED", at: AT, unitId: "u1", number: 5, headSha: "a" },
    { type: "GATE_VERDICT", at: AT, pr: 5, headSha: "a", analyzedSha: "a", status: "OK" },
    {
      type: "CERTIFICATE", at: AT, unitId: "u1", pr: 5, headSha: "a",
      certificate: { unitId: "u1", ruleId: "r", kind: "test", after: "pass", lockedFiles: [], ok: true },
    },
    { type: "MERGED", at: AT, unitId: "u1", pr: 5, mergeSha: "m" },
  ];

  function seed(list: LedgerEvent[] = events): void {
    const ledger = openLedger(db);
    for (const e of list) ledger.append(e);
    ledger.close();
  }

  /** Exports, applies `edit` to the lines, writes them back and verifies the file. */
  function exportThen(edit: (lines: string[]) => string[]): ReturnType<typeof verifyExport> {
    seed();
    exportLedger(db, out);
    const lines = readFileSync(out, "utf8").trimEnd().split("\n");
    writeFileSync(out, `${edit(lines).join("\n")}\n`);
    return verifyExport(out);
  }

  it("round trips: the JSONL verifies to the same result as the db", () => {
    seed();
    const { count, head } = exportLedger(db, out);
    const ledger = openLedger(db);
    const entries = ledger.list();
    ledger.close();
    expect(count).toBe(events.length);
    expect(head).toBe(entries.at(-1)?.hash);
    expect(readFileSync(out, "utf8").endsWith("\n")).toBe(true);
    const parsed = readFileSync(out, "utf8").trimEnd().split("\n").map((l) => JSON.parse(l) as unknown);
    expect(parsed).toEqual(entries);
    expect(Object.keys(parsed[0] as object)).toEqual(["seq", "prev_hash", "hash", "event"]);
    const fromDb = verifyRun(db);
    expect(fromDb).toMatchObject({ ok: true, chain: { ok: true, checked: events.length } });
    expect(verifyExport(out)).toEqual(fromDb);
  });

  it("exports the same bytes twice and leaves the db rows alone", () => {
    seed();
    const rows = (): unknown[] => {
      const raw = new DatabaseSync(db, { readOnly: true });
      try {
        return raw.prepare("SELECT * FROM cc_ledger ORDER BY seq").all();
      } finally {
        raw.close();
      }
    };
    const before = rows();
    exportLedger(db, out);
    const first = readFileSync(out, "utf8");
    exportLedger(db, out);
    expect(readFileSync(out, "utf8")).toBe(first);
    expect(rows()).toEqual(before);
  });

  it("does not create a ledger table in a database that has none", () => {
    const other = new DatabaseSync(db);
    other.exec("CREATE TABLE other (x INTEGER)");
    other.close();
    expect(() => exportLedger(db, out)).toThrow(/no such table/);
    const raw = new DatabaseSync(db, { readOnly: true });
    expect(raw.prepare("SELECT name FROM sqlite_master").all()).toEqual([{ name: "other" }]);
    raw.close();
    expect(existsSync(out)).toBe(false);
  });

  it("refuses to export a broken chain or an empty ledger, writing nothing", () => {
    seed();
    const raw = new DatabaseSync(db);
    raw.prepare("UPDATE cc_ledger SET event = ? WHERE seq = 1").run(JSON.stringify(events[0]));
    raw.close();
    expect(() => exportLedger(db, out)).toThrow(/chain is broken at seq 1 \(content_hash_mismatch\)/);
    expect(existsSync(out)).toBe(false);

    const empty = join(dir, "empty.db");
    openLedger(empty).close();
    expect(() => exportLedger(empty, out)).toThrow(/no entries/);
    expect(existsSync(out)).toBe(false);
  });

  it.each<[string, (lines: string[]) => string[], string]>([
    ["a tampered event", (l) => l.map((x, i) => (i === 2 ? x.replace('"u1"', '"u2"') : x)), "content_hash_mismatch"],
    ["a removed middle line", (l) => l.filter((_, i) => i !== 2), "non_contiguous_seq"],
    ["a removed first line", (l) => l.slice(1), "non_contiguous_seq"],
    ["two swapped lines", (l) => [l[0]!, l[2]!, l[1]!, ...l.slice(3)], "non_contiguous_seq"],
    ["a rewritten prev_hash", (l) => l.map((x, i) => (i === 3 ? x.replace(/"prev_hash":"[0-9a-f]+"/, `"prev_hash":"${"f".repeat(64)}"`) : x)), "prev_hash_mismatch"],
  ])("rejects %s", (_name, edit, reason) => {
    const res = exportThen(edit);
    expect(res.ok).toBe(false);
    expect(res.chain).toMatchObject({ ok: false, reason });
  });

  it("fails a merge whose certificate was cut out of the file", () => {
    const res = exportThen((l) => l.map((x) => (x.includes('"CERTIFICATE"') ? x.replace(/"certificate":\{[^}]*\}/, '"certificate":null') : x)));
    expect(res.ok).toBe(false);
    expect(res.chain.ok).toBe(false);
  });

  it.each<[string, (lines: string[]) => string[], RegExp]>([
    ["a malformed line", (l) => l.map((x, i) => (i === 1 ? x.slice(0, -5) : x)), /line 2: not valid JSON/],
    ["a blank line", (l) => [l[0]!, "", ...l.slice(1)], /line 2: not valid JSON/],
    ["a line that is not an object", (l) => [...l.slice(0, 2), "[1]"], /line 3: not a JSON object/],
    ["a missing seq", (l) => l.map((x, i) => (i === 0 ? x.replace('"seq":0,', "") : x)), /line 1: missing or invalid "seq"/],
    ["a missing hash", (l) => l.map((x, i) => (i === 1 ? x.replace(/"hash":"[0-9a-f]+",/, "") : x)), /line 2: missing or invalid "hash"/],
    ["a missing event", (l) => l.map((x, i) => (i === 2 ? x.replace(/,"event":.*\}$/, "}") : x)), /line 3: missing or invalid "event"/],
    ["an event without a type", (l) => l.map((x, i) => (i === 0 ? x.replace(',"type":"RUN_STARTED"', "") : x)), /line 1: missing or invalid "event"/],
    ["a string seq", (l) => l.map((x, i) => (i === 0 ? x.replace('"seq":0', '"seq":"0"') : x)), /line 1: missing or invalid "seq"/],
    ["added spacing", (l) => l.map((x, i) => (i === 1 ? x.replace('"seq":1', '"seq": 1') : x)), /line 2: not the exact form/],
    ["an escaped character", (l) => l.map((x, i) => (i === 0 ? x.replace('"r1"', '"\\u0072\\u0031"') : x)), /line 1: not the exact form/],
    ["a repeated key", (l) => l.map((x, i) => (i === 0 ? x.replace('"runId":"r1"', '"runId":"evil","runId":"r1"') : x)), /line 1: not the exact form/],
    ["reordered event keys", (l) => l.map((x, i) => (i === 0 ? x.replace('"at":"2026-01-01T00:00:00.000Z","runId":"r1"', '"runId":"r1","at":"2026-01-01T00:00:00.000Z"') : x)), /line 1: not the exact form/],
    ["an added __proto__ key", (l) => l.map((x, i) => (i === 0 ? x.replace('"event":{', '"event":{"__proto__":{"x":1},') : x)), /line 1: not the exact form/],
    ["an extra field", (l) => l.map((x, i) => (i === 0 ? x.replace(/^\{/, '{"extra":1,') : x)), /line 1: not the exact form/],
  ])("throws a clear reason on %s", (_name, edit, message) => {
    expect(() => exportThen(edit)).toThrow(message);
  });

  it("fails an empty file and a file of only a newline", () => {
    writeFileSync(join(dir, "empty.jsonl"), "");
    expect(() => verifyExport(join(dir, "empty.jsonl"))).toThrow(/is empty/);
    writeFileSync(join(dir, "nl.jsonl"), "\n");
    expect(() => verifyExport(join(dir, "nl.jsonl"))).toThrow(/is empty|not valid JSON/);
  });

  it("fails bytes that are not UTF-8 instead of reading them as U+FFFD", () => {
    seed();
    exportLedger(db, out);
    const bytes = readFileSync(out);
    writeFileSync(out, Buffer.concat([bytes.subarray(0, 10), Buffer.from([0xff]), bytes.subarray(10)]));
    expect(() => verifyExport(out)).toThrow(/not valid UTF-8/);
  });

  it("still verifies a CRLF checkout and a missing final newline", () => {
    seed();
    exportLedger(db, out);
    const text = readFileSync(out, "utf8");
    writeFileSync(out, text.replaceAll("\n", "\r\n"));
    expect(verifyExport(out)).toEqual(verifyRun(db));
    writeFileSync(out, text.trimEnd());
    expect(verifyExport(out)).toEqual(verifyRun(db));
  });
});
