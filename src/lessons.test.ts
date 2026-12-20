import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  failureOutcome,
  helpersFromDiff,
  lessonFromOutcome,
  LessonsMemory,
  MAX_LESSON_TEXT,
  type LessonInput,
} from "./lessons.js";
import type { PolicyRule } from "./surveyor.js";

// The memory file store waits for an fsync on every write: a loaded disk can push a test past the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

const AT = "2026-03-01T00:00:00.000Z";

function input(over: Partial<LessonInput> = {}): LessonInput {
  return { at: AT, unitId: "test:GET /a", ruleId: "GET /a", kind: "test", resource: "website", outcome: "merged", ...over };
}

const RULE: PolicyRule = {
  id: "GET /api/websites/{websiteId}",
  method: "GET",
  path: "/api/websites/{websiteId}",
  resource: "website",
  action: "view",
  routeFile: "src/app/api/websites/[websiteId]/route.ts",
  expect: { owner: "allow", collaborator: "allow", hostile: "deny" },
};

describe("lessonFromOutcome", () => {
  it("describes a merged test with its spec and helpers", () => {
    const lesson = lessonFromOutcome(
      input({
        files: ["tests/api/admin.spec.ts", "README.md"],
        helpers: [{ from: "./fixtures", names: ["admin", "viewer"] }],
      }),
    );
    expect(lesson.text).toBe(
      "test:GET /a merged: new test in tests/api/admin.spec.ts using admin, viewer from ./fixtures.",
    );
    expect(lesson.files).toEqual(["tests/api/admin.spec.ts"]);
    expect(lesson.testHelpers).toEqual(["admin", "viewer"]);
    expect(lesson).not.toHaveProperty("reason");
  });

  it("describes a merged fix, and a merge without files", () => {
    const fix = lessonFromOutcome(input({ kind: "fix", files: ["src/app/api/x/route.ts"] }));
    expect(fix.text).toBe("test:GET /a (fix) merged: changed src/app/api/x/route.ts.");
    expect(lessonFromOutcome(input()).text).toBe("test:GET /a merged.");
  });

  it("describes each kind of failure", () => {
    const run = lessonFromOutcome(input({ outcome: "test_run_failed", reason: "generated_test_failed:\n a › b." }));
    expect(run.text).toBe("test:GET /a failed TEST_RUN: generated_test_failed: a › b.");
    const sonar = lessonFromOutcome(
      input({ outcome: "sonar_failed", reason: "gate ERROR", sonarFailures: ["new_coverage", "new_coverage"] }),
    );
    expect(sonar.text).toBe("test:GET /a failed the Sonar gate: new_coverage.");
    expect(sonar.sonarFailures).toEqual(["new_coverage"]);
    expect(lessonFromOutcome(input({ outcome: "sonar_failed", reason: "gate TIMEOUT" })).text).toBe(
      "test:GET /a failed the Sonar gate: gate TIMEOUT.",
    );
    expect(lessonFromOutcome(input({ outcome: "failed", reason: "boom" })).text).toBe("test:GET /a failed: boom.");
    expect(lessonFromOutcome(input({ outcome: "failed", reason: "held_for_review: fix" })).text).toBe(
      "test:GET /a was not merged, held_for_review: fix.",
    );
  });

  it("keeps the text within the limit", () => {
    const lesson = lessonFromOutcome(input({ outcome: "failed", reason: "x".repeat(900), unitId: "u".repeat(200) }));
    expect(lesson.text.length).toBeLessThanOrEqual(MAX_LESSON_TEXT);
    expect(lesson.reason?.length).toBeLessThanOrEqual(200);
  });

  it("tells test-run failures from other failures", () => {
    for (const r of ["generated_test_failed: x", "no_test_added", "deps_missing", "base_test_run_failed: y"]) {
      expect(failureOutcome(r)).toBe("test_run_failed");
    }
    expect(failureOutcome("exit 1: boom")).toBe("failed");
  });
});

describe("helpersFromDiff", () => {
  it("reads helper imports from the new side of the diff only", () => {
    const diff = [
      "diff --git a/tests/api/a.spec.ts b/tests/api/a.spec.ts",
      "--- a/tests/api/a.spec.ts",
      "+++ b/tests/api/a.spec.ts",
      "@@ -1,3 +1,5 @@",
      "-import { gone } from './fixtures';",
      " import { test, expect } from '@playwright/test';",
      "+import {",
      "+  admin,",
      "+  type Seed,",
      "+  viewer as other,",
      "+} from './fixtures';",
      " import * as paths from \"./paths.js\";",
      "+import { api } from './client';",
      "+import { nope } from './elsewhere';",
    ].join("\n");
    expect(helpersFromDiff(diff)).toEqual([
      { from: "./client", names: ["api"] },
      { from: "./fixtures", names: ["Seed", "admin", "viewer"] },
      { from: "./paths", names: ["paths"] },
    ]);
    expect(helpersFromDiff("")).toEqual([]);
  });
});

describe("LessonsMemory", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-lessons-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const add = (memory: LessonsMemory, unitId: string, over: Partial<LessonInput> = {}) =>
    memory.record(lessonFromOutcome(input({ unitId, resource: "team", ...over })));
  const ids = async (memory: LessonsMemory, k?: number) =>
    (await memory.recall(RULE, k, "test")).map((l) => l.unitId);

  it("is empty before anything is recorded", async () => {
    expect(await new LessonsMemory(join(dir, "lessons")).recall(RULE)).toEqual([]);
  });

  it("ranks by resource, then spec file or route folder, then kind, then newest", async () => {
    const memory = new LessonsMemory(join(dir, "lessons"));
    await add(memory, "other-old", { kind: "fix" });
    await add(memory, "other-new", { kind: "fix" });
    await add(memory, "kind");
    await add(memory, "spec", { kind: "fix", files: ["tests/api/websites.spec.ts"] });
    await add(memory, "folder", { kind: "fix", routeFile: RULE.routeFile, at: "2026-02-01T00:00:00.000Z" });
    await add(memory, "resource", { kind: "fix", resource: "website", at: "2026-01-01T00:00:00.000Z" });
    expect(await ids(memory, 10)).toEqual(["resource", "spec", "folder", "kind", "other-new", "other-old"]);
    expect(await ids(memory)).toEqual(["resource", "spec", "folder"]);
  });

  it("returns a unit's own earlier lessons", async () => {
    const memory = new LessonsMemory(dir);
    await add(memory, "test:GET /a", { outcome: "failed", reason: "boom" });
    expect((await memory.recall(RULE)).map((l) => l.text)).toEqual(["test:GET /a failed: boom."]);
  });

  it("survives a restart", async () => {
    await add(new LessonsMemory(dir), "first", { files: ["tests/api/a.spec.ts"] });
    const restarted = new LessonsMemory(dir);
    await add(restarted, "second");
    expect(await ids(new LessonsMemory(dir))).toEqual(["second", "first"]);
    expect(readdirSync(dir).filter((f) => f.endsWith(".key"))).toEqual([]);
  });

  it("rejects when the file is damaged", async () => {
    writeFileSync(join(dir, "lessons.json"), "not json {");
    await expect(new LessonsMemory(dir).recall(RULE)).rejects.toThrow();
  });
});
