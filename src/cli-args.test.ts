import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDrillArgs, safePath } from "./cli-args.js";

const BASE = resolve("/work/crosscheck");

beforeEach(() => {
  vi.stubEnv("CROSSCHECK_ALLOWED_ROOT", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("safePath", () => {
  it("resolves paths inside the base", () => {
    expect(safePath("runs/x.db", BASE)).toBe(join(BASE, "runs", "x.db"));
    expect(safePath(".", BASE)).toBe(BASE);
    expect(safePath(join(BASE, "policy.json"), BASE)).toBe(join(BASE, "policy.json"));
    expect(safePath("..hidden", BASE)).toBe(join(BASE, "..hidden"));
    expect(safePath("/anything", "/")).toBe(resolve("/anything"));
  });

  it("defaults the base to the working directory", () => {
    expect(safePath("package.json")).toBe(join(process.cwd(), "package.json"));
  });

  it.each(["..", "../secret", "runs/../../secret", "/etc/passwd", "/work/crosscheck-evil/x"])(
    "rejects %s",
    (input) => {
      expect(() => safePath(input, BASE)).toThrow(/outside the allowed roots/);
    },
  );

  it("rejects empty strings and NUL bytes", () => {
    expect(() => safePath("", BASE)).toThrow(/empty/);
    expect(() => safePath("a\0b", BASE)).toThrow(/NUL/);
  });

  it("allows the extra root from CROSSCHECK_ALLOWED_ROOT, and only that", () => {
    vi.stubEnv("CROSSCHECK_ALLOWED_ROOT", "/work");
    expect(safePath("../umami-fork", BASE)).toBe(resolve("/work/umami-fork"));
    expect(safePath("/work", BASE)).toBe(resolve("/work"));
    expect(() => safePath("../../etc", BASE)).toThrow(/outside/);
    expect(() => safePath("/workshop/x", BASE)).toThrow(/outside/);
  });
});

describe("buildDrillArgs", () => {
  const sha = "a".repeat(64);
  const good = { cliPath: "/opt/crosscheck/dist/cli.js", db: "run.db", policy: "out/policy.json", sha };
  const expected = [
    good.cliPath,
    "run",
    "--stub-tirion",
    "--db",
    resolve("run.db"),
    "--policy",
    resolve("out/policy.json"),
    "--policy-sha",
    sha,
  ];

  it("builds the child run arguments", () => {
    expect(buildDrillArgs(good)).toEqual(expected);
    expect(buildDrillArgs({ ...good, maxUnits: 3 })).toEqual([...expected, "--max-units", "3"]);
  });

  it.each(["cliPath", "db", "policy", "sha"] as const)("rejects a %s starting with '-'", (key) => {
    expect(() => buildDrillArgs({ ...good, [key]: "--inspect" })).toThrow(/must not start with/);
  });

  it.each(["", "abc", "A".repeat(64), "g".repeat(64), `${"a".repeat(64)}\n`])("rejects sha %j", (bad) => {
    expect(() => buildDrillArgs({ ...good, sha: bad })).toThrow(/policy-sha/);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects maxUnits %s", (maxUnits) => {
    expect(() => buildDrillArgs({ ...good, maxUnits })).toThrow(/positive integer/);
  });

  it("rejects paths outside the allowed roots", () => {
    expect(() => buildDrillArgs({ ...good, db: "../x.db" })).toThrow(/outside/);
    expect(() => buildDrillArgs({ ...good, policy: "/etc/passwd" })).toThrow(/outside/);
  });
});
