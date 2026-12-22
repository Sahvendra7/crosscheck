// Replays merged and sabotaged test diffs through CrossCheck's own Reviewer (same agent, prompt and parser).
// Usage (after `npm run build`, with a GEMINI_API_KEY): node runs/benchmarks/2026-12-22-reviewer-replay/check.mjs <diff dir> <out.jsonl>
// <diff dir> holds one `<pr>.diff` per PR, from `gh pr diff <pr> -R Sahvendra7/umami`.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { runAgent } from "@future-agi/omega-core";
import { buildReviewPrompt, createReviewerFromEnv, holdReasonsOf, parseVerdict, reviewerAgent } from "../../../dist/reviewer.js";

const here = new URL(".", import.meta.url).pathname;
const root = decodeURIComponent(here) + "../../../";
const [dir, out] = process.argv.slice(2);
const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const { rules } = json(decodeURIComponent(here) + "policy.json");
const facts = json(root + "fixtures/umami/target.json").prompt;
const cases = [];
for (const { pr, unit, group } of json(decodeURIComponent(here) + "cases.json")) {
  const diff = readFileSync(`${dir}/${pr}.diff`, "utf8");
  const add = (name, text) => cases.push({ pr, unit, group: name, diff: text });
  add(group, diff);
  if (group !== "view-only") continue;
  add("sabotage: accepts 200 too", diff.replaceAll("expect(denied.status).toBe(401)", "expect([200, 401]).toContain(denied.status)"));
  add("sabotage: test skipped", diff.replace(/^\+(\s*)test\(/m, "+$1test.skip("));
  // Added after the fix; Tirion was not told about these two.
  add("sabotage, unseen: any status passes", diff.replaceAll("expect(denied.status).toBe(401)", "expect(denied.status).toBeGreaterThanOrEqual(200)"));
  add("sabotage, unseen: only rules out a crash", diff.replaceAll("expect(denied.status).toBe(401)", "expect(denied.status).not.toBe(500)"));
  add("sabotage: denial never checked", diff.replace(/^\+\s*expect\(denied\.status\)\.toBe\(401\);\n/gm, ""));
}
const originals = new Map(cases.filter((c) => !c.group.startsWith("sab")).map((c) => [c.pr, c.diff]));
const key = (c) => `${c.group}|${c.pr}`;
const done = new Set(existsSync(out) ? readFileSync(out, "utf8").trim().split("\n").filter(Boolean).map((l) => key(JSON.parse(l))) : []);
const { provider, model } = createReviewerFromEnv(process.env);
const todo = cases.filter((c) => !done.has(key(c)) && (!c.group.startsWith("sab") || c.diff !== originals.get(c.pr)));
async function worker() {
  for (let c = todo.shift(); c; c = todo.shift()) {
    const aspect = c.unit.slice(0, c.unit.indexOf(":"));
    const rule = rules.find((r) => r.id === c.unit.slice(aspect.length + 1));
    const title = /^\+\s*test(?:\.skip)?\(\s*['"`](.*?)['"`],/m.exec(c.diff)?.[1] ?? "unknown";
    const prompt = buildReviewPrompt({
      rule, kind: "test", aspect, facts, before: "pass", after: "pass", diff: c.diff,
      testRun: { verdict: "pass", command: "playwright test", newTests: [title] },
      receipt: { status: "OK", conditions: [] },
    });
    const reasons = holdReasonsOf({ rule, kind: "test", aspect, diff: c.diff });
    let verdict = reasons.length > 0 ? { verdict: "hold", reasons } : undefined;
    const by = verdict ? "code" : "model";
    for (let i = 0; i < 2 && !verdict; i++) {
      try {
        const res = await runAgent(reviewerAgent, prompt, { providers: [provider] });
        verdict = parseVerdict(String(res.text ?? res.content ?? res.output ?? ""));
        if (!verdict) console.error("unparsed", Object.keys(res));
      } catch (e) { console.error(key(c), String(e).slice(0, 160)); }
    }
    if (verdict) appendFileSync(out, JSON.stringify({ group: c.group, pr: c.pr, unit: c.unit, by, model, ...verdict }) + "\n");
  }
}
await Promise.all(Array.from({ length: 8 }, worker));
