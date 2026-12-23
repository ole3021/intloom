import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as kernel from "@intloom/kernel";
import { startServer } from "@intloom/kernel/diagnostics";

const dataDir = await mkdtemp(join(tmpdir(), "intloom-data-consumer-"));
const projectDir = await realpath(process.cwd());
const globalModulesDir = join(projectDir, "node_modules");
const name = "@intloom-fixture/project-loom";
let run, execution, history;
try {
  for (const removed of [
    "startServer",
    "openKernelData",
    "openStore",
    "createToolScope",
    "applyRunStateUpdate",
  ])
    assert.equal(removed in kernel, false, removed);
  await writeFile(
    join(projectDir, "intloom.json"),
    JSON.stringify({ schemaVersion: "0.6", looms: { [name]: "1.2.3" } }),
  );
  for (const prompt of ["remember", "recall"]) {
    const server = await startServer({ dataDir, globalModulesDir });
    try {
      for (const removed of [
        "close",
        "registerInstallation",
        "getInstallation",
        "createExecution",
        "completeExecution",
        "getStore",
        "listEvents",
        "listRunEvents",
        "observeRun",
        "observeRunState",
        "loadLocalLoom",
      ])
        assert.equal(removed in server, false, removed);
      if (run) {
        assert.deepEqual(await server.getRun(run.runId), run);
        assert.deepEqual(
          await server.getExecution(execution.executionId),
          execution,
        );
        assert.deepEqual(await server.listHistory(run.runId), history);
      }
      const { loom } = await server.resolveLoom({ name, projectDir });
      assert.equal(
        loom.directory,
        await realpath(join(globalModulesDir, name)),
      );
      const { runId } = await server.startRun({ loom, input: { prompt } });
      const result = await server.waitRun(runId);
      assert.equal(
        result.execution.status,
        "succeeded",
        JSON.stringify(result),
      );
      assert.equal(
        result.value,
        prompt === "remember" ? "remembered" : JSON.stringify([null, "纪要"]),
      );
      run = await server.getRun(runId);
      [execution] = (await server.listExecutions({ runId })).entries;
      history = await server.listHistory(runId);
    } finally {
      await server.stop();
    }
  }
  const application = await kernel.openKernel({ dataDir, globalModulesDir });
  try {
    const first = await application.call("history", {
      runId: run.runId,
      limit: 1,
    });
    assert.equal(first.status, "found");
    assert.deepEqual(first.entries, history.slice(0, 1));
    assert.ok(first.nextCursor);
    const next = await application.call("history", {
      runId: run.runId,
      limit: 1,
      cursor: first.nextCursor,
    });
    assert.deepEqual(next.entries, history.slice(1, 2));
    const result = await application.call("result", { runId: run.runId });
    assert.equal(result.status, "ready");
    assert.equal(result.outcome.value, JSON.stringify([null, "纪要"]));
  } finally {
    await application.close();
  }
  console.log(
    "Archived server: removed host APIs, Run-scoped and Loom-scoped KV, Execution and History across restart passed.",
  );
} finally {
  await rm(dataDir, { recursive: true, force: true });
}
