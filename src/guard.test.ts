import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GUARD_SCRIPT, guardScriptPath, INSTALL_DIR, shellQuote, writeGuardHooks } from "./guard.js";
import { createLadder } from "./ladder.js";
import { openLedger } from "./ledger.js";
import { execReal } from "./patcher.js";
import { openState } from "./state.js";

// Real disk and process I/O: a loaded machine can push one test past the 5 s default.
vi.setConfig({ testTimeout: 30_000 });

interface HooksDocument {
  hooks: { PreToolUse: { matcher: string; hooks: { type: string; command: string }[] }[] };
}

const read = (path: string): HooksDocument => JSON.parse(readFileSync(path, "utf8")) as HooksDocument;
const commandOf = (path: string): string => read(path).hooks.PreToolUse[0]?.hooks[0]?.command ?? "";

describe("Tirion guard hooks", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "cc guard '$x-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** An install directory holding a copy of the real guard. */
  function install(): string {
    const root = join(dir, "in stall");
    mkdirSync(join(root, ".tirion"), { recursive: true });
    copyFileSync(guardScriptPath(), join(root, GUARD_SCRIPT));
    chmodSync(join(root, GUARD_SCRIPT), 0o755);
    return root;
  }

  it("writes a hooks file naming the guard absolutely, quoted for the shell", async () => {
    const root = install();
    const path = writeGuardHooks(join(dir, "out"), root);
    expect(isAbsolute(path)).toBe(true);
    expect(commandOf(path)).toBe(shellQuote(join(root, GUARD_SCRIPT)));
    expect(read(path).hooks.PreToolUse[0]?.matcher).toBe("Edit|Write|MultiEdit|Bash");

    // As Tirion runs it: through `sh -c`, from a directory without any `.tirion/`.
    const exit = async (payload: string): Promise<number> =>
      (await execReal("sh", ["-c", `printf %s "$1" | ${commandOf(path)}`, "sh", payload], { cwd: dir })).code;
    expect(await exit('{"tool_input":{"command":"gh pr create -R umami-software/umami"}}')).toBe(2);
    expect(await exit('{"tool_name":"Bash","tool_input":{"command":"ls"}}')).toBe(0);
  });

  it("resolves the guard of this checkout by default", () => {
    expect(existsSync(join(INSTALL_DIR, "package.json"))).toBe(true);
    expect(commandOf(writeGuardHooks(dir))).toBe(shellQuote(guardScriptPath()));
  });

  it("gives Tirion's spawn args an existing, absolute --hooks-config", async () => {
    const ledger = openLedger(join(dir, "l.db"));
    const state = openState(join(dir, "l.db"));
    let args: string[] = [];
    try {
      const ladder = createLadder({
        ledger,
        state,
        hooksConfig: writeGuardHooks(dir),
        spawnTirion: async (given) => {
          args = given;
          return { code: 0, stderr: "", resultFile: "" };
        },
      });
      await ladder.run({ unitId: "u", prompt: "p", cwd: dir, timeoutSec: 1, resultDir: dir });
    } finally {
      state.close();
      ledger.close();
    }
    const path = args[args.indexOf("--hooks-config") + 1] ?? "";
    expect(args).toContain("--hooks-config");
    expect(isAbsolute(path)).toBe(true);
    expect(existsSync(path)).toBe(true);
  });

  it("refuses a missing, non-executable or non-file guard", () => {
    const refusal = "refusing to run: the Tirion PreToolUse guard is missing or not executable";
    expect(() => writeGuardHooks(dir, join(dir, "nowhere"))).toThrow(refusal);
    const root = install();
    chmodSync(join(root, GUARD_SCRIPT), 0o644);
    expect(() => writeGuardHooks(dir, root)).toThrow(refusal);
    rmSync(join(root, GUARD_SCRIPT));
    mkdirSync(join(root, GUARD_SCRIPT));
    expect(() => writeGuardHooks(dir, root)).toThrow(refusal);
    expect(existsSync(join(dir, "crosscheck-hooks.json"))).toBe(false);
  });
});
