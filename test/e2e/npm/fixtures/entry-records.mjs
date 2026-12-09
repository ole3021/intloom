import assert from "node:assert/strict";

export async function assertEntryRecords(kernel, kind, result) {
  const { runId } = result;
  const run = await kernel.getRun(runId);
  assert.equal(run.entryKind, kind);
  assert.equal(run.phase, "finished");
  assert.equal(run.workflow, undefined);
  assert.deepEqual(run.result, result);

  const exeRecord = await kernel.getExe(run.entryExeId);
  assert.equal(exeRecord.kind, kind);
  assert.equal(exeRecord.runId, runId);
  assert.equal(exeRecord.parentId, undefined);
  assert.deepEqual((await kernel.listExes({ runId })).entries, [exeRecord]);
  assert.deepEqual(exeRecord.completion.result, result.execution);
  const { outcome } = await kernel.getRunOutcome(runId);
  assert.deepEqual(exeRecord.completion.value, outcome.value);

  const events = await kernel.listHistory(runId);
  assert.equal(events[0].type, "created");
  const { data: created } = await kernel.getHistoryEntry(events[0].historyId);
  assert.equal(created.phase, "preparing");
  assert.equal(created.entryExeId, undefined);
  assert.deepEqual(
    events.filter(({ type }) => type === "phase").map(({ phase }) => phase),
    ["running", "finalizing"],
  );
  assert.deepEqual(
    events
      .filter(({ type }) => type === "exe")
      .map(({ exeId, action }) => ({ exeId, action })),
    ["created", "completed"].map((action) => ({
      exeId: exeRecord.exeId,
      action,
    })),
  );
  assert.ok(events.every(({ type }) => type !== "step" && type !== "storage"));
  assert.equal(events.at(-1).type, "finished");
  assert.deepEqual(
    (await kernel.getHistoryEntry(events.at(-1).historyId)).data,
    result,
  );
  return exeRecord;
}
