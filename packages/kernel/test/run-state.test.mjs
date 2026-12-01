import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  applyRunStateUpdate,
  openKernelData,
  RunStateGapError,
} from "../dist/index.js";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";
import { rebuildRun } from "../dist/runs/rebuild.js";

test("a snapshot follows the same Workflow across failure, continuation, disconnect and duplicate delivery", {
  timeout: 15000,
}, async (t) => {
  const replies = ["not JSON", '"done"'];
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow", steps:[{name:"draft", input:{transform:()=>"draft"}, exec:{kind:"agent", instructions:"draft", resultSchema:z.string()}}]};`,
    agent: async () => ({
      text: replies.shift(),
      facts: {
        model: "fixture",
        usage: { totalTokens: replies.length ? 800 : 600 },
      },
    }),
  });
  const reader = await openKernelData({ dataDir });
  t.after(() => reader.close());
  const { runId } = await start();
  let local = await reader.getRunState(runId);
  await kernel.waitRun(runId);
  const failed = await kernel.getRunState(runId);
  assert.equal(failed.state.conclusion.status, "failed");
  const stream = reader.observeRunState(runId, { cursor: local.cursor });
  while (local.revision < failed.revision) {
    const { value } = await stream.next();
    local = applyRunStateUpdate(local, value);
    assert.equal(applyRunStateUpdate(local, value), local);
  }
  assert.deepEqual(local, failed);

  const waiting = stream.next();
  await kernel.resumeRun(runId);
  const continued = await waiting;
  assert.equal(continued.done, false);
  local = applyRunStateUpdate(local, continued.value);
  assert.equal(local.state.phase, "preparing");
  assert.equal(local.state.resultReady, false);
  assert.equal(Object.hasOwn(local.state, "conclusion"), false);
  assert.equal(Object.hasOwn(local.state, "elapsedMs"), false);
  await stream.return();
  await kernel.waitRun(runId);
  const ready = await kernel.getRunState(runId);
  for await (const change of reader.observeRunState(runId, {
    cursor: local.cursor,
  })) {
    local = applyRunStateUpdate(local, change);
    if (local.revision === ready.revision) break;
  }
  assert.deepEqual(local, ready);
  assert.equal(local.state.executions.length, 2);
  assert.deepEqual(local.state.usage.totalTokens, {
    known: 1400,
    reportedBy: 2,
  });
  assert.equal(local.state.conclusion.status, "succeeded");
  const events = await kernel.listRunEvents(runId);
  assert.throws(
    () => reader.observeRunState(runId, { cursor: events.entries[0].cursor }),
    /cursor/i,
  );
  const another = await start();
  assert.throws(
    () => reader.observeRunState(another.runId, { cursor: local.cursor }),
    /cursor/i,
  );
  await kernel.waitRun(another.runId);
  const idle = reader.observeRunState(runId, { cursor: ready.cursor });
  const pending = idle.next();
  await reader.close();
  assert.equal((await pending).done, true);
});

test("replay after another RUN and a continuation counts only the reported usage of this RUN", {
  timeout: 15_000,
}, async (t) => {
  const responses = [
    { text: "not JSON", facts: { model: "fixture" } },
    {
      text: '"another RUN"',
      facts: { model: "fixture", usage: { totalTokens: 900 } },
    },
    {
      text: '"continued"',
      facts: { model: "fixture", usage: { totalTokens: 600 } },
    },
  ];
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",steps:[{name:"draft",input:{transform:()=>"draft"},exec:{kind:"agent",instructions:"draft",resultSchema:z.string()}}]};`,
    agent: async () => responses.shift(),
  });
  const { runId } = await start();
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  let snapshot = await kernel.getRunState(runId);
  assert.equal(snapshot.state.agentExecutions, 1);
  assert.deepEqual(snapshot.state.usage, {});
  const stream = kernel.observeRunState(runId, {
    cursor: snapshot.cursor,
    signal: AbortSignal.timeout(10_000),
  });
  const first = stream.next();
  try {
    const other = await start();
    assert.equal(
      (await kernel.waitRun(other.runId)).execution.status,
      "succeeded",
    );
    assert.deepEqual(
      (await kernel.getRunState(other.runId)).state.usage.totalTokens,
      { known: 900, reportedBy: 1 },
    );
    await kernel.resumeRun(runId);
    const update = (await first).value;
    snapshot = applyRunStateUpdate(snapshot, update);
    assert.equal(snapshot.state.phase, "preparing");
    await kernel.waitRun(runId);
    const finished = await kernel.getRunState(runId);
    while (snapshot.revision < finished.revision) {
      const { value } = await stream.next();
      snapshot = applyRunStateUpdate(snapshot, value);
      assert.equal(applyRunStateUpdate(snapshot, value), snapshot);
    }
    assert.deepEqual(snapshot, finished);
    assert.equal(snapshot.state.agentExecutions, 2);
    assert.deepEqual(snapshot.state.usage.totalTokens, {
      known: 600,
      reportedBy: 1,
    });
  } finally {
    await stream.return();
  }
});

test("v6 terminal Runs have a recoverable baseline and reject new executions", async (t) => {
  const { kernel, start, dataDir, installation } = await runtimeFixture(t);
  const { runId } = await start();
  await kernel.waitRun(runId);
  await kernel.close();
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  t.after(() => db.close());
  db.exec(
    "DROP TABLE run_state_updates; DROP TABLE run_journal_baselines; ALTER TABLE run_events DROP COLUMN material; PRAGMA user_version = 6",
  );
  // Earlier data handles could attach an unfinished EXE to a finished Run.
  db.prepare(
    "UPDATE executions SET record=json_remove(record,'$.completion'),status='recorded' WHERE run_id=?",
  ).run(runId);
  const reader = await openKernelData({ dataDir });
  t.after(() => reader.close());
  const initial = await reader.getRunState(runId);
  assert.equal(initial.revision, 0);
  assert.equal(initial.state.resultReady, true);
  const terminal = await reader.getRunResult(runId);
  assert.equal(terminal.status, "ready");
  assert.equal(terminal.result.execution.status, "succeeded");
  assert.equal(terminal.result.value, undefined);
  const history = await reader.listRunJournal(runId);
  const [{ executionId: legacyId }] = initial.state.executions;
  await assert.rejects(
    reader.completeExecution(legacyId, { result: { status: "succeeded" } }),
    /finished/,
  );
  await assert.rejects(
    reader.createExecution({
      parentId: legacyId,
      kind: "code",
      package: installation.package,
    }),
    /finished/,
  );
  await assert.rejects(
    reader.createExecution({
      mode: "run",
      runId,
      kind: "agent",
      package: installation.package,
    }),
    /finished/,
  );
  assert.deepEqual(await reader.listRunJournal(runId), history);
  assert.deepEqual(await reader.getRunState(runId), initial);
  assert.deepEqual(rebuildRun(db, runId).state, initial.state);
});

test("active RUN EXE writes commit Journal, record and incremental state together", async (t) => {
  const { kernel, dataDir, installation, start } = await runtimeFixture(t, {
    source: `export default {async fn(_,ctx){await ctx.user.ask({mode:"confirm",question:"wait"});}}`,
  });
  const { runId } = await start();
  await interaction(kernel, runId);
  const reader = await openKernelData({ dataDir });
  t.after(() => reader.close());
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  t.after(() => db.close());
  const initial = await reader.getRunState(runId);
  const exe = await reader.createExecution({
    mode: "run",
    runId,
    kind: "agent",
    package: installation.package,
  });
  const created = await reader.getRunState(runId);
  db.exec(
    "CREATE TRIGGER reject_delta BEFORE INSERT ON run_state_updates BEGIN SELECT RAISE(FAIL, 'delta rejected'); END",
  );
  const completion = {
    result: { status: "succeeded" },
    agent: { model: "test", usage: { inputTokens: 0 } },
  };
  await assert.rejects(
    reader.completeExecution(exe.executionId, completion),
    /delta rejected/,
  );
  assert.deepEqual(await reader.getRunState(runId), created);
  assert.deepEqual(
    (
      await reader.listRunJournal(runId, { executionId: exe.executionId })
    ).entries.map((x) => x.action),
    ["created"],
  );
  db.exec("DROP TRIGGER reject_delta");
  await reader.completeExecution(exe.executionId, completion);
  assert.deepEqual(
    (
      await reader.listRunJournal(runId, { executionId: exe.executionId })
    ).entries.map((x) => x.action),
    ["created", "completed"],
  );
  const stream = reader.observeRunState(runId, { cursor: initial.cursor });
  assert.deepEqual(
    applyRunStateUpdate(initial, (await stream.next()).value),
    created,
  );
  const complete = (await stream.next()).value;
  assert.throws(() => applyRunStateUpdate(initial, complete), RunStateGapError);
  assert.deepEqual(
    applyRunStateUpdate(created, complete),
    await reader.getRunState(runId),
  );
  await stream.return();
  db.prepare(
    "DELETE FROM run_state_updates WHERE run_id = ? AND revision = ?",
  ).run(runId, created.revision);
  const gap = reader.observeRunState(runId, { cursor: initial.cursor });
  await assert.rejects(gap.next(), RunStateGapError);
  const replacement = await reader.getRunState(runId);
  const resumed = reader.observeRunState(runId, {
    cursor: replacement.cursor,
    signal: AbortSignal.timeout(10_000),
  });
  try {
    await reader.createExecution({
      mode: "run",
      runId,
      kind: "code",
      package: installation.package,
    });
    assert.deepEqual(
      applyRunStateUpdate(replacement, (await resumed.next()).value),
      await reader.getRunState(runId),
    );
  } finally {
    await resumed.return();
  }
});
