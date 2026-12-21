import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { canonicalJson, openLedger, type LedgerEvent } from "./ledger.js";

const AT = "2026-01-01T00:00:00.000Z";
const queued = (unitId: string): LedgerEvent => ({ type: "UNIT_QUEUED", at: AT, unitId });

describe("canonicalJson", () => {
  it("sorts keys recursively and keeps array order", () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}',
    );
  });
  it("drops undefined properties", () => {
    expect(canonicalJson({ a: undefined, b: 1 })).toBe('{"b":1}');
  });
  it("orders keys by code point, so existing ledger hashes stay valid", () => {
    const event = { type: "UNIT_QUEUED", at: AT, unitId: "u", detail: { é: 1, a: 2, B: 3 } };
    const canonical = canonicalJson({ seq: 0, prev: "genesis", event });
    expect(canonical).toBe(
      '{"event":{"at":"2026-01-01T00:00:00.000Z","detail":{"B":3,"a":2,"é":1},"type":"UNIT_QUEUED","unitId":"u"},"prev":"genesis","seq":0}',
    );
    // Pinned from the ledger format that used the default sort.
    const l = openLedger(":memory:");
    expect(l.append(event as LedgerEvent).hash).toBe("48929b02e9946fe30d20d835d8c9b02377d3d2182d38c9c5ca86856cc29ba8ec");
    l.close();
  });
});

describe("ledger", () => {
  let dir: string;
  let path: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-ledger-"));
    path = join(dir, "ledger.db");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("tells the append hook each event once it is committed, and nothing for a read", () => {
    const seen: string[] = [];
    const ledger = openLedger(path, (event) => {
      // Committed already: the ledger can be read from inside the hook.
      seen.push(`${event.type}:${ledger.list().length}`);
    });
    ledger.append(queued("a"));
    ledger.append(queued("b"));
    ledger.list();
    ledger.close();
    expect(seen).toEqual(["UNIT_QUEUED:1", "UNIT_QUEUED:2"]);
  });

  function tamper(sql: string, ...params: (string | number)[]): void {
    const db = new DatabaseSync(path);
    db.prepare(sql).run(...params);
    db.close();
  }

  it("verifies an empty ledger", () => {
    const l = openLedger(path);
    expect(l.verifyChain()).toEqual({ ok: true, checked: 0 });
    expect(l.list()).toEqual([]);
    l.close();
  });

  it("appends and lists with genesis prev and linked hashes", () => {
    const l = openLedger(path);
    const a = l.append({ type: "RUN_STARTED", at: AT, runId: "r1" });
    const b = l.append(queued("u1"));
    expect(a.seq).toBe(0);
    expect(a.prev_hash).toBe("genesis");
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(b.seq).toBe(1);
    expect(b.prev_hash).toBe(a.hash);
    expect(l.list()).toEqual([a, b]);
    l.close();
  });

  it("filters by type", () => {
    const l = openLedger(path);
    l.append({ type: "RUN_STARTED", at: AT, runId: "r1" });
    l.append(queued("u1"));
    l.append(queued("u2"));
    l.append({ type: "PROVIDER_FALLBACK", at: AT, unitId: "u1", from: "a", to: null, reason: "x" });
    expect(l.list({ type: "UNIT_QUEUED" }).map((e) => (e.event as { unitId: string }).unitId)).toEqual([
      "u1",
      "u2",
    ]);
    expect(l.list({ type: "MERGED" })).toEqual([]);
    const fb = l.list({ type: "PROVIDER_FALLBACK" })[0]!.event;
    expect(fb).toMatchObject({ to: null });
    l.close();
  });

  it("hash is independent of key order in the event", () => {
    const l = openLedger(path);
    const e1 = l.append({
      type: "ESCALATED_PROVIDER_EXHAUSTED",
      at: AT,
      unitId: "u",
      cooldownUntil: { b: 2, a: 1 },
    });
    l.close();
    const path2 = join(dir, "other.db");
    const l2 = openLedger(path2);
    const e2 = l2.append({
      cooldownUntil: { a: 1, b: 2 },
      unitId: "u",
      at: AT,
      type: "ESCALATED_PROVIDER_EXHAUSTED",
    });
    expect(e2.hash).toBe(e1.hash);
    l2.close();
  });

  it("verifies after many appends", () => {
    const l = openLedger(path);
    for (let i = 0; i < 200; i++) l.append(queued(`u${i}`));
    expect(l.verifyChain()).toEqual({ ok: true, checked: 200 });
    l.close();
  });

  it("detects an edited event", () => {
    const l = openLedger(path);
    for (let i = 0; i < 5; i++) l.append(queued(`u${i}`));
    tamper("UPDATE cc_ledger SET event = ? WHERE seq = ?", JSON.stringify(queued("evil")), 2);
    expect(l.verifyChain()).toEqual({
      ok: false,
      checked: 2,
      brokenAt: 2,
      reason: "content_hash_mismatch",
    });
    l.close();
  });

  it("detects a corrupted event payload", () => {
    const l = openLedger(path);
    l.append(queued("u0"));
    tamper("UPDATE cc_ledger SET event = ? WHERE seq = ?", "not json", 0);
    expect(l.verifyChain()).toMatchObject({ ok: false, brokenAt: 0, reason: "content_hash_mismatch" });
    l.close();
  });

  it("detects an edited prev_hash", () => {
    const l = openLedger(path);
    for (let i = 0; i < 5; i++) l.append(queued(`u${i}`));
    tamper("UPDATE cc_ledger SET prev_hash = ? WHERE seq = ?", "f".repeat(64), 3);
    expect(l.verifyChain()).toEqual({
      ok: false,
      checked: 3,
      brokenAt: 3,
      reason: "prev_hash_mismatch",
    });
    l.close();
  });

  it("detects a deleted middle row", () => {
    const l = openLedger(path);
    for (let i = 0; i < 5; i++) l.append(queued(`u${i}`));
    tamper("DELETE FROM cc_ledger WHERE seq = ?", 2);
    expect(l.verifyChain()).toEqual({
      ok: false,
      checked: 2,
      brokenAt: 3,
      reason: "non_contiguous_seq",
    });
    l.close();
  });

  it("detects a deleted first row", () => {
    const l = openLedger(path);
    for (let i = 0; i < 3; i++) l.append(queued(`u${i}`));
    tamper("DELETE FROM cc_ledger WHERE seq = ?", 0);
    expect(l.verifyChain()).toMatchObject({ ok: false, brokenAt: 1, reason: "non_contiguous_seq" });
    l.close();
  });

  it("continues the chain after reopening", () => {
    const l = openLedger(path);
    const last = l.append(queued("u0"));
    l.close();
    const l2 = openLedger(path);
    const next = l2.append(queued("u1"));
    expect(next.seq).toBe(1);
    expect(next.prev_hash).toBe(last.hash);
    expect(l2.verifyChain()).toEqual({ ok: true, checked: 2 });
    expect(l2.list()).toHaveLength(2);
    l2.close();
  });

  it("rolls back and rethrows when the insert fails", () => {
    const l = openLedger(path);
    l.append(queued("u0"));
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => l.append({ ...queued("u1"), detail: circular } as LedgerEvent)).toThrow();
    // the ledger is still usable and the chain intact
    const next = l.append(queued("u2"));
    expect(next.seq).toBe(1);
    expect(l.verifyChain()).toEqual({ ok: true, checked: 2 });
    l.close();
  });
});
