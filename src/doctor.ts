import { accessSync, constants, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createSonarClient, SONAR_BASE_URL } from "./gatekeeper.js";
import { GUARD_SCRIPT, HOOKS_FILE } from "./guard.js";
import type { Exec, ExecResult } from "./patcher.js";
import { assertLocalUrl } from "./probe-cmd.js";
import { bundledTarget, isRemoteOf, type Target } from "./target.js";
import { trimTrailing } from "./trim.js";

export type CheckStatus = "ok" | "warn" | "fail";

export interface CheckResult {
  check: string;
  status: CheckStatus;
  detail: string;
  /** One actionable line; present on `warn` and `fail`. */
  fix?: string;
}

export interface DoctorFs {
  exists(path: string): boolean;
  isExecutable(path: string): boolean;
}

export const realDoctorFs: DoctorFs = {
  exists: existsSync,
  isExecutable: (path) => {
    try {
      accessSync(path, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  },
};

export interface DoctorDeps {
  exec: Exec;
  fetch: typeof fetch;
  env: Record<string, string | undefined>;
  fs: DoctorFs;
  /** `process.versions.node`. */
  nodeVersion: string;
  /** The CrossCheck checkout, which holds the Tirion guard. */
  installDir: string;
  /** The fork checkout `run` would work in. */
  repo: string;
  umamiUrl?: string;
  /** Defaults to the bundled target. */
  target?: Target;
}

const MIN_NODE = [22, 18] as const;
const COMMAND_TIMEOUT_MS = 30_000;
const FETCH_TIMEOUT_MS = 10_000;
const MAX_DIRTY_PATHS = 5;

const ok = (check: string, detail: string): CheckResult => ({ check, status: "ok", detail });
const warn = (check: string, detail: string, fix: string): CheckResult => ({ check, status: "warn", detail, fix });
const fail = (check: string, detail: string, fix: string): CheckResult => ({ check, status: "fail", detail, fix });

const firstLine = (text: string): string => (text.trim().split("\n")[0] ?? "").slice(0, 200);

function run(deps: DoctorDeps, cmd: string, args: string[]): Promise<ExecResult> {
  return deps.exec(cmd, args, { cwd: deps.installDir, timeoutMs: COMMAND_TIMEOUT_MS });
}

const timedFetch =
  (deps: DoctorDeps): typeof fetch =>
  (input, init) =>
    deps.fetch(input, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });

export function checkNode({ nodeVersion }: DoctorDeps): CheckResult {
  const [major = 0, minor = 0] = nodeVersion.split(".").map(Number);
  const [needMajor, needMinor] = MIN_NODE;
  const enough = major > needMajor || (major === needMajor && minor >= needMinor);
  return enough
    ? ok("node", nodeVersion)
    : fail("node", `${nodeVersion} is too old`, `install Node ${MIN_NODE.join(".")} or newer`);
}

export async function checkGit(deps: DoctorDeps): Promise<CheckResult> {
  const res = await run(deps, "git", ["--version"]);
  return res.code === 0
    ? ok("git", firstLine(res.stdout))
    : fail("git", "`git --version` failed", "install git and put it on PATH");
}

/** A remote URL may carry a token as its user info. */
const withoutCredentials = (url: string): string => url.replace(/\/\/[^/@]*@/, "//");

export async function checkRepo(deps: DoctorDeps): Promise<CheckResult> {
  const check = "fork checkout";
  const git = (...args: string[]): Promise<ExecResult> => run(deps, "git", ["-C", deps.repo, ...args]);
  const { fork } = deps.target ?? bundledTarget();
  const clone = `pass --repo <checkout of ${fork}>`;
  const inside = await git("rev-parse", "--is-inside-work-tree");
  if (inside.code !== 0 || inside.stdout.trim() !== "true") {
    return fail(check, `${deps.repo} is not a git checkout`, clone);
  }
  const origin = await git("remote", "get-url", "origin");
  if (origin.code !== 0) return fail(check, "no `origin` remote", clone);
  const url = origin.stdout.trim();
  if (!isRemoteOf(url, fork)) return fail(check, `origin is ${withoutCredentials(url)}, not ${fork}`, clone);
  const status = await git("status", "--porcelain");
  if (status.code !== 0) return fail(check, "`git status` failed", `repair the checkout at ${deps.repo}`);
  const dirty = status.stdout.split("\n").filter((line) => line !== "");
  if (dirty.length > 0) {
    const paths = dirty.slice(0, MAX_DIRTY_PATHS).map((line) => line.slice(3));
    const more = dirty.length > paths.length ? `, and ${dirty.length - paths.length} more` : "";
    return fail(check, `dirty: ${paths.join(", ")}${more}`, `commit or stash the changes in ${deps.repo}`);
  }
  return ok(check, `clean, origin is ${fork}`);
}

/** Only the exit status is read: the output of `gh auth status` names the account and its token. */
export async function checkGh(deps: DoctorDeps): Promise<CheckResult> {
  const res = await run(deps, "gh", ["auth", "status"]);
  return res.code === 0
    ? ok("gh auth", "signed in")
    : fail("gh auth", "`gh auth status` failed", "run `gh auth login` (install the GitHub CLI first if needed)");
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : undefined;
}

export async function checkSonar(deps: DoctorDeps): Promise<CheckResult> {
  const check = "sonarqube cloud";
  const sonar = createSonarClient(SONAR_BASE_URL, timedFetch(deps), deps.env["SONAR_TOKEN"]);
  const network = `check the network connection to ${SONAR_BASE_URL}`;
  // Error texts are dropped: a failed request can quote its headers.
  const get = async (path: string): Promise<Record<string, unknown> | undefined> => {
    try {
      return record(await sonar(path));
    } catch {
      return undefined;
    }
  };
  const system = await get("/api/system/status");
  if (system?.["status"] !== "UP") return fail(check, "the system status is not UP", network);
  const { sonarProject } = deps.target ?? bundledTarget();
  const gate = await get(`/api/qualitygates/project_status?projectKey=${encodeURIComponent(sonarProject)}`);
  const status = record(gate?.["projectStatus"])?.["status"];
  if (typeof status !== "string") {
    return fail(
      check,
      `no quality gate status for ${sonarProject}`,
      "check that the project exists; for a private one set a valid SONAR_TOKEN",
    );
  }
  return ok(check, `UP, ${sonarProject} gate ${status}`);
}

export function checkSonarToken({ env }: DoctorDeps): CheckResult {
  return (env["SONAR_TOKEN"] ?? "").trim() !== ""
    ? ok("SONAR_TOKEN", "set")
    : warn("SONAR_TOKEN", "not set", "only needed for a private project: export SONAR_TOKEN");
}

export async function checkTirion(deps: DoctorDeps): Promise<CheckResult> {
  const res = await run(deps, "tirion", ["--version"]);
  return res.code === 0
    ? ok("tirion", firstLine(res.stdout))
    : fail("tirion", "`tirion --version` failed", "install Tirion and put it on PATH");
}

const BLOCKED_PAYLOAD = JSON.stringify({
  tool_name: "Bash",
  tool_input: { command: "git push https://github.com/umami-software/umami master" },
});
const HARMLESS_PAYLOAD = JSON.stringify({ tool_name: "Bash", tool_input: { command: "git status" } });

export async function checkGuard(deps: DoctorDeps): Promise<CheckResult> {
  const check = "tirion guard";
  const script = resolve(deps.installDir, GUARD_SCRIPT);
  const restore = "restore it from the CrossCheck repository";
  for (const file of [resolve(deps.installDir, HOOKS_FILE), script]) {
    if (!deps.fs.exists(file)) return fail(check, `missing ${file}`, restore);
  }
  if (!deps.fs.isExecutable(script)) return fail(check, `${script} is not executable`, `run chmod +x on ${GUARD_SCRIPT}`);
  // The script reads its payload on stdin; both are passed as arguments, never spliced into the shell text.
  const exitFor = async (payload: string): Promise<number> =>
    (await run(deps, "sh", ["-c", 'printf %s "$1" | "$0"', script, payload])).code;
  const blocked = await exitFor(BLOCKED_PAYLOAD);
  const allowed = await exitFor(HARMLESS_PAYLOAD);
  if (blocked !== 2 || allowed !== 0) {
    return fail(check, `upstream payload exited ${blocked} (want 2), harmless one ${allowed} (want 0)`, restore);
  }
  return ok(check, "blocks upstream, allows a harmless call");
}

export async function checkUmami(deps: DoctorDeps, url: string): Promise<CheckResult> {
  const check = "umami";
  try {
    assertLocalUrl(url);
  } catch (err) {
    return fail(check, (err as Error).message, "pass a local --umami-url such as http://localhost:3100");
  }
  const start = "start the local Umami (Docker) and check the port";
  try {
    // A redirect could leave the machine, so it is not followed.
    const res = await timedFetch(deps)(`${trimTrailing(url, "/")}/api/heartbeat`, { redirect: "manual" });
    return res.status === 200
      ? ok(check, "heartbeat 200")
      : fail(check, `heartbeat answered ${res.status}`, start);
  } catch {
    return fail(check, "heartbeat request failed", start);
  }
}

/** Runs every check in turn; one that throws is reported as failed, and the rest still run. */
export async function runDoctor(deps: DoctorDeps): Promise<CheckResult[]> {
  const umamiUrl = deps.umamiUrl;
  const checks: [string, (d: DoctorDeps) => CheckResult | Promise<CheckResult>][] = [
    ["node", checkNode],
    ["git", checkGit],
    ["fork checkout", checkRepo],
    ["gh auth", checkGh],
    ["sonarqube cloud", checkSonar],
    ["SONAR_TOKEN", checkSonarToken],
    ["tirion", checkTirion],
    ["tirion guard", checkGuard],
  ];
  if (umamiUrl !== undefined) checks.push(["umami", (d) => checkUmami(d, umamiUrl)]);
  const results: CheckResult[] = [];
  for (const [name, check] of checks) {
    try {
      results.push(await check(deps));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      results.push(fail(name, firstLine(message), "fix the error above and run `crosscheck doctor` again"));
    }
  }
  return results;
}

export function renderDoctorTable(results: readonly CheckResult[]): string {
  const rows = [
    ["CHECK", "STATUS", "DETAIL / FIX"],
    ...results.map((r) => [
      r.check,
      r.status,
      `${r.detail}${r.fix === undefined ? "" : ` | fix: ${r.fix}`}`.replace(/\s+/g, (run) => (/[\r\n]/.test(run) ? " " : run)),
    ]),
  ];
  const width = (column: number): number => Math.max(...rows.map((row) => (row[column] ?? "").length));
  const [first, second] = [width(0), width(1)];
  return rows.map(([name = "", status = "", detail = ""]) => `${name.padEnd(first)}  ${status.padEnd(second)}  ${detail}`).join("\n");
}

/** `crosscheck doctor`: prints the results and returns the exit code (1 when anything failed). */
export async function runDoctorCommand(
  deps: DoctorDeps,
  opts: { json?: boolean; log: (text: string) => void },
): Promise<number> {
  const results = await runDoctor(deps);
  opts.log(opts.json ? JSON.stringify(results, null, 2) : renderDoctorTable(results));
  return results.some((r) => r.status === "fail") ? 1 : 0;
}
