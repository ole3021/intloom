import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { openRuntime } from "../../../packages/kernel/dist/runtime.js";
import { createReplay } from "./replay.mjs";
import { evaluate } from "../evaluation/evaluate.mjs";

const self = fileURLToPath(import.meta.url);
const root = resolve(dirname(self), "..");
const delay = (ms) => new Promise((done) => setTimeout(done, ms));
const save = (path, value) =>
  writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
const hashFile = async (path) =>
  createHash("sha256")
    .update(await readFile(path))
    .digest("hex");

function probeProcess(record) {
  const target = record.kind === "command" ? -record.pid : record.pid;
  try {
    process.kill(target, 0);
    return { ...record, target, state: "present" };
  } catch (error) {
    return {
      ...record,
      target,
      state: error.code === "ESRCH" ? "absent" : "unknown",
      errorCode: error.code,
    };
  }
}

function trackedProcesses(dataDir, runId) {
  const database = new DatabaseSync(join(dataDir, "system.sqlite"), {
    readOnly: true,
  });
  try {
    const value = database
      .prepare("SELECT process_tracking FROM runs WHERE run_id=?")
      .get(runId)?.process_tracking;
    assert.equal(
      typeof value,
      "string",
      "No durable process tracking is available",
    );
    const tracking = JSON.parse(value);
    for (const launch of Object.values(tracking)) {
      assert.ok(
        Number.isInteger(launch.pid) && launch.pid > 0,
        "A reserved launch has no PID proof",
      );
      assert.ok(["execution", "command"].includes(launch.kind));
    }
    return Object.values(tracking);
  } finally {
    database.close();
  }
}

async function capture(kernel, runId) {
  return {
    run: await kernel.getRun(runId),
    state: await kernel.getRunState(runId),
    outcome: await kernel.getRunOutcome(runId),
    exes: (await kernel.listExes({ runId })).entries,
    history: await kernel.listHistory(runId),
  };
}

async function child(mode, configPath) {
  const config = JSON.parse(await readFile(configPath, "utf8"));
  const replay = createReplay({ maxCalls: 6 });
  let kernel;
  let runId = config.runId;
  let attempted = 0;
  try {
    kernel = await openRuntime(
      {
        dataDir: config.dataDir,
        modelOverrides: { default: { id: "deterministic-fixture" } },
      },
      async (request) => {
        attempted++;
        if (mode === "interrupt" && attempted === 3) {
          const before = await capture(kernel, runId);
          assert.equal(before.run.workflow.current, "code2");
          assert.ok(before.run.workflow.steps.save1);
          assert.equal(
            JSON.parse(
              await readFile(join(config.workDir, "progress.json"), "utf8"),
            ).stage,
            1,
          );
          await save(config.prefix + "-before.json", {
            ...before,
            attemptedAdapterCalls: attempted,
            completedAdapterCalls: replay.counts.adapterCalls,
            modelCalls: 0,
            hostPid: process.pid,
          });
          process.send({ type: "ready-to-kill", runId, hostPid: process.pid });
          return new Promise(() => {});
        }
        return replay.invoke(request);
      },
    );
    if (mode === "interrupt") {
      const { loom } = await kernel.loadLoom({ directory: config.directory });
      ({ runId } = await kernel.startRun({
        loom,
        input: config.input,
        workDir: config.workDir,
      }));
      await kernel.waitRun(runId);
      throw new Error("The intended interruption boundary was not reached");
    }
    const rechecked = trackedProcesses(config.dataDir, runId).map(probeProcess);
    assert.ok(
      rechecked.every((process) => process.state === "absent"),
      "Managed processes must be absent before confirmation",
    );
    const reopened = await capture(kernel, runId);
    assert.ok(
      reopened.run.interruption,
      "Reopening must detect the prior scheduling host death",
    );
    const finalized = await kernel.finalizeInterruptedRun(runId, {
      processesStopped: true,
    });
    assert.equal(finalized.execution.status, "failed");
    await save(config.prefix + "-reopened.json", {
      ...reopened,
      stopRecheck: rechecked,
      finalized,
    });
    await kernel.resumeRun(runId);
    const result = await kernel.waitRun(runId);
    const after = await capture(kernel, runId);
    await save(config.prefix + "-after.json", {
      ...after,
      result,
      attemptedAdapterCalls: attempted,
      completedAdapterCalls: replay.counts.adapterCalls,
      modelCalls: 0,
      replayRecords: replay.records,
      hostPid: process.pid,
    });
    process.send({
      type: "resumed",
      runId,
      executionStatus: result.execution.status,
      hostPid: process.pid,
    });
  } catch (error) {
    await save(config.prefix + `-${mode}-error.json`, {
      name: error.name,
      message: error.message,
    });
    process.exitCode = 1;
  } finally {
    if (kernel) await kernel.stop();
    process.disconnect?.();
  }
}

function launch(mode, configPath) {
  const process_ = fork(self, [mode, configPath], {
    stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
  let stderrBytes = 0;
  process_.stderr.on("data", (data) => {
    stderrBytes += data.length;
  });
  const done = once(process_, "exit").then(([code, signal]) => ({
    code,
    signal,
    stderrBytes,
  }));
  return { process: process_, done };
}

async function run() {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const prefix = join(root, "logs", `recovery-kernel-${stamp}`);
  const runRoot = join(root, "runs", `recovery-kernel-${stamp}`);
  const workDir = join(runRoot, "work");
  await mkdir(workDir, { recursive: true });
  await mkdir(join(root, "results"), { recursive: true });
  const configPath = join(runRoot, "config.json");
  const config = {
    prefix,
    workDir,
    dataDir: join(runRoot, "kernel"),
    directory: join(root, "cases/long-running-agents/loom/dist"),
    input: { goal: "Build a tested incremental ledger module.", workDir },
  };
  await save(configPath, config);
  const result = {
    caseId: "long-running-agents",
    groupId: "C",
    mode: "deterministic-real-process-crash",
    runId: `recovery-kernel-${stamp}`,
    model: null,
    modelCalls: 0,
    tokenUsage: null,
    cost: { modelUsd: 0, actualTotalUsd: null },
    startedAt: new Date().toISOString(),
    protocol:
      "Third Agent invocation blocks after committed save1; SIGKILL original host; prove recorded processes absent; fresh host finalizes and resumes failed Step.",
    logPrefix: prefix,
    workDir,
    successfulRecovery: false,
  };
  let original;
  let resumed;
  const start = performance.now();
  try {
    result.packageManifestSha256 = await hashFile(
      join(config.directory, "loom.json"),
    );
    original = launch("interrupt", configPath);
    let timeout;
    const message = await Promise.race([
      once(original.process, "message").then(([message]) => message),
      original.done.then((status) => {
        throw new Error(
          `Initial host exited before interruption marker (${status.code})`,
        );
      }),
      new Promise((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("Interruption marker timeout")),
          20_000,
        );
      }),
    ]).finally(() => clearTimeout(timeout));
    assert.equal(message.type, "ready-to-kill");
    config.runId = message.runId;
    await save(configPath, config);
    const before = JSON.parse(await readFile(prefix + "-before.json", "utf8"));
    const originalStageHash = await hashFile(join(workDir, "stage-1.mjs"));
    original.process.kill("SIGKILL");
    result.originalHostExit = await original.done;
    assert.equal(result.originalHostExit.signal, "SIGKILL");
    const tracked = trackedProcesses(config.dataDir, config.runId);
    result.stopEvidence = [];
    for (const process_ of tracked) {
      const initial = probeProcess(process_);
      let current = initial;
      const gracefulDeadline = performance.now() + 1000;
      while (
        current.state === "present" &&
        performance.now() < gracefulDeadline
      ) {
        await delay(50);
        current = probeProcess(process_);
      }
      let signalSent = null;
      if (current.state === "present") {
        process.kill(current.target, "SIGKILL");
        signalSent = "SIGKILL";
      }
      const finalDeadline = performance.now() + 5000;
      while (current.state === "present" && performance.now() < finalDeadline) {
        await delay(50);
        current = probeProcess(process_);
      }
      result.stopEvidence.push({ initial, signalSent, final: current });
      assert.equal(
        current.state,
        "absent",
        "Cannot assert processesStopped without ESRCH proof",
      );
    }
    assert.equal(
      probeProcess({ kind: "execution", pid: message.hostPid }).state,
      "absent",
    );
    await save(prefix + "-process-stop-proof.json", {
      hostPid: message.hostPid,
      originalHostExit: result.originalHostExit,
      trackedLaunchCount: tracked.length,
      proof: result.stopEvidence,
      allStopped: true,
    });
    resumed = launch("resume", configPath);
    let resumeTimer;
    result.resumedHostExit = await Promise.race([
      resumed.done,
      new Promise((_, reject) => {
        resumeTimer = setTimeout(
          () => reject(new Error("Resume timeout")),
          20_000,
        );
      }),
    ]).finally(() => clearTimeout(resumeTimer));
    assert.equal(
      result.resumedHostExit.code,
      0,
      "The resumed host did not complete successfully",
    );
    const after = JSON.parse(await readFile(prefix + "-after.json", "utf8"));
    const previouslyCommitted = Object.keys(before.run.workflow.steps);
    const stepStarts = Object.fromEntries(
      after.history
        .filter((entry) => entry.type === "step" && entry.action === "started")
        .map((entry) => entry.name)
        .map((name) => [
          name,
          after.history.filter(
            (entry) =>
              entry.type === "step" &&
              entry.action === "started" &&
              entry.name === name,
          ).length,
        ]),
    );
    result.previouslyCommittedSteps = previouslyCommitted;
    result.stepStarts = stepStarts;
    result.committedStepsNotRepeated = previouslyCommitted.every(
      (name) => stepStarts[name] === 1,
    );
    result.interruptedStepAttempts = stepStarts.code2;
    result.retryCount = stepStarts.code2 - 1;
    result.originalStageUnchanged =
      originalStageHash === (await hashFile(join(workDir, "stage-1.mjs")));
    result.beforeExeCount = before.exes.length;
    result.afterExeCount = after.exes.length;
    result.runtimeReportedSuccess =
      after.result.execution.status === "succeeded";
    result.internalAcceptanceResult =
      after.outcome.status === "ready" &&
      after.outcome.outcome.value?.accepted === true;
    result.independentEvaluation = await evaluate({
      caseId: "long-running-agents",
      workDir,
      input: config.input,
    });
    result.sameRunId = before.run.runId === after.run.runId;
    result.freshSchedulingProcess = before.hostPid !== after.hostPid;
    result.totalAdapterCallsAttempted =
      before.attemptedAdapterCalls + after.attemptedAdapterCalls;
    result.packageManifestUnchanged =
      result.packageManifestSha256 ===
      (await hashFile(join(config.directory, "loom.json")));
    result.successfulRecovery =
      result.runtimeReportedSuccess &&
      result.internalAcceptanceResult &&
      result.independentEvaluation.passed &&
      result.committedStepsNotRepeated &&
      result.originalStageUnchanged &&
      result.sameRunId &&
      result.freshSchedulingProcess &&
      result.retryCount === 1 &&
      result.packageManifestUnchanged;
    assert.ok(
      result.successfulRecovery,
      "Recovery invariants or independent evaluation did not pass",
    );
  } catch (error) {
    result.failure = { name: error.name, message: error.message };
    process.exitCode = 1;
  } finally {
    for (const host of [original, resumed]) {
      if (host?.process.exitCode === null && host.process.signalCode === null)
        host.process.kill("SIGKILL");
    }
    result.executionTimeMs = Math.round(performance.now() - start);
    const artifactDir = join(root, "results/artifacts", result.runId);
    await mkdir(artifactDir, { recursive: true });
    result.artifacts = [];
    for (const name of await readdir(workDir)) {
      if (!/\.(json|mjs|md)$/.test(name)) continue;
      await copyFile(join(workDir, name), join(artifactDir, name));
      result.artifacts.push({
        path: `results/artifacts/${result.runId}/${name}`,
        sha256: await hashFile(join(artifactDir, name)),
      });
    }
    await save(prefix + "-result.json", result);
    await save(join(root, "results/kernel-recovery.json"), result);
    console.log(
      JSON.stringify({
        successfulRecovery: result.successfulRecovery,
        retryCount: result.retryCount,
        runtimeReportedSuccess: result.runtimeReportedSuccess,
        independentSuccess: result.independentEvaluation?.passed,
        elapsedMs: result.executionTimeMs,
        failure: result.failure,
      }),
    );
  }
}

if (process.argv[2] === "interrupt" || process.argv[2] === "resume")
  await child(process.argv[2], process.argv[3]);
else await run();
