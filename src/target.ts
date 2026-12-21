/*
 * The repository CrossCheck works on, read from a JSON target file. The file is a trust boundary: it names
 * the only repository that may be pushed to and the text that goes into prompts, so it is checked strictly.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Refused whatever a target file says. The PreToolUse guard script hard-codes it too. */
export const PROTECTED_UPSTREAM = "umami-software/umami";

/** Resolved against this install, not the cwd: `run` may be started from the fork checkout. */
export const DEFAULT_TARGET_FILE = fileURLToPath(new URL("../fixtures/umami/target.json", import.meta.url));

const FACT_KEYS = [
  "stack",
  "apiTests",
  "identities",
  "denied",
  "policyRoles",
  /** For a fix: the Sonar gate wants coverage on new source lines. */
  "routeTestRule",
  /** For a red coverage condition: the changed file need not be a route. */
  "coverageRule",
] as const;

const TARGET_KEYS = ["name", "fork", "upstream", "baseBranch", "sonarProject", "prompt"] as const;

/** The sentences of a prompt that are specific to the target, one line each. */
export type PromptFacts = Record<(typeof FACT_KEYS)[number], string>;

export interface Target {
  /** The application's name, as prompts call it. */
  name: string;
  /** `owner/name` of the only repository CrossCheck may push to or open PRs against. */
  fork: string;
  /** `owner/name` the fork was made from; always refused. */
  upstream: string;
  baseBranch: string;
  /** PRs go to the fork, so this is the fork's SonarQube project. */
  sonarProject: string;
  prompt: PromptFacts;
}

const REPO = /^[A-Za-z0-9][A-Za-z0-9_-]*\/[A-Za-z0-9._-]+$/;
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const SONAR_PROJECT = /^[A-Za-z0-9._:-]+$/;

/** A branch name that is safe as a `git` and `gh` argument. */
export const isSafeBranchName = (branch: string): boolean => BRANCH.test(branch) && !branch.includes("..");

const isRepo = (repo: string): boolean => REPO.test(repo) && !/(?:\/\.{1,2}|\.git)$/i.test(repo);

/** Whether a git remote URL names `repo`: the whole `owner/name`, not a prefix or a substring of it. */
export function isRemoteOf(url: string, repo: string): boolean {
  const path = url.trim().toLowerCase().replace(/\/$/, "").replace(/\.git$/, "");
  const want = repo.toLowerCase();
  return path.endsWith(`/${want}`) || path.endsWith(`:${want}`);
}

function fields(value: unknown, what: string, known: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error(`${what} must be an object`);
  const extra = Object.keys(value).find((key) => !known.includes(key));
  if (extra !== undefined) throw new Error(`${what} has an unknown field "${extra}"`);
  return value as Record<string, unknown>;
}

function text(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string" || value.trim() === "" || /[\r\n]/.test(value)) {
    throw new Error(`"${key}" must be a non-empty single-line string`);
  }
  return value;
}

function checked(record: Record<string, unknown>, key: string, valid: (value: string) => boolean, shape: string): string {
  const value = text(record, key);
  if (!valid(value)) throw new Error(`"${key}" must be ${shape}, got "${value}"`);
  return value;
}

export function parseTarget(value: unknown): Target {
  const record = fields(value, "the target", TARGET_KEYS);
  const facts = fields(record["prompt"], '"prompt"', FACT_KEYS);
  const fork = checked(record, "fork", isRepo, "owner/name");
  const upstream = checked(record, "upstream", isRepo, "owner/name");
  const lower = fork.toLowerCase();
  if (lower === upstream.toLowerCase()) throw new Error('"fork" must differ from "upstream"');
  if (lower === PROTECTED_UPSTREAM) throw new Error(`"fork" must not be ${PROTECTED_UPSTREAM}`);
  return {
    name: text(record, "name"),
    fork,
    upstream,
    baseBranch: checked(
      record,
      "baseBranch",
      (branch) => isSafeBranchName(branch) && !branch.includes("//") && !/(?:[/.]|\.lock)$/.test(branch),
      "a safe branch name",
    ),
    sonarProject: checked(record, "sonarProject", (key) => SONAR_PROJECT.test(key), "a SonarQube project key"),
    prompt: Object.fromEntries(FACT_KEYS.map((key) => [key, text(facts, key)])) as PromptFacts,
  };
}

/** Throws, naming the file, unless it holds a valid target. */
export function loadTarget(path: string): Target {
  try {
    return parseTarget(JSON.parse(readFileSync(path, "utf8")));
  } catch (err) {
    throw new Error(`invalid target file ${path}: ${(err as Error).message}`, { cause: err });
  }
}

let bundled: Target | undefined;

/** The bundled target, used wherever none is given. */
export const bundledTarget = (): Target => (bundled ??= loadTarget(DEFAULT_TARGET_FILE));
