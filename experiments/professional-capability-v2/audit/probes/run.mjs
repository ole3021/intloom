import assert from "node:assert/strict";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { build } from "../../../../packages/compiler/dist/index.js";
import { startServer } from "../../../../packages/kernel/dist/index.js";

const root = fileURLToPath(new URL(".", import.meta.url));
try {
  await symlink(fileURLToPath(new URL("../../../../packages/compiler/node_modules", import.meta.url)), join(root, "package/node_modules"), "junction");
} catch (error) {
  if (error.code !== "EEXIST") throw error;
}
const runRoot = join(root, `runs-${Date.now()}`);
await mkdir(runRoot, { recursive: true });
const built = await build(join(root, "package"));
assert.equal(built.built, true, JSON.stringify(built));
const dataDir = join(runRoot, "kernel-data");
const workDir = join(runRoot, "work");
await mkdir(workDir);
const results = { executionType: "deterministic-framework-probe", modelCalls: 0, built, runs: [], checks: [] };

async function execute(input) {
  const kernel = await startServer({ dataDir });
  try {
    const { loom } = await kernel.loadLoom({ directory: built.outputDir });
    const { runId } = await kernel.startRun({ loom, input, workDir });
    const result = await kernel.waitRun(runId);
    const read = await kernel.getRunOutcome(runId);
    assert.equal(read.status, "ready");
    const outcome = read.outcome;
    const record = await kernel.getRun(runId);
    const history = await kernel.listHistory(runId);
    const entry = { input, runId, result, outcome, record, history };
    results.runs.push(entry);
    return entry;
  } finally {
    await kernel.stop();
  }
}

const first = await execute({ message: "external-process-ok" });
assert.equal(first.outcome.status.reason, "completed");
assert.equal(first.outcome.value.message, "external-process-ok");
assert.equal(first.outcome.value.prior, 0);
assert.equal(await readFile(join(workDir, "receipt-1.txt"), "utf8"), "external-process-ok");
assert.equal(first.outcome.files.length, 1);
results.checks.push("Packaged resource executes through managed process; output schema validates; fs.save retains delivery");
const second = await execute({ message: "after-host-restart" });
assert.equal(second.outcome.value.prior, 1);
results.checks.push("Loom-scoped storage persists across host restart and second Run");
const invalid = await execute({ message: "" });
assert.equal(invalid.outcome.status.reason, "failed");
assert.equal(invalid.outcome.error.type, "validation");
results.checks.push("Invalid public input yields failed Run before business code");
const failed = await execute({ message: "valid", fail: true });
assert.equal(failed.outcome.status.reason, "failed");
assert.equal(failed.outcome.error.message, "Code execution failed");
results.checks.push("Custom Code converts nonzero child exit into failed Run");
await writeFile(join(root, "probe-results.json"), JSON.stringify(results, null, 2));
console.log(JSON.stringify({ passed: results.checks.length, runs: results.runs.length, runRoot }));
