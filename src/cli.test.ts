import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("crosscheck survey --only", () => {
  const argv = process.argv;
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc-cli-"));
    vi.stubEnv("CROSSCHECK_ALLOWED_ROOT", dir);
  });
  afterEach(() => {
    process.argv = argv;
    process.exitCode = undefined;
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  /** Importing the CLI runs it; it reports the outcome through `process.exitCode`. */
  async function survey(out: string, ...only: string[]) {
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
    vi.spyOn(console, "error").mockImplementation((line: string) => void lines.push(line));
    process.argv = [
      "node", "crosscheck", "survey", "--spec", "fixtures/umami/openapi.json",
      "--roles", "fixtures/umami/constants.ts", "--out", join(dir, out),
      ...only.flatMap((id) => ["--only", id]),
    ];
    process.exitCode = undefined;
    vi.resetModules();
    await import("./cli.js");
    await vi.waitFor(() => expect(process.exitCode).toBeDefined());
    return { code: process.exitCode, lines };
  }

  it("queues the named units and reports how many it skipped", async () => {
    const res = await survey("a", "test:GET /api/websites/{websiteId}", "test:GET /api/teams/{teamId}");
    expect(res.code).toBe(0);
    expect(res.lines).toContain("units: 2 queued, 0 already queued, 13 escalated");
    expect(res.lines).toContain("skipped by --only: 132");
  });

  it("refuses --seed-sonar-red on a stub run, whose gate never goes red", async () => {
    const lines: string[] = [];
    vi.spyOn(console, "error").mockImplementation((line: string) => void lines.push(line));
    const file = join(dir, "x");
    process.argv = ["node", "crosscheck", "run", "--db", file, "--policy", file, "--stub-tirion", "--seed-sonar-red"];
    vi.resetModules();
    await import("./cli.js");
    await vi.waitFor(() => expect(process.exitCode).toBeDefined());
    expect(lines).toEqual(["--seed-sonar-red needs a live run: the stub gate never goes red"]);
  });

  it("fails on an id that matches no unit, and says nothing about skips without --only", async () => {
    const bad = await survey("b", "test:GET /nope");
    expect(bad.code).toBe(1);
    expect(bad.lines).toEqual(["--only matches no unit: test:GET /nope"]);

    const all = await survey("c");
    expect(all.code).toBe(0);
    expect(all.lines).toContain("units: 134 queued, 0 already queued, 13 escalated");
    expect(all.lines.join("\n")).not.toContain("skipped");
  });
});
