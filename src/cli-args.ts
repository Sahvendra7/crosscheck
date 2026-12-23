import { existsSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";

const isInside = (target: string, root: string): boolean =>
  target === root || target.startsWith(root.endsWith(sep) ? root : root + sep);

/**
 * Resolve a user-supplied path (relative ones against `base`). Throws unless the result is inside
 * `base` or inside `CROSSCHECK_ALLOWED_ROOT`. The check is lexical: symlinks are not followed.
 */
export function safePath(input: string, base = process.cwd()): string {
  if (input === "") throw new Error("path must not be empty");
  if (input.includes("\0")) throw new Error("path must not contain a NUL byte");
  const target = resolve(base, input);
  if (isInside(target, resolve(base))) return target;
  const extra = process.env["CROSSCHECK_ALLOWED_ROOT"];
  if (extra !== undefined && extra !== "" && isInside(target, resolve(extra))) return target;
  throw new Error(`path is outside the allowed roots (set CROSSCHECK_ALLOWED_ROOT to allow it): ${target}`);
}

/** The same file by inode, so a symlink or a differently cased name cannot make `--out` overwrite its input. */
export function isSameFile(a: string, b: string): boolean {
  if (a === b) return true;
  if (!existsSync(a) || !existsSync(b)) return false;
  const [sa, sb] = [statSync(a), statSync(b)];
  return sa.ino === sb.ino && sa.dev === sb.dev;
}

export interface DrillArgsInput {
  cliPath: string;
  db: string;
  policy: string;
  sha: string;
  maxUnits?: number | undefined;
}

/** Arguments for the drill's child `crosscheck run`, validated so no value can act as an option. */
export function buildDrillArgs({ cliPath, db, policy, sha, maxUnits }: DrillArgsInput): string[] {
  for (const [name, value] of Object.entries({ cliPath, db, policy, sha })) {
    if (value.startsWith("-")) throw new Error(`drill ${name} must not start with "-"`);
  }
  if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error("--policy-sha must be 64 lowercase hex characters");
  if (maxUnits !== undefined && (!Number.isInteger(maxUnits) || maxUnits < 1)) {
    throw new Error("--max-units must be a positive integer");
  }
  return [
    cliPath,
    "run",
    "--stub-tirion",
    "--db",
    safePath(db),
    "--policy",
    safePath(policy),
    "--policy-sha",
    sha,
    ...(maxUnits !== undefined ? ["--max-units", String(maxUnits)] : []),
  ];
}
