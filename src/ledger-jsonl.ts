import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { canonicalJson, checkChain, readLedgerRows, toEntries, type LedgerEntry, type LedgerRow } from "./ledger.js";

// Fatal, so a byte that is not UTF-8 fails instead of turning into U+FFFD and slipping past the check.
const UTF8 = new TextDecoder("utf-8", { fatal: true });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The one line form: fixed field order, the event in canonical JSON. Export writes it and verify demands it. */
function formatLine(entry: LedgerEntry): string {
  return `{"seq":${entry.seq},"prev_hash":${JSON.stringify(entry.prev_hash)},"hash":${JSON.stringify(entry.hash)},"event":${canonicalJson(entry.event)}}`;
}

/** Writes every entry in seq order, one per line. Refuses an empty ledger or a broken chain. */
export function exportLedger(dbPath: string, outPath: string): { count: number; head: string } {
  const rows = readLedgerRows(dbPath);
  const chain = checkChain(rows);
  if (!chain.ok) {
    throw new Error(`refusing to export: the hash chain is broken at seq ${chain.brokenAt} (${chain.reason})`);
  }
  const last = rows.at(-1);
  if (last === undefined) throw new Error("refusing to export: the ledger has no entries");
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, toEntries(rows).map((entry) => `${formatLine(entry)}\n`).join(""));
  return { count: rows.length, head: last.hash };
}

function parseLine(line: string, lineNo: number): LedgerRow {
  const bad = (why: string): Error => new Error(`line ${lineNo}: ${why}`);
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    throw bad("not valid JSON");
  }
  if (!isRecord(value)) throw bad("not a JSON object");
  const checks: [string, boolean][] = [
    ["seq", Number.isSafeInteger(value["seq"])],
    ["prev_hash", typeof value["prev_hash"] === "string"],
    ["hash", typeof value["hash"] === "string"],
    ["event", isRecord(value["event"]) && typeof value["event"]["type"] === "string"],
  ];
  for (const [name, ok] of checks) {
    if (!ok) throw bad(`missing or invalid "${name}"`);
  }
  const entry = value as unknown as LedgerEntry;
  // Any byte change that still parses (spacing, escapes, a repeated key) must fail, not just a changed value.
  if (formatLine(entry) !== line) throw bad("not the exact form `crosscheck export` writes; a byte was changed");
  return { seq: entry.seq, prev_hash: entry.prev_hash, hash: entry.hash, event: canonicalJson(entry.event) };
}

/** Reads an exported ledger back into rows. Throws, naming the line, on anything that is not an exact export. */
export function readLedgerJsonl(path: string): LedgerRow[] {
  let text: string;
  try {
    text = UTF8.decode(readFileSync(path));
  } catch (err) {
    throw err instanceof TypeError ? new Error(`${path} is not valid UTF-8`) : err;
  }
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  if (lines.length === 0) throw new Error(`${path} is empty: a ledger has at least one entry`);
  // A CRLF checkout (git autocrlf) is still the same file.
  return lines.map((line, i) => parseLine(line.replace(/\r$/, ""), i + 1));
}
