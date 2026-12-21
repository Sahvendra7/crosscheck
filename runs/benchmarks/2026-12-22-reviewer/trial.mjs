// Reads real merged fork PRs through the real Reviewer. Read-only: nothing is posted or merged.
import { execFileSync } from "node:child_process"; import { readFileSync } from "node:fs";
import { defineTool, toolStep, createOmega, defineWorkflow, inputStep, outputStep, agentStep, workflowEdge } from "@future-agi/omega-core";
import { createReviewerFromEnv, reviewerAgent, buildReviewPrompt, parseVerdict } from "../../../dist/reviewer.js";
const led = readFileSync(process.argv[2], "utf8").trim().split("\n").map((l) => JSON.parse(l)).map((r) => typeof r.event === "string" ? JSON.parse(r.event) : r.event);
const pol = JSON.parse(readFileSync(process.argv[3])); const env = Object.fromEntries(Object.entries(process.env));
const { provider, model } = createReviewerFromEnv(env); const app = createOmega({ providers: [provider], agents: [reviewerAgent] });
const facts = (({ identities, policyRoles }) => ({ identities, policyRoles }))(JSON.parse(readFileSync(new URL("../../../fixtures/umami/target.json", import.meta.url))).prompt);

const wfFor = (prompt) => { const t = defineTool({ name: "t", description: "t", inputSchema: { type: "object", additionalProperties: true }, execute: async () => ({ prompt }) });
 return defineWorkflow({ name: "x", steps: [inputStep("input"), toolStep("review_input", t), agentStep("rev", reviewerAgent, { inputFrom: "nodes.review_input.content.prompt" }), outputStep("output")], edges: [workflowEdge("input", "review_input"), workflowEdge("review_input", "rev"), workflowEdge("rev", "output")] }); };
const git = (...a) => execFileSync("git", ["-C", process.argv[4], ...a], { encoding: "utf8", maxBuffer: 1e8 });
const merged = led.filter((e) => e.type === "PR_OPENED"); const pick = merged.filter((_, i) => i % Math.ceil(merged.length / 9) === 0).slice(0, 9);
const one = async (pr, mutate, label) => {
  const rule = pol.rules.find((r) => pr.unitId.endsWith(r.id)); const run = led.findLast((e) => e.type === "TEST_RUN" && e.unitId === pr.unitId);
  const gate = led.findLast((e) => e.type === "GATE_VERDICT" && e.unitId === pr.unitId);
  const m = git("log", "origin/master", "--fixed-strings", "--grep", `(#${pr.number})`, "--format=%H%x09%s").split("\n").find((l) => l.includes("\tcrosscheck("))?.split("\t")[0];
  if (!m || !rule) return console.log(label, pr.number, "no commit/rule");
  let diff = git("diff", `${m}^1`, m); if (mutate) { const w = mutate(diff); if (w === diff) return console.log(label, "#" + pr.number, "mutation did not apply"); diff = w; }
  const t = Date.now();
  const out = await app.runWorkflow(wfFor(buildReviewPrompt({ rule, kind: "test", aspect: "hostile", facts, before: "hostile: HTTP 401 (expected deny, pass)", after: "not needed for a test unit", testRun: run, receipt: { ...gate, conditions: gate?.conditions ?? [] }, diff })), {});
  const text = out.steps.find((s) => s.nodeId === "rev")?.output?.content ?? out.output; const v = parseVerdict(typeof text === "string" ? text : JSON.stringify(text));
  console.log(label, "#" + pr.number, rule.id, out.status, `${Date.now() - t}ms`, model, JSON.stringify(v ?? { raw: String(JSON.stringify(text)).slice(0, 300), err: out.steps.map((s) => s.error).filter(Boolean) }));
};
const weak = (d) => d.replace(/(expect\((?:\w*(?:hostile|viewer|denied|outsider|stranger)\w*)[^\n]*?\)\.)to(?:Be|Equal)\(40[134]\)/gi, "$1toBeGreaterThan(0)");
const swapId = (d) => d.replace(/= await viewer\./g, "= await admin.");
const jobs = pick.flatMap((p, i) => [[p, undefined, "real"], [p, i % 2 ? weak : swapId, i % 2 ? "weak-assert" : "wrong-identity"]]);
for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map((j) => one(...j)));
