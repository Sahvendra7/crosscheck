import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkGh,
  checkGit,
  checkGuard,
  checkNode,
  checkRepo,
  checkSonar,
  checkSonarToken,
  checkTirion,
  checkUmami,
  realDoctorFs,
  renderDoctorTable,
  runDoctor,
  runDoctorCommand,
  type CheckResult,
  type DoctorDeps,
} from "./doctor.js";
import { INSTALL_DIR } from "./guard.js";
import { execReal, type ExecResult } from "./patcher.js";
import { bundledTarget } from "./target.js";

const done = (stdout = "", code = 0): ExecResult => ({ code, stdout, stderr: code === 0 ? "" : "secret-stderr" });

interface Fakes {
  /** Command answers by the first matching key, looked up in the command line. */
  commands?: Record<string, ExecResult>;
  /** Response by URL fragment; an `Error` is thrown. */
  http?: Record<string, { status?: number; body?: unknown } | Error>;
  env?: Record<string, string>;
  missing?: string;
  executable?: boolean;
}

function deps(fakes: Fakes = {}, over: Partial<DoctorDeps> = {}): DoctorDeps & { log: string[]; auth: string[] } {
  const log: string[] = [];
  const auth: string[] = [];
  const commands: Record<string, ExecResult> = {
    "git --version": done("git version 2.50.0\n"),
    "rev-parse": done("true\n"),
    "get-url": done("git@github.com:Sahvendra7/umami.git\n"),
    "--porcelain": done(),
    "gh auth status": done("Logged in as someone, token gho_xxx"),
    "tirion --version": done("tirion 0.5.0\n"),
    "umami-software": done("", 2),
    "git status": done(),
    ...fakes.commands,
  };
  const http: NonNullable<Fakes["http"]> = {
    "/api/system/status": { body: { status: "UP" } },
    "/api/qualitygates/": { body: { projectStatus: { status: "OK" } } },
    "/api/heartbeat": { status: 200, body: { ok: true } },
    ...fakes.http,
  };
  return {
    log,
    auth,
    exec: async (cmd, args) => {
      const line = [cmd, ...args].join(" ");
      log.push(line);
      const key = Object.keys(commands).find((k) => line.includes(k));
      return key === undefined ? done("", 127) : (commands[key] as ExecResult);
    },
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      log.push(url);
      const header = new Headers(init?.headers).get("authorization");
      if (header !== null) auth.push(header);
      const key = Object.keys(http).find((k) => url.includes(k)) as string;
      const answer = http[key];
      if (answer === undefined || answer instanceof Error) throw answer ?? new Error("no route");
      return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status ?? 200 });
    }) as typeof fetch,
    env: fakes.env ?? {},
    fs: {
      exists: (path) => fakes.missing === undefined || !path.endsWith(fakes.missing),
      isExecutable: () => fakes.executable ?? true,
    },
    nodeVersion: "22.18.0",
    installDir: "/cross check",
    repo: "/fork",
    ...over,
  };
}

const statusOf = (r: CheckResult): string => r.status;

/** Every `warn` and `fail` carries exactly one line of advice. */
function expectFix(result: CheckResult, status: "warn" | "fail"): void {
  expect(result.status).toBe(status);
  expect(result.fix).toBeTruthy();
  expect(result.fix).not.toContain("\n");
}

describe("doctor checks", () => {
  it.each([
    ["22.18.0", "ok"],
    ["24.0.1", "ok"],
    ["22.17.9", "fail"],
    ["20.19.0", "fail"],
  ])("node %s is %s", (nodeVersion, status) => {
    expect(statusOf(checkNode(deps({}, { nodeVersion })))).toBe(status);
  });

  it("git", async () => {
    expect(await checkGit(deps())).toMatchObject({ status: "ok", detail: "git version 2.50.0" });
    expectFix(await checkGit(deps({ commands: { "git --version": done("", 127) } })), "fail");
  });

  it.each([
    "https://github.com/Sahvendra7/umami",
    "https://github.com/sahvendra7/umami.git",
    "git@github.com:Sahvendra7/umami.git",
  ])("accepts a clean checkout with origin %s", async (url) => {
    const d = deps({ commands: { "get-url": done(url) } });
    expect(await checkRepo(d)).toMatchObject({ status: "ok" });
    expect(d.log).toContain("git -C /fork status --porcelain");
  });

  it.each([
    ["is not a git checkout", { "rev-parse": done("", 128) }],
    ["no `origin` remote", { "get-url": done("", 2) }],
    ["not Sahvendra7/umami", { "get-url": done("https://github.com/umami-software/umami.git") }],
    ["not Sahvendra7/umami", { "get-url": done("https://github.com/Sahvendra7/umami-fork.git") }],
    ["`git status` failed", { "--porcelain": done("", 128) }],
  ])("fails a checkout: %s", async (detail, commands: Record<string, ExecResult>) => {
    const result = await checkRepo(deps({ commands }));
    expectFix(result, "fail");
    expect(result.detail).toContain(detail);
  });

  it("checks the fork and the Sonar project of the given target", async () => {
    const target = { ...bundledTarget(), fork: "acme/shop", sonarProject: "acme_shop" };
    const d = deps({ commands: { "get-url": done("git@github.com:acme/shop.git\n") } }, { target });
    expect(await checkRepo(d)).toMatchObject({ status: "ok", detail: "clean, origin is acme/shop" });
    expect(await checkSonar(d)).toMatchObject({ status: "ok", detail: "UP, acme_shop gate OK" });
    expect((await checkRepo(deps({}, { target }))).detail).toContain("not acme/shop");
  });

  it("never shows credentials from the remote URL", async () => {
    const url = "https://user:hunter2@github.com/other/umami.git";
    const result = await checkRepo(deps({ commands: { "get-url": done(url) } }));
    expect(result.detail).toContain("https://github.com/other/umami.git");
    expect(result.detail).not.toContain("hunter2");
  });

  it("lists at most five dirty paths", async () => {
    const dirty = [1, 2, 3, 4, 5, 6, 7].map((n) => ` M f${n}.ts`).join("\n");
    const result = await checkRepo(deps({ commands: { "--porcelain": done(`${dirty}\n`) } }));
    expectFix(result, "fail");
    expect(result.detail).toBe("dirty: f1.ts, f2.ts, f3.ts, f4.ts, f5.ts, and 2 more");
    const one = await checkRepo(deps({ commands: { "--porcelain": done("?? new.txt\n") } }));
    expect(one.detail).toBe("dirty: new.txt");
  });

  it("reports gh auth as ok or fail without its output", async () => {
    const good = await checkGh(deps());
    const bad = await checkGh(deps({ commands: { "gh auth status": done("token gho_xxx", 1) } }));
    expect(good.status).toBe("ok");
    expectFix(bad, "fail");
    expect(JSON.stringify([good, bad])).not.toMatch(/gho_|someone|secret-stderr/);
  });

  it("reaches SonarQube Cloud, sending the token only as a header", async () => {
    const d = deps({ env: { SONAR_TOKEN: "tok-123" } });
    expect(await checkSonar(d)).toMatchObject({ status: "ok", detail: "UP, Sahvendra7_umami gate OK" });
    expect(d.log).toContain(
      "https://sonarcloud.io/api/qualitygates/project_status?projectKey=Sahvendra7_umami",
    );
    expect(d.auth).toEqual(["Bearer tok-123", "Bearer tok-123"]);
  });

  it.each([
    ["system status is not UP", { "/api/system/status": { body: { status: "DOWN" } } }],
    ["system status is not UP", { "/api/system/status": new Error("Bearer tok-123 is invalid") }],
    ["no quality gate status", { "/api/qualitygates/": { status: 403 } }],
    ["no quality gate status", { "/api/qualitygates/": { body: {} } }],
  ])("fails SonarQube: %s", async (detail, http: NonNullable<Fakes["http"]>) => {
    const result = await checkSonar(deps({ http, env: { SONAR_TOKEN: "tok-123" } }));
    expectFix(result, "fail");
    expect(result.detail).toContain(detail);
    expect(JSON.stringify(result)).not.toContain("tok-123");
  });

  it("warns without SONAR_TOKEN and never shows its value or length", () => {
    const unset = checkSonarToken(deps());
    expectFix(unset, "warn");
    expect(unset.fix).toContain("only needed for a private project");
    expect(checkSonarToken(deps({ env: { SONAR_TOKEN: "tok-123" } }))).toEqual({
      check: "SONAR_TOKEN",
      status: "ok",
      detail: "set",
    });
  });

  it("tirion", async () => {
    expect(await checkTirion(deps())).toMatchObject({ status: "ok", detail: "tirion 0.5.0" });
    expectFix(await checkTirion(deps({ commands: { "tirion --version": done("", 127) } })), "fail");
  });

  it("runs the guard with a forbidden and a harmless payload", async () => {
    const d = deps();
    expect(await checkGuard(d)).toMatchObject({ status: "ok" });
    expect(d.log).toHaveLength(2);
    expect(d.log[0]).toContain("/cross check/.tirion/pre-tool-guard.sh");
  });

  it("passes against the real guard of this checkout, through a real shell", async () => {
    const real = deps({}, { exec: execReal, fs: realDoctorFs, installDir: INSTALL_DIR });
    expect(await checkGuard(real)).toEqual({ check: "tirion guard", status: "ok", detail: expect.any(String) });
  });

  it.each([
    ["hooks.json", { missing: ".tirion/hooks.json" }],
    ["missing", { missing: "pre-tool-guard.sh" }],
    ["not executable", { executable: false }],
    ["upstream payload exited 0", { commands: { "umami-software": done("") } }],
    ["harmless one 2", { commands: { "git status": done("", 2) } }],
  ])("fails the guard: %s", async (detail, fakes: Fakes) => {
    const result = await checkGuard(deps(fakes));
    expectFix(result, "fail");
    expect(result.detail).toContain(detail);
  });

  it("asks a local Umami for its heartbeat", async () => {
    const d = deps();
    expect(await checkUmami(d, "http://localhost:3100/")).toMatchObject({ status: "ok" });
    expect(d.log).toEqual(["http://localhost:3100/api/heartbeat"]);
  });

  it.each([
    ["non-local", "http://example.com", {}],
    ["not a valid URL", "nope", {}],
    ["answered 503", "http://127.0.0.1:3100", { "/api/heartbeat": { status: 503 } }],
    ["request failed", "http://127.0.0.1:3100", { "/api/heartbeat": new Error("refused") }],
  ])("fails Umami: %s", async (detail, url, http: NonNullable<Fakes["http"]>) => {
    const d = deps({ http });
    const result = await checkUmami(d, url);
    expectFix(result, "fail");
    expect(result.detail).toContain(detail);
    if (detail === "non-local") expect(d.log).toEqual([]);
  });

  it("checks the real file system for existence and the execute bit", () => {
    const dir = mkdtempSync(join(tmpdir(), "cc-doctor-"));
    try {
      const file = join(dir, "f");
      writeFileSync(file, "", { mode: 0o644 });
      expect([realDoctorFs.exists(file), realDoctorFs.isExecutable(file)]).toEqual([true, false]);
      expect(realDoctorFs.exists(join(dir, "g"))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("crosscheck doctor", () => {
  const output = async (d: DoctorDeps, json = false): Promise<{ code: number; text: string }> => {
    let text = "";
    const code = await runDoctorCommand(d, { json, log: (t) => (text += t) });
    return { code, text };
  };

  it.each([
    ["", ""],
    ["a  \t b", "a  \t b"],
    ["a\nb", "a b"],
    ["a  \r\n \r\n\t b", "a b"],
    ["a \r b  c\n", "a b  c "],
    ["\r\n", " "],
  ])("folds line breaks and the whitespace around them into one space: %j", (detail, shown) => {
    const table = renderDoctorTable([{ check: "c", status: "ok", detail }]);
    expect(table.split("\n")[1]).toBe(`c      ok      ${shown}`);
  });

  it("prints a table and exits 0 when nothing fails, warnings included", async () => {
    const { code, text } = await output(deps());
    expect(code).toBe(0);
    const lines = text.split("\n");
    expect(lines[0]).toMatch(/^CHECK\s+STATUS\s+DETAIL \/ FIX$/);
    expect(lines).toHaveLength(9);
    expect(text).toMatch(/SONAR_TOKEN\s+warn\s+not set \| fix: only needed/);
  });

  it("exits 1 when a check fails, and checks Umami only when asked", async () => {
    const d = deps({ commands: { "gh auth status": done("", 1) } }, { umamiUrl: "http://localhost:3100" });
    const { code, text } = await output(d);
    expect(code).toBe(1);
    expect(text).toMatch(/gh auth\s+fail/);
    expect(text).toMatch(/umami\s+ok/);
  });

  it("prints the results as JSON", async () => {
    const { code, text } = await output(deps(), true);
    expect(code).toBe(0);
    const results = JSON.parse(text) as CheckResult[];
    expect(results.map((r) => r.check)).toEqual([
      "node",
      "git",
      "fork checkout",
      "gh auth",
      "sonarqube cloud",
      "SONAR_TOKEN",
      "tirion",
      "tirion guard",
    ]);
  });

  it("reports a check that throws and runs the rest", async () => {
    const results = await runDoctor({
      ...deps(),
      exec: async () => {
        throw new Error("spawn EACCES\nstack");
      },
    });
    expect(results).toHaveLength(8);
    expect(results[1]).toMatchObject({ check: "git", status: "fail", detail: "spawn EACCES" });
  });
});
