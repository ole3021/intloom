import assert from "node:assert/strict";

export async function assertEntryRecords(kernel, kind, result) {
  const { runId } = result;
  const run = await kernel.getRun(runId);
  assert.equal(run.entryKind, kind);
  assert.equal(run.phase, "finished");
  assert.equal(run.workflow, undefined);
  assert.deepEqual(run.result, result);

  const execution = await kernel.getExecution(run.entryExecutionId);
  assert.equal(execution.kind, kind);
  assert.equal(execution.runId, runId);
  assert.equal(execution.parentId, undefined);
  assert.deepEqual((await kernel.listExecutions({ runId })).entries, [
    execution,
  ]);
  assert.deepEqual(execution.completion.result, result.execution);
  assert.deepEqual(
    execution.completion.value,
    kind === "code" ? result.value : result.value.data,
  );

  const events = await Array.fromAsync(kernel.observeRun(runId));
  assert.equal(events[0].type, "created");
  assert.equal(events[0].data.phase, "preparing");
  assert.equal(events[0].data.entryExecutionId, undefined);
  assert.deepEqual(
    events.filter(({ type }) => type === "phase").map(({ data }) => data.phase),
    ["running", "finalizing"],
  );
  assert.deepEqual(
    events.filter(({ type }) => type === "execution").map(({ data }) => data),
    ["created", "completed"].map((action) => ({
      executionId: execution.executionId,
      action,
    })),
  );
  assert.ok(events.every(({ type }) => type !== "step" && type !== "storage"));
  assert.equal(events.at(-1).type, "finished");
  assert.deepEqual(events.at(-1).data, result);
  return execution;
}
