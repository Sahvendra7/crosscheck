import { describe, expect, it } from "vitest";
import type { HttpClient, HttpRequest, HttpResponse } from "./prober.js";
import { excerpt, judgeSwapRead, shapeOf } from "./swap-oracle.js";

const CHILD = "child-0001";
const VICTIM = { title: "victim quarterly numbers", visits: 4211 };

type Answer = HttpResponse | "throw";

const ok = (body: unknown): Answer => ({ status: 200, body });

/** Judges `swapBody` against a fake that answers the owner's read and the absent-child read. */
async function judge(swapBody: unknown, owner: Answer, absent: Answer = { status: 404, body: null }) {
  const calls: HttpRequest[] = [];
  const client: HttpClient = async (req) => {
    calls.push(req);
    const answer = req.path === "/owner" ? owner : absent;
    if (answer === "throw") throw new Error("down");
    return answer;
  };
  const out = await judgeSwapRead({
    client,
    swapBody,
    childIds: [CHILD],
    ownerRequest: { method: "GET", path: "/owner" },
    absentRequest: { method: "GET", path: "/absent" },
  });
  return { ...out, paths: calls.map((c) => c.path) };
}

describe("judgeSwapRead", () => {
  it("is a breach when the body names the child, anywhere", async () => {
    expect(await judge({ rows: [{ ref: `/x/${CHILD}` }] }, ok(null))).toMatchObject({
      verdict: "breach",
      reason: "victim_data_returned",
    });
  });

  it("is a breach when the body equals the owner's, even with only short values", async () => {
    expect(await judge({ name: "x" }, ok({ name: "x" }))).toMatchObject({ verdict: "breach" });
  });

  it.each([
    ["long string", { other: VICTIM.title }],
    ["number", [{ n: VICTIM.visits }]],
  ])("is a breach when it shares a %s with the owner's body", async (_kind, swapBody) => {
    expect(await judge(swapBody, ok(VICTIM))).toMatchObject({ verdict: "breach" });
  });

  it("ignores short strings, 0 and 1", async () => {
    const out = await judge({ a: "seeded", b: 1, c: "other" }, ok({ x: "seeded", y: 1 }));
    expect(out).toMatchObject({ verdict: "pass", reason: "scoped_empty", shape: "{a, b, c}" });
  });

  it("ignores values the route also answers for a child that does not exist", async () => {
    const page = { data: [], count: 0, page: 1, pageSize: 20 };
    const out = await judge(page, ok({ ...page, data: [VICTIM], count: 1 }), ok(page));
    expect(out).toMatchObject({ verdict: "pass", reason: "scoped_empty" });
    expect(out.paths).toEqual(["/owner", "/absent"]);
  });

  it("clears a default answer equal to the owner's own", async () => {
    const page = { data: [], pageSize: 20 };
    expect(await judge(page, ok(page), ok(page))).toMatchObject({ verdict: "pass" });
  });

  it("still sees victim data when the absent-child read fails", async () => {
    expect(await judge(VICTIM, ok(VICTIM), "throw")).toMatchObject({ verdict: "breach" });
  });

  it("passes an empty body without needing the owner's answer", async () => {
    const out = await judge({ data: [], count: 0, next: null }, "throw");
    expect(out).toMatchObject({ verdict: "pass", reason: "scoped_empty" });
    expect(out).not.toHaveProperty("ownerBody");
    expect(out.paths).toEqual(["/owner"]);
  });

  it.each<[string, Answer]>([
    ["throws", "throw"],
    ["is refused", { status: 500, body: null }],
  ])("cannot clear a non-empty body when the owner's read %s", async (_how, owner) => {
    expect(await judge(VICTIM, owner)).toMatchObject({ verdict: "broken", reason: "readback_failed" });
  });
});

describe("evidence helpers", () => {
  it("truncates to 500 characters", () => {
    expect(excerpt("a".repeat(900))).toHaveLength(500);
    expect(excerpt({ a: 1 })).toBe('{"a":1}');
    expect(excerpt(undefined)).toBe("null");
  });

  it("names the shape of a body", () => {
    expect([undefined, null, [], [1, 2], {}, { a: 1 }, "text"].map(shapeOf)).toEqual([
      "null",
      "null",
      "[]",
      "[2 items]",
      "{}",
      "{a}",
      "string",
    ]);
  });
});
