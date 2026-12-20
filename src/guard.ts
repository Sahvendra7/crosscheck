import { accessSync, constants, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The CrossCheck checkout or package: the parent of `src/` (and of the built `dist/`). */
export const INSTALL_DIR = fileURLToPath(new URL("..", import.meta.url));

export const HOOKS_FILE = ".tirion/hooks.json";
export const GUARD_SCRIPT = ".tirion/pre-tool-guard.sh";
export const HOOKS_CONFIG_NAME = "crosscheck-hooks.json";

export const guardScriptPath = (installDir: string = INSTALL_DIR): string => resolve(installDir, GUARD_SCRIPT);

/** One POSIX shell word: the path may hold spaces, quotes or `$`. */
export const shellQuote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`;

/** Throws unless the guard script is an executable file. */
function assertGuard(script: string): void {
  try {
    if (!statSync(script).isFile()) throw new Error("not a file");
    accessSync(script, constants.X_OK);
  } catch {
    throw new Error(`refusing to run: the Tirion PreToolUse guard is missing or not executable: ${script}`);
  }
}

/**
 * Writes the hooks document for Tirion's `--hooks-config` into `outDir` and returns its absolute path.
 * The unit worktrees have no `.tirion/`, so the command names CrossCheck's own guard absolutely.
 */
export function writeGuardHooks(outDir: string, installDir: string = INSTALL_DIR): string {
  const script = guardScriptPath(installDir);
  assertGuard(script);
  const config = {
    hooks: {
      PreToolUse: [
        {
          matcher: "Edit|Write|MultiEdit|Bash",
          hooks: [{ type: "command", command: shellQuote(script), timeout: 5 }],
        },
      ],
    },
  };
  const path = resolve(join(outDir, HOOKS_CONFIG_NAME));
  mkdirSync(resolve(outDir), { recursive: true });
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  return path;
}
