import { seal } from "./fixtures/seal.mjs";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { chmod, readFile, stat, watch, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { openKernelData } from "../dist/data.js";
import { openStore } from "../dist/store/sqlite.js";
import { startServer } from "../dist/diagnostics.js";
import { RunInterruptedError } from "../dist/index.js";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";

test("entry failure cancels an abandoned question and preserves the original cause", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    runtime: { cancellationGraceMs: 100 },
    source: `export default { kind: "code", async fn(_, context) {
      void context.user.ask({ question: "Abandoned", mode: "text" }).catch(() => {});
      throw new Error("primary failure");
    } };`,
  });
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "failed");
  assert.equal(result.execution.error.type, "execution");
  assert.deepEqual(result.execution.error.cause, {
    name: "Error",
    message: "primary failure",
  });
  const run = await kernel.getRun(runId);
  const entry = await kernel.getExecution(run.entryExecutionId);
  assert.equal(entry.metadata.runtime.nodeVersion, process.versions.node);
  assert.deepEqual(run.processes, []);
  assert.ok(
    (await kernel.listExecutions({ runId })).entries.every(
      (record) => record.completion,
    ),
  );
});

test("cooperative cancellation preserves finally and forced cancellation stops blocking Code", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    runtime: { cancellationGraceMs: 150 },
    source: `export default { kind: "code", async fn(input, context) {
      try { await context.user.ask({ question: "Waiting", mode: "text" }); }
      finally {
        if (input.prompt === "block") { while (true) {} }
        throw new Error("cooperative finally ran");
      }
    } };`,
  });
  for (const prompt of ["cooperate", "block"]) {
    const { runId } = await start({ prompt });
    await interaction(kernel, runId);
    const [before] = (await kernel.listExecutions({ runId })).entries;
    assert.ok(before.metadata);
    const started = Date.now();
    await kernel.cancelRun(runId, "user stop");
    const { state } = await kernel.getRunState(runId);
    assert.equal(state.phase, "cancelling");
    assert.deepEqual(state.status, { kind: "open" });
    const result = await kernel.waitRun(runId);
    assert.deepEqual(result.execution, {
      status: "cancelled",
      error: { type: "cancelled", message: "user stop" },
    });
    assert.deepEqual((await kernel.getRunOutcome(runId)).outcome.status, {
      kind: "ended",
      reason: "cancelled",
    });
    const run = await kernel.getRun(runId);
    const entry = await kernel.getExecution(run.entryExecutionId);
    assert.equal(run.questions[0].status, "cancelled");
    assert.equal(entry.completion.result.status, "cancelled");
    assert.deepEqual(entry.metadata, before.metadata);
    if (prompt === "block") assert.ok(Date.now() - started >= 140);
    await assert.rejects(stat(run.tempDir), { code: "ENOENT" });
    assert.deepEqual(run.processes, []);
  }
});

test("cancellation stops managed command processes and closes pending questions", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    source: `export default { kind: "code", async fn(_, context) {
      const running = context.process.run({ command: process.execPath, args: ["-e", "setInterval(()=>{},1000)"], cwd: context.tempDir });
      running.catch(() => {});
      await context.user.ask({ question: "Command running", mode: "text" });
      await running;
    } };`,
  });
  const { runId } = await start();
  await interaction(kernel, runId);
  const commandPid = (await kernel.getRun(runId)).processes.find(
    (item) => item.kind === "command",
  ).pid;
  await kernel.cancelRun(runId);
  assert.equal((await kernel.waitRun(runId)).execution.status, "cancelled");
  assert.throws(() => process.kill(commandPid, 0), { code: "ESRCH" });
  const run = await kernel.getRun(runId);
  assert.ok(
    run.questions.every(
      (item) => item.status === "answered" || item.status === "cancelled",
    ),
  );
  await assert.rejects(stat(run.tempDir), { code: "ENOENT" });
});

test("one runtime owns a dataDir; observation closes independently and normal close finalizes", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start, dataDir, loom } = await runtimeFixture(t, {
    source: `export default { kind: "code", async fn(_, context) { await context.user.ask({ question: "Wait", mode: "text" }); } };`,
  });
  await assert.rejects(startServer({ dataDir }), /already owns/);
  const reader = await openKernelData({ dataDir });
  const store = await openStore(loom.name, { dataDir });
  try {
    const { runId } = await start();
    const question = await interaction(kernel, runId);
    const observer = kernel.subscribeRunState(runId, {
      cursor: question.cursor,
    });
    const next = observer.next();
    await observer.return();
    assert.equal((await next).done, true);
    assert.equal((await kernel.getRun(runId)).phase, "running");
    await store.set("independent", true);
    await kernel.stop();
    const run = await reader.getRun(runId);
    assert.equal(run.result.execution.status, "cancelled");
    assert.equal(await store.get("independent"), true);
    const replacement = await startServer({ dataDir });
    await replacement.stop();
  } finally {
    await reader.close();
    await store.close();
  }
});

test("stopping the server cancels an execution that is waiting in module initialization", {
  timeout: 10_000,
}, async (t) => {
  let inspectionPid;
  t.after(() => {
    if (inspectionPid === undefined) return;
    try {
      process.kill(inspectionPid, "SIGKILL");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  });
  const { kernel, directory, dataDir } = await runtimeFixture(t, {
    runtime: { cancellationGraceMs: 50 },
  });
  const pidFile = join(directory, "inspection.pid");
  await writeFile(
    join(directory, "main.js"),
    `
    import { renameSync, writeFileSync } from "node:fs";
    if(process.send){writeFileSync(${JSON.stringify(`${pidFile}.tmp`)}, String(process.pid));
    renameSync(${JSON.stringify(`${pidFile}.tmp`)}, ${JSON.stringify(pidFile)});
    setInterval(() => {}, 1000);
    await new Promise(() => {});}
    export default { kind: "code", fn() {} };
  `,
  );
  const changes = watch(directory, { signal: AbortSignal.timeout(5_000) });
  const initialized = (async () => {
    for await (const event of changes) {
      if (event.filename === "inspection.pid") {
        const pid = Number(await readFile(pidFile, "utf8"));
        assert.ok(Number.isSafeInteger(pid) && pid > 0);
        return pid;
      }
    }
    throw new Error("Inspection did not initialize");
  })();
  await seal(directory);
  const { loom } = await kernel.resolveLoom({ directory });
  const { runId } = await kernel.startRun({ loom, input: {} });
  const pid = await initialized;
  inspectionPid = pid;
  const stopping = kernel.stop();
  assert.equal(
    await Promise.race([
      stopping.then(() => true),
      delay(1_000, false, { ref: false }),
    ]),
    true,
    "server.stop must settle the pending execution",
  );
  assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  const reopened = await startServer({ dataDir });
  try {
    assert.equal(
      (await reopened.getRun(runId)).result.execution.status,
      "cancelled",
    );
  } finally {
    await reopened.stop();
  }
});

test("execution crashes preserve failed conclusion and still inspect available outputs", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    output: { summary: { type: "markdown", path: "summary.md" } },
    source: `export default { kind: "code", async fn(_, context) {
      await context.fs.write({ path: "summary.md", content: "crash evidence" });
      process.exit(17);
    } };`,
  });
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "failed");
  assert.match(result.execution.error.message, /17/);
  assert.equal(result.outputs.status, "ready");
  assert.deepEqual(result.outputs.current, {});
  const [entry] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(entry.metadata.runtime.nodeVersion, process.versions.node);
  assert.equal(entry.completion.result.status, "failed");
});

test("host crash preserves the last phase and requires explicit stopped-process finalization", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, dataDir, loom } = await runtimeFixture(t, {
    source: `export default { kind: "code", async fn(_, context) { await context.user.ask({ question: "Crash host", mode: "text" }); } };`,
  });
  await kernel.stop();
  const host = fork(
    new URL("./fixtures/runtime.mjs", import.meta.url),
    ["host", dataDir, JSON.stringify(loom)],
    { stdio: ["ignore", "ignore", "inherit", "ipc"] },
  );
  t.after(() => host.kill("SIGKILL"));
  const [message] = await once(host, "message");
  const exited = once(host, "exit");
  host.kill("SIGKILL");
  await exited;
  for (const processInfo of message.record.processes) {
    try {
      process.kill(processInfo.pid, "SIGKILL");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
  const reopened = await startServer({ dataDir });
  try {
    const run = await reopened.getRun(message.runId);
    assert.equal(run.phase, "running");
    assert.equal(run.interruption.phase, "running");
    assert.equal(run.result, undefined);
    const entry = await reopened.getExecution(run.entryExecutionId);
    assert.ok(entry.metadata);
    assert.equal(entry.completion, undefined);
    await assert.rejects(reopened.waitRun(run.runId), RunInterruptedError);
    await assert.rejects(
      reopened.finalizeInterruptedRun(run.runId, { processesStopped: false }),
    );
    const result = await reopened.finalizeInterruptedRun(run.runId, {
      processesStopped: true,
    });
    assert.equal(result.execution.status, "failed");
    assert.match(result.execution.error.message, /host exited/);
    const finished = await reopened.getRun(run.runId);
    assert.equal(finished.interruption.detectedAt, run.interruption.detectedAt);
    assert.equal(finished.questions[0].status, "cancelled");
    assert.deepEqual(await reopened.waitRun(run.runId), result);
    assert.deepEqual(
      (await reopened.getExecution(entry.executionId)).metadata,
      entry.metadata,
    );
    await assert.rejects(stat(run.tempDir), { code: "ENOENT" });
  } finally {
    await reopened.stop();
  }
});

test("cleanup failures are separate and preserve business failure", {
  timeout: 20_000,
  skip: process.getuid?.() === 0,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    source: `export default { kind: "code", async fn(input, context) {
      await context.fs.mkdtemp({ directory: context.tempDir });
      await context.user.ask({ question: "Finish", mode: "confirm" });
      if (input.prompt === "failed") throw new Error("business failure");
    } };`,
  });
  for (const prompt of ["success", "failed"]) {
    const { runId } = await start({ prompt });
    const question = await interaction(kernel, runId);
    const run = await kernel.getRun(runId);
    await chmod(run.tempDir, 0o500);
    try {
      await kernel.submitAnswer(question.data.questionId, {
        status: "answered",
        value: true,
      });
      const result = await kernel.waitRun(runId);
      assert.equal(result.execution.status, "failed");
      assert.match(
        prompt === "success"
          ? result.execution.error.message
          : result.execution.error.cause.message,
        prompt === "success" ? /finalization/ : /business/,
      );
      assert.ok((await kernel.getRun(runId)).cleanupFailures.length >= 1);
    } finally {
      await chmod(run.tempDir, 0o700).catch(() => {});
    }
  }
});
