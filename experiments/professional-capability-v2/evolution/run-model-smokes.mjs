import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const experiment = resolve(root, "..");
const consumer = join(root, "consumer");
const preflight = JSON.parse(await readFile(join(root, "model-probe/result.json"), "utf8"));
assert.equal(preflight.exit_code, 0);
assert.equal(preflight.model_requested, "gpt-6.2-sol");
const runs = [];
const taskCodexDirectory = process.env.CODEX_HOME ?? join(process.env.HOME, ".codex");

async function observed(threadId) {
  const paths = execFileSync("rg", ["--files", join(taskCodexDirectory, "sessions")], { encoding: "utf8" }).split("\n");
  const file = paths.find(path => path.endsWith(`${threadId}.jsonl`));
  if (!file) return { verified: false, reason: "Matching session metadata was not found" };
  const entries = (await readFile(file, "utf8")).split("\n").filter(Boolean).map(line => JSON.parse(line));
  return { verified: true, source: "matching Codex session turn_context metadata only", turnContexts: entries.filter(e => e.type === "turn_context").map(e => ({ model: e.payload.model, effort: e.payload.effort, approvalPolicy: e.payload.approval_policy, sandbox: e.payload.sandbox_policy?.type })), exactProviderSnapshotVersion: null };
}
for (const group of ["original", "skill", "loom"]) {
  const runDirectory = join(root, "runs", group);
  const workspace = join(runDirectory, "work");
  const logs = join(runDirectory, "logs");
  await mkdir(workspace, { recursive: true });
  await mkdir(logs, { recursive: true });
  assert.equal((await readdir(workspace)).length, 0, "Use a fresh smoke workspace");
  const input = { caseId: "A", workspace, logs, model: "gpt-6.2-sol", effort: "xhigh", gitCommits: false, smoke: true };
  const inputFile = join(runDirectory, "input.json");
  await writeFile(inputFile, JSON.stringify(input, null, 2));
  const packageDirectory = join(consumer, "node_modules", `@professional-v2/parallel-agent-engineering-${group}`);
  const packageJson = JSON.parse(await readFile(join(packageDirectory, "package.json"), "utf8"));
  assert.equal(packageJson.version, "1.0.1");
  const args = group === "loom"
    ? [join(experiment, "harness/kernel-driver.mjs"), "start", "--built", packageDirectory, "--work-dir", workspace, "--data-dir", join(runDirectory, "kernel-data"), "--input-file", inputFile, "--env", "HOME", "--kernel-module", join(consumer, "node_modules/@intloom/kernel/dist/index.js"), ...(process.env.CODEX_HOME ? ["--env", "CODEX_HOME"] : [])]
    : [join(packageDirectory, group === "original" ? "bin/run.mjs" : "scripts/run.mjs"), "--input", inputFile];
  const started = Date.now();
  const child = spawn(process.execPath, args, { cwd: consumer, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "", stderr = "";
  child.stdout.on("data", bytes => { stdout += bytes; });
  child.stderr.on("data", bytes => { stderr += bytes; });
  const exitCode = await new Promise((resolveExit, reject) => { child.once("error", reject); child.once("close", resolveExit); });
  await writeFile(join(runDirectory, "launcher.stdout"), stdout);
  await writeFile(join(runDirectory, "launcher.stderr"), stderr);
  let marker, markerVerified = false, markerError;
  try {
    marker = JSON.parse(await readFile(join(workspace, "smoke-marker.json"), "utf8"));
    assert.deepEqual(marker, { ready: true });
    markerVerified = true;
  } catch (error) { markerError = error.message; }
  const agents = [];
  for (const filename of (await readdir(logs)).filter(name => name.endsWith(".meta.json"))) {
    const meta = JSON.parse(await readFile(join(logs, filename), "utf8"));
    agents.push({ ...meta, observedConfiguration: await observed(meta.thread_id) });
  }
  const passed = exitCode === 0 && markerVerified && agents.length === 1 && agents.every(a => a.exit_code === 0 && a.completed_turns > 0 && a.observedConfiguration.verified && a.observedConfiguration.turnContexts.every(t => t.model === "gpt-6.2-sol" && t.effort === "xhigh"));
  const result = { group, package: packageJson.name, version: packageJson.version, executionType: "real_model_upgrade_smoke", modelRequested: "gpt-6.2-sol", reasoningEffortRequested: "xhigh", exactProviderSnapshotVersion: null, startedAt: new Date(started).toISOString(), durationMs: Date.now() - started, exitCode, marker, markerVerified, ...(markerError ? { markerError } : {}), agents, passed, input, launcher: { executable: process.execPath, args }, professionalRuleEffectVerified: false };
  if (group === "loom") result.kernel = JSON.parse(await readFile(join(workspace, ".v2-kernel.json"), "utf8"));
  await writeFile(join(runDirectory, "result.json"), JSON.stringify(result, null, 2));
  runs.push(result);
  console.log(JSON.stringify({ group, passed, durationMs: result.durationMs, agents: agents.length, usage: agents[0]?.usage }));
}
const summary = { recordedAt: new Date().toISOString(), runs, completedSessions: runs.reduce((n, r) => n + r.agents.filter(a => a.completed_turns > 0).length, 0), allPassed: runs.every(r => r.passed), professionalQualityComparison: "not performed", modelRequests: null, limitations: ["Smoke only validates installed package transport and configured model execution", "Changed integrator professional rule is packaged but not exercised by smoke", "Original/Skill public schema preservation is interface/hash/help evidence, not a typed schema they do not expose", "No provider snapshot-version or billed-cost evidence"] };
await writeFile(join(root, "model-smoke-results.json"), JSON.stringify(summary, null, 2));
if (!summary.allPassed) process.exitCode = 1;
