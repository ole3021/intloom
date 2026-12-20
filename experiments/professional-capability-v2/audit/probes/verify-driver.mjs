import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { build } from "../../../../packages/compiler/dist/index.js";

const root = fileURLToPath(new URL(".", import.meta.url));
try { await symlink(fileURLToPath(new URL("../../../../packages/compiler/node_modules", import.meta.url)), join(root, "workflow/node_modules"), "junction"); }
catch (error) { if (error.code !== "EEXIST") throw error; }
const built = await build(join(root, "workflow"));
assert.equal(built.built, true, JSON.stringify(built));
const directory = join(root, `driver-recovery-${Date.now()}`);
const workDir = join(directory, "work");
const dataDir = join(directory, "data");
await mkdir(workDir, { recursive: true });
const driver = fileURLToPath(new URL("../../harness/kernel-driver.mjs", import.meta.url));
function launch(args) {
  const child = spawn(process.execPath, [driver, ...args, "--work-dir", workDir, "--data-dir", dataDir], { stdio: ["ignore", "pipe", "pipe"] });
  const output = { stdout: "", stderr: "" };
  child.stdout.on("data", bytes => { output.stdout += bytes; });
  child.stderr.on("data", bytes => { output.stderr += bytes; });
  return { child, output, exit: once(child, "exit") };
}
const original = launch(["start", "--built", built.outputDir, "--input", JSON.stringify({ label: "crash-and-resume" })]);
let snapshot;
for (let attempt = 0; attempt < 200; attempt++) {
  await setTimeout(50);
  try {
    const candidate = JSON.parse(await readFile(join(workDir, ".v2-kernel.json"), "utf8"));
    if (candidate.record.workflow?.current === "finish" && candidate.record.processes.some(p => p.kind === "command")) { snapshot = candidate; break; }
  } catch (error) { if (error.code !== "ENOENT") throw error; }
}
assert.ok(snapshot, "Running second Step with registered managed process must be observed");
await writeFile(join(directory, "before-kill.json"), JSON.stringify(snapshot, null, 2));
original.child.kill("SIGKILL");
const originalExit = await original.exit;
for (const tracked of snapshot.record.processes) {
  try { process.kill(tracked.kind === "command" ? -tracked.pid : tracked.pid, "SIGKILL"); }
  catch (error) { if (error.code !== "ESRCH") throw error; }
}
for (const tracked of snapshot.record.processes) {
  for (let attempt = 0; ; attempt++) {
    try { process.kill(tracked.kind === "command" ? -tracked.pid : tracked.pid, 0); }
    catch (error) { if (error.code === "ESRCH") break; throw error; }
    if (attempt > 100) throw new Error("Killed process remained present");
    await setTimeout(25);
  }
}
await writeFile(join(workDir, ".release"), "resume allowed");
const resumed = launch(["resume", "--run-id", snapshot.runId, "--processes-stopped"]);
const resumedExit = await resumed.exit;
const final = JSON.parse(await readFile(join(workDir, ".v2-kernel.json"), "utf8"));
assert.equal(resumedExit[0], 0, JSON.stringify(resumed.output));
assert.equal(final.outcome.outcome.status.reason, "completed");
assert.equal(final.outcome.outcome.value.initializerRuns, 1);
assert.equal(final.outcome.outcome.value.text, "resumed-complete");
assert.equal(final.exes.length, 3);
const evidence = { executionType: "deterministic-real-process-interruption", modelCalls: 0, directory, runId: snapshot.runId, originalExit, resumedExit, original: original.output, resumed: resumed.output, kernelOutcome: final.outcome, initializerRuns: 1, executionRecords: final.exes.length, stoppedProcesses: snapshot.record.processes };
await writeFile(join(root, "driver-recovery-results.json"), JSON.stringify(evidence, null, 2));
console.log(JSON.stringify(evidence));
