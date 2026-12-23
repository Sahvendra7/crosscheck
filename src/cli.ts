#!/usr/bin/env node
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import { buildDrillArgs, isSameFile, safePath } from "./cli-args.js";
import { realDoctorFs, runDoctorCommand } from "./doctor.js";
import { agentAtWork, checkResume, ledgerLength, snapshotKill } from "./drill.js";
import { runEvalCommand } from "./eval.js";
import { createSonarClient } from "./gatekeeper.js";
import { INSTALL_DIR, writeGuardHooks } from "./guard.js";
import { assertForkOfUpstream, createGhClient } from "./integrator.js";
import { createLadder, parseTiers, type SpawnTirion } from "./ladder.js";
import { openLedger, readLedgerRows, toEntries, GENESIS_HASH, type Ledger } from "./ledger.js";
import { exportLedger, readLedgerJsonl } from "./ledger-jsonl.js";
import { LessonsMemory } from "./lessons.js";
import { createSandboxedSpawn, execReal } from "./patcher.js";
import { createFetchClient, seedIdentities } from "./prober.js";
import { assertLocalUrl, runProbeCommand } from "./probe-cmd.js";
import { renderHtmlReport } from "./report-html.js";
import { renderMorningReport } from "./report.js";
import { createReviewerFromEnv, createStubReviewer } from "./reviewer.js";
import { runCrew } from "./run.js";
import { loadOverrides, seedChildren } from "./seed-children.js";
import { runSonarExport } from "./sonar-external.js";
import { openState } from "./state.js";
import {
  createStubGate,
  createStubIntegrator,
  createStubPatcher,
  createStubProber,
  createStubSpawn,
  createStubTestRunner,
} from "./stubs.js";
import {
  ASPECTS,
  openUnitQueue,
  queueUnits,
  surveyFiles,
  writePolicy,
  type Aspect,
  type OpenApiSpec,
} from "./surveyor.js";
import { bundledTarget, loadTarget, type Target } from "./target.js";
import { createHeartbeat, createTimelinePrinter, renderTimeline, type Heartbeat } from "./timeline.js";
import { verifyExport, verifyRun } from "./verify.js";
import { runWorkflowEvalCommand } from "./workflow-eval.js";
import {
  DEFAULT_REPO_DIR,
  createCrewGate,
  createCrewIntegrator,
  createCrewPatcher,
  createCrewProber,
  createCrewTestRunner,
} from "./wiring.js";

const USAGE = `crosscheck <command>
  survey --spec <openapi.json> --roles <constants.ts> --out <dir> [--db <file>] [--only <unitId>]...
         [--view-only] [--ex-member] [--aspect hostile|swap|view-only|ex-member]...
         (--only queues just the named units, e.g. "test:GET /api/websites/{websiteId}")
         (--view-only also probes writes as a team manager whose global role is view-only)
         (--ex-member also probes as a former team manager, removed from the team but still holding its token)
         (--aspect: one unit per rule and aspect, in the order given; default hostile; view-only implies --view-only,
          ex-member implies --ex-member)
  run    --db <file> --policy <file> --policy-sha <sha> [--stub-tirion] [--max-units N]
         [--stop-at <iso time>] [--repo <fork checkout>] [--lock <path>]... [--umami-url <url>] [--sonar-project <key>]
         [--spec <openapi.json>] (live probes build valid requests from the spec)
         [--target <file>] (the fork, upstream, base branch, sonar project and prompt facts; also for doctor and report;
          default: the bundled fixtures/umami/target.json)
         (default sonar project: the target's; SONAR_TOKEN, if set, authenticates the Sonar reads)
         (a live run needs a reviewer key: GEMINI_API_KEY, _2 or _3; CROSSCHECK_REVIEW_BASE_URL and
         CROSSCHECK_REVIEW_MODEL override the Reviewer's provider)
         [--seed-sonar-red] (live demo: adds a known Sonar bug to the first patched unit, then fixes it)
         [--soak N] (passing test runs in a row a live unit needs; default 2, ignored by --stub-tirion)
         [--tiers <profile:model>[,...]] (replaces the ladder's order for every unit kind)
         [--no-escalate] (never retry a failed test unit on Claude)
  doctor [--repo <fork checkout>] [--umami-url <url>] [--target <file>] [--json] (checks this machine before a run)
  probe  --policy <file> --policy-sha <sha> --spec <openapi.json> --umami-url <url> [--admin-user admin] [--limit N] [--rule <id>]...
         [--json <file>] (writes every probe outcome as evidence)
         (local only: localhost, 127.0.0.1 or [::1]; admin password from CROSSCHECK_ADMIN_PASSWORD)
  drill  --db <file> --policy <file> --policy-sha <sha> [--max-units N]
  verify (--db <file> | --ledger <ledger.jsonl>) (exactly one; the JSONL needs no SQLite file; exit 1 if it fails)
  log    (--db <file> | --ledger <ledger.jsonl>) (exactly one; the run's timeline, then the entry count and head hash)
  export --db <file> --out <ledger.jsonl>
         (writes every ledger entry as one JSON line; refuses a broken chain; prints the entry count and head hash)
  export-sonar-issues <ledger.db | ledger.jsonl | probe evidence.json> --out <file> [--spec <openapi.json>]
         (the run's distinct access-control breaches as SonarQube Cloud Generic Issue Data, for sonar.externalIssuesReportPaths;
          stub runs are left out; routes come from --spec, default the bundled fixtures/umami/openapi.json)
  report --db <file> [--html <file>] [--target <file>]
         (markdown to stdout; --html also writes a self-contained HTML report)
  eval   [--json <file>] [--md <file>] [--policy <file>]
         (offline oracle scorecard on the bundled fixtures: no network or credentials; exit 1 on any mismatch)
  eval   --workflow [--json <file>] [--md <file>]
         (offline eval of the unit workflow on adversarial PR diffs, with a model stand-in that approves everything;
          exit 1 on any mismatch; cannot be combined with --policy)
`;

const OPTIONS = {
  spec: { type: "string" },
  roles: { type: "string" },
  out: { type: "string" },
  db: { type: "string" },
  ledger: { type: "string" },
  policy: { type: "string" },
  "policy-sha": { type: "string" },
  "stub-tirion": { type: "boolean" },
  "max-units": { type: "string" },
  "stop-at": { type: "string" },
  "seed-sonar-red": { type: "boolean" },
  soak: { type: "string" },
  tiers: { type: "string" },
  "no-escalate": { type: "boolean" },
  repo: { type: "string" },
  lock: { type: "string", multiple: true },
  rule: { type: "string", multiple: true },
  only: { type: "string", multiple: true },
  aspect: { type: "string", multiple: true },
  "view-only": { type: "boolean" },
  "ex-member": { type: "boolean" },
  limit: { type: "string" },
  "admin-user": { type: "string" },
  "umami-url": { type: "string" },
  "sonar-project": { type: "string" },
  target: { type: "string" },
  json: { type: "string" },
  html: { type: "string" },
  md: { type: "string" },
  workflow: { type: "boolean" },
} as const;

type Values = ReturnType<typeof parse>["values"];

function parse(argv: string[]) {
  return parseArgs({ args: argv, options: OPTIONS, allowPositionals: false });
}

function need(values: Values, name: keyof typeof OPTIONS): string {
  const v = values[name];
  if (typeof v !== "string" || v === "") throw new Error(`missing --${name}`);
  return v;
}

function parseMaxUnits(values: Values): number | undefined {
  const raw = values["max-units"];
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new Error("--max-units must be a positive integer");
  return n;
}

function parseSoak(values: Values): number | undefined {
  const raw = values.soak;
  if (raw === undefined) return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new Error("--soak must be a positive integer");
  return n;
}

function readSpec(path: string): OpenApiSpec {
  return JSON.parse(readFileSync(safePath(path), "utf8")) as OpenApiSpec;
}

/** The bundled file belongs to this install, so only a path the user names is checked against the cwd. */
function readTarget(path: string | undefined): Target {
  return path === undefined ? bundledTarget() : loadTarget(safePath(path));
}

function parseAspects(values: Values): Aspect[] {
  return (values.aspect ?? ["hostile"]).map((name) => {
    const aspect = ASPECTS.find((known) => known === name);
    if (!aspect) throw new Error(`--aspect must be one of ${ASPECTS.join(", ")}, got "${name}"`);
    return aspect;
  });
}

function survey(values: Values): number {
  const out = safePath(need(values, "out"));
  const spec = safePath(need(values, "spec"));
  const roles = safePath(need(values, "roles"));
  const db = safePath(values.db ?? join(out, "crosscheck.db"));
  const aspects = parseAspects(values);
  const viewOnly = values["view-only"] === true || aspects.includes("view-only");
  mkdirSync(out, { recursive: true });
  const exMember = values["ex-member"] === true || aspects.includes("ex-member");
  const policy = surveyFiles(spec, roles, { viewOnly, exMember });
  const sha = writePolicy(policy, join(out, "policy.json"));
  const ledger = openLedger(db);
  const queue = openUnitQueue(db);
  try {
    const counts = queueUnits({ policy, ledger, queue, aspects, ...(values.only ? { only: values.only } : {}) });
    console.log(`policy: ${join(out, "policy.json")}`);
    console.log(`policy sha256: ${sha}`);
    console.log(`db: ${db}`);
    console.log(`units: ${counts.queued} queued, ${counts.deduped} already queued, ${counts.escalated} escalated`);
    if (counts.skipped !== undefined) console.log(`skipped by --only: ${counts.skipped}`);
  } finally {
    queue.close?.();
    ledger.close();
  }
  return 0;
}

/** Real spawn: the worktree is the `--cd` the ladder passes, so each call gets its own sandbox. */
const spawnSandboxed: SpawnTirion = (args, env) => {
  const cd = args[args.indexOf("--cd") + 1];
  if (!cd) throw new Error("ladder passed no --cd");
  return createSandboxedSpawn({ worktree: cd })(args, env);
};

/** A live run prints each event as it is ledgered; a stub run stays quiet. */
function openRunLedger(db: string, stub: boolean): Ledger {
  if (stub) return openLedger(db);
  const printer = createTimelinePrinter((line) => console.log(line));
  const ledger = openLedger(db, (event) => printer.print(event));
  // A resumed run's PRs were opened by an earlier process.
  for (const { event } of ledger.list({ type: "PR_OPENED" })) printer.remember(event);
  return ledger;
}

/** Announces long waits of a live run; `stop` ends the timer. */
function startHeartbeat(): { heartbeat: Heartbeat; stop: () => void } {
  const heartbeat = createHeartbeat({ log: (line) => console.log(line), now: () => Date.now() });
  const timer = setInterval(() => heartbeat.beat(), 15_000);
  timer.unref();
  return { heartbeat, stop: () => clearInterval(timer) };
}

async function run(values: Values): Promise<number> {
  const db = safePath(need(values, "db"));
  const policyPath = safePath(need(values, "policy"));
  const stub = values["stub-tirion"] === true;
  const maxUnits = parseMaxUnits(values);
  const stopAt = values["stop-at"] !== undefined ? Date.parse(values["stop-at"]) : undefined;
  if (stopAt !== undefined && Number.isNaN(stopAt)) throw new Error("--stop-at is not a valid time");
  const seedSonarRed = values["seed-sonar-red"] === true;
  if (seedSonarRed && stub) throw new Error("--seed-sonar-red needs a live run: the stub gate never goes red");
  const soak = parseSoak(values);
  const tiers = values.tiers === undefined ? undefined : parseTiers(values.tiers);
  const escalate = values["no-escalate"] !== true;
  const target = readTarget(values.target);
  // Before anything is opened or recorded: no run starts without Tirion's guard.
  const hooksConfig = writeGuardHooks(dirname(db));

  const ledger = openRunLedger(db, stub);
  const state = openState(db);
  const queue = openUnitQueue(db);
  const waits = stub ? undefined : startHeartbeat();
  try {
    const now = (): number => Date.now();
    const nowDate = (): Date => new Date();
    const stubDelay = Number(process.env["CROSSCHECK_STUB_DELAY_MS"] ?? 200);
    const ladder = createLadder({
      ledger,
      state,
      spawnTirion: stub ? createStubSpawn(stubDelay) : spawnSandboxed,
      hooksConfig,
      ...(tiers ? { tiers } : {}),
    });

    let deps;
    if (stub) {
      deps = {
        reviewer: createStubReviewer(),
        prober: createStubProber(ledger),
        patcher: createStubPatcher({
          resultDir: join(dirname(db), "stub-results"),
          cwd: dirname(db),
          testRunner: createStubTestRunner(ledger),
        }),
        gate: createStubGate(ledger),
        integrator: createStubIntegrator(state, ledger),
      };
    } else {
      const repo = safePath(values.repo ?? DEFAULT_REPO_DIR);
      const adminUser = process.env["UMAMI_ADMIN_USER"];
      const adminPassword = process.env["UMAMI_ADMIN_PASSWORD"];
      if (!adminUser || !adminPassword) throw new Error("set UMAMI_ADMIN_USER and UMAMI_ADMIN_PASSWORD");
      // Before anything can be pushed: the allowed repository really is a fork of the configured upstream.
      await assertForkOfUpstream(target, execReal, repo);
      const gh = createGhClient({ repo: target.fork, exec: execReal, cwd: repo, target });
      const umamiUrl = values["umami-url"] ?? "http://localhost:3100";
      const client = createFetchClient(umamiUrl);
      const resetCmd = process.env["CROSSCHECK_RESET_CMD"];
      const spec = values.spec === undefined ? undefined : readSpec(values.spec);
      const overrides = values.spec === undefined ? {} : loadOverrides(safePath(values.spec));
      deps = {
        // A live run without a reviewer key stops here: nothing may merge unreviewed.
        reviewer: createReviewerFromEnv(process.env),
        prober: createCrewProber({
          client,
          ledger,
          seed: async ({ viewOnly, exMember }) => {
            const seeded = await seedIdentities(client, { adminUser, adminPassword, viewOnly, exMember });
            return spec ? seedChildren(client, seeded, spec, { overrides }) : seeded;
          },
          ...(spec ? { spec, overrides } : {}),
          ...(resetCmd
            ? {
                resetDb: async () => {
                  const res = await execReal("sh", ["-c", resetCmd], { cwd: repo });
                  if (res.code !== 0) throw new Error(`reset command failed: ${res.stderr.trim()}`);
                },
              }
            : {}),
        }),
        patcher: createCrewPatcher({
          repoDir: repo,
          exec: execReal,
          lockedPaths: values.lock ?? [],
          timeoutSec: 1800,
          ledger,
          baseRef: `origin/${target.baseBranch}`,
          testRunner: createCrewTestRunner({
            exec: execReal,
            baseUrl: umamiUrl,
            state,
            ledger,
            ...(soak !== undefined ? { soak } : {}),
          }),
          escalate,
        }),
        gate: createCrewGate({
          sonar: createSonarClient(undefined, fetch, process.env["SONAR_TOKEN"]),
          projectKey: values["sonar-project"] ?? target.sonarProject,
          ledger,
          now: nowDate,
          sleep: (ms) => sleep(ms),
          gh,
        }),
        integrator: createCrewIntegrator({ gh, ledger, base: target.baseBranch }),
      };
    }

    const result = await runCrew({
      dbPath: db,
      policyPath,
      policySha: need(values, "policy-sha"),
      queue,
      ledger,
      ladder,
      now,
      ...deps,
      mode: stub ? "stub" : "live",
      target,
      ...(tiers ? { tiers } : {}),
      escalate,
      ...(stub ? {} : { lessons: new LessonsMemory(join(dirname(db), "lessons")) }),
      ...(waits ? { heartbeat: waits.heartbeat } : {}),
      ...(maxUnits !== undefined ? { maxUnits } : {}),
      ...(stopAt !== undefined ? { stopAt } : {}),
      ...(seedSonarRed ? { seedSonarRed } : {}),
    });
    console.log(`run ${result.runId} finished: ${result.reason} ${JSON.stringify(result.counts)}`);
    return 0;
  } finally {
    waits?.stop();
    queue.close?.();
    state.close();
    ledger.close();
  }
}

/** Parsed apart from the other commands: it takes one positional argument. */
function exportSonarIssues(argv: string[]): number {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { out: { type: "string" }, spec: { type: "string" } },
    allowPositionals: true,
  });
  return runSonarExport({ paths: positionals, out: values.out, spec: values.spec, log: (text) => console.log(text) });
}

/** Parsed apart from the other commands: here `--json` is a switch, not a file. */
function doctor(argv: string[]): Promise<number> {
  const { values } = parseArgs({
    args: argv,
    options: {
      repo: { type: "string" },
      "umami-url": { type: "string" },
      target: { type: "string" },
      json: { type: "boolean" },
    },
    allowPositionals: false,
  });
  const umamiUrl = values["umami-url"];
  const target = readTarget(values.target);
  return runDoctorCommand(
    {
      exec: execReal,
      fetch,
      env: process.env,
      fs: realDoctorFs,
      nodeVersion: process.versions.node,
      installDir: INSTALL_DIR,
      repo: safePath(values.repo ?? DEFAULT_REPO_DIR),
      target,
      ...(umamiUrl !== undefined ? { umamiUrl } : {}),
    },
    { json: values.json === true, log: (text) => console.log(text) },
  );
}

async function probe(values: Values): Promise<number> {
  const umamiUrl = need(values, "umami-url");
  assertLocalUrl(umamiUrl);
  const specPath = safePath(need(values, "spec"));
  const spec = readSpec(specPath);
  const limitRaw = values["limit"];
  const limit = limitRaw === undefined ? undefined : Number(limitRaw);
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
    throw new Error("--limit must be a positive integer");
  }
  const jsonPath = values.json === undefined ? undefined : safePath(values.json);
  const ledger = openLedger(":memory:");
  try {
    await runProbeCommand({
      policyPath: safePath(need(values, "policy")),
      policySha: need(values, "policy-sha"),
      spec,
      overrides: loadOverrides(specPath),
      umamiUrl,
      adminUser: values["admin-user"] ?? "admin",
      adminPassword: process.env["CROSSCHECK_ADMIN_PASSWORD"] ?? "umami",
      ...(limit !== undefined ? { limit } : {}),
      ...(values.rule !== undefined ? { rules: values.rule } : {}),
      ...(jsonPath !== undefined ? { jsonPath } : {}),
      client: createFetchClient(umamiUrl),
      ledger,
      log: (line) => console.log(line),
    });
    return 0;
  } finally {
    ledger.close();
  }
}

function evaluate(values: Values): Promise<number> {
  const path = (name: "policy" | "json" | "md"): string | undefined =>
    values[name] === undefined ? undefined : safePath(need(values, name));
  const policyPath = path("policy");
  const jsonPath = path("json");
  const mdPath = path("md");
  if (values.workflow === true) {
    if (policyPath !== undefined) throw new Error("--workflow cannot be combined with --policy");
    return runWorkflowEvalCommand({
      ...(jsonPath !== undefined ? { jsonPath } : {}),
      ...(mdPath !== undefined ? { mdPath } : {}),
      log: (text) => console.log(text),
    });
  }
  return runEvalCommand({
    ...(policyPath !== undefined ? { policyPath } : {}),
    ...(jsonPath !== undefined ? { jsonPath } : {}),
    ...(mdPath !== undefined ? { mdPath } : {}),
    log: (text) => console.log(text),
  });
}

function existingPath(raw: string, what: string): string {
  const path = safePath(raw);
  if (!existsSync(path)) throw new Error(`no such ${what}: ${path}`);
  return path;
}

function logCommand(values: Values): number {
  if ((values.db === undefined) === (values.ledger === undefined)) {
    throw new Error("log needs exactly one of --db or --ledger");
  }
  const rows =
    values.ledger === undefined
      ? readLedgerRows(existingPath(need(values, "db"), "db"))
      : readLedgerJsonl(existingPath(need(values, "ledger"), "ledger file"));
  for (const line of renderTimeline(toEntries(rows).map((entry) => entry.event))) console.log(line);
  console.log(`${rows.length} entries`);
  console.log(`head hash: ${rows.at(-1)?.hash ?? GENESIS_HASH}`);
  return 0;
}

function verify(values: Values): number {
  if ((values.db === undefined) === (values.ledger === undefined)) {
    throw new Error("verify needs exactly one of --db or --ledger");
  }
  const result =
    values.ledger === undefined
      ? verifyRun(existingPath(need(values, "db"), "db"))
      : verifyExport(existingPath(need(values, "ledger"), "ledger file"));
  console.log(JSON.stringify(result, null, 2));
  return result.ok ? 0 : 1;
}

function exportCommand(values: Values): number {
  const db = existingPath(need(values, "db"), "db");
  const out = safePath(need(values, "out"));
  if (isSameFile(out, db)) throw new Error("--out must not be the ledger database");
  const { count, head } = exportLedger(db, out);
  console.log(`exported ${count} entries to ${out}`);
  console.log(`head hash: ${head}`);
  return 0;
}

function exited(child: ChildProcess): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
  return new Promise((res) => child.once("exit", (code, signal) => res({ code, signal })));
}

async function drill(values: Values): Promise<number> {
  const db = safePath(need(values, "db"));
  const entry = process.argv[1];
  if (!entry) throw new Error("cannot find the cli entry point");
  const childArgs = [
    ...process.execArgv,
    ...buildDrillArgs({
      cliPath: entry,
      db,
      policy: need(values, "policy"),
      sha: need(values, "policy-sha"),
      maxUnits: parseMaxUnits(values),
    }),
  ];
  const start = (): ChildProcess => spawn(process.execPath, childArgs, { stdio: "inherit" });

  const before = ledgerLength(db);
  console.log("drill: starting run 1");
  const first = start();
  const firstExit = exited(first);
  const deadline = Date.now() + 120_000;
  while (!agentAtWork(db, before)) {
    if (Date.now() > deadline || first.exitCode !== null) {
      first.kill("SIGKILL");
      console.error("drill: run 1 never started an agent session (is the queue empty?)");
      await firstExit;
      return 1;
    }
    await sleep(50);
  }
  first.kill("SIGKILL");
  const killed = await firstExit;
  console.log(`drill: sent SIGKILL to run 1 mid-unit (exit signal ${killed.signal ?? "none"})`);
  const snapshot = await snapshotKill(db);

  console.log("drill: starting run 2");
  const second = await exited(start());
  console.log(`drill: run 2 exited with code ${second.code}`);

  const verdict = verifyRun(db);
  console.log(JSON.stringify(verdict, null, 2));
  const resume = checkResume(db, snapshot);
  for (const line of resume.lines) console.log(`drill: ${line}`);
  const ok = verdict.ok && second.code === 0 && resume.ok;
  console.log(ok ? "drill: PASS (no lost work, no duplicate PR or merge)" : "drill: FAIL");
  return ok ? 0 : 1;
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined || command === "--help" || command === "-h") {
    console.log(USAGE);
    return command === undefined ? 1 : 0;
  }
  if (command === "doctor") return doctor(rest);
  if (command === "export-sonar-issues") return exportSonarIssues(rest);
  const { values } = parse(rest);
  switch (command) {
    case "survey":
      return survey(values);
    case "run":
      return run(values);
    case "drill":
      return drill(values);
    case "probe":
      return probe(values);
    case "eval":
      return evaluate(values);
    case "verify":
      return verify(values);
    case "log":
      return logCommand(values);
    case "export":
      return exportCommand(values);
    case "report": {
      const db = safePath(need(values, "db"));
      if (!existsSync(db)) throw new Error(`no such db: ${db}`);
      const html = values.html === undefined ? undefined : safePath(values.html);
      if (html === db) throw new Error("--html must not be the ledger database");
      const target = readTarget(values.target);
      process.stdout.write(renderMorningReport(db));
      if (html !== undefined) {
        mkdirSync(dirname(html), { recursive: true });
        writeFileSync(html, renderHtmlReport(db, target));
      }
      return 0;
    }
    default:
      console.error(`unknown command: ${command}\n${USAGE}`);
      return 2;
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  },
);
