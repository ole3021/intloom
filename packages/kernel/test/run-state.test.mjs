import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openKernelData } from "../dist/data.js";
import { mergeRunStateUpdate, RunStateGapError } from "../dist/index.js";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";
import { openDataResources } from "../dist/data.js";
import { rebuildRun } from "../dist/runs/rebuild.js";

test("merge matches the shared client examples without mutating the snapshot or delta", async () => {
  const file = new URL(
    "../../../test/fixtures/run-state-merge.json",
    import.meta.url,
  );
  const { snapshots, updates, cases } = JSON.parse(
    await readFile(file, "utf8"),
  );
  for (const sample of cases) {
    const snapshot = structuredClone(snapshots[sample.snapshot]);
    const update = structuredClone(updates[sample.update]);
    const merge = () => mergeRunStateUpdate(snapshot, update);
    if (sample.error) {
      assert.throws(
        merge,
        sample.error === "gap" ? RunStateGapError : /another Run/,
        sample.name,
      );
    } else {
      const actual = merge();
      assert.deepEqual(actual, snapshots[sample.expected], sample.name);
      if (sample.snapshot === sample.expected) assert.equal(actual, snapshot);
    }
    assert.deepEqual(snapshot, snapshots[sample.snapshot], sample.name);
    assert.deepEqual(update, updates[sample.update], sample.name);
  }
});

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
  const stream = reader.subscribeRunState(runId, { cursor: local.cursor });
  while (local.revision < failed.revision) {
    const { value } = await stream.next();
    if (!value.updateState) continue;
    local = mergeRunStateUpdate(local, value.updateState);
    assert.equal(mergeRunStateUpdate(local, value.updateState), local);
  }
  assert.deepEqual(local, failed);

  const waiting = stream.next();
  await kernel.resumeRun(runId);
  const continued = await waiting;
  assert.equal(continued.done, false);
  local = mergeRunStateUpdate(local, continued.value.updateState);
  assert.equal(local.state.phase, "preparing");
  assert.equal(local.state.resultReady, false);
  assert.equal(Object.hasOwn(local.state, "conclusion"), false);
  assert.equal(Object.hasOwn(local.state, "elapsedMs"), false);
  await stream.return();
  await kernel.waitRun(runId);
  const ready = await kernel.getRunState(runId);
  for await (const { updateState: change } of reader.subscribeRunState(runId, {
    cursor: local.cursor,
  })) {
    if (!change) continue;
    local = mergeRunStateUpdate(local, change);
    if (local.revision === ready.revision) break;
  }
  assert.deepEqual(local, ready);
  assert.equal(local.state.exes.length, 2);
  assert.deepEqual(local.state.usage.totalTokens, {
    known: 1400,
    reportedBy: 2,
  });
  assert.equal(local.state.conclusion.status, "succeeded");
  assert.throws(
    () =>
      reader.subscribeRunState(runId, {
        cursor: Buffer.from(
          JSON.stringify({ version: 1, scope: "other", position: 0 }),
        ).toString("base64url"),
      }),
    /cursor/i,
  );
  const another = await start();
  assert.throws(
    () => reader.subscribeRunState(another.runId, { cursor: local.cursor }),
    /cursor/i,
  );
  await kernel.waitRun(another.runId);
  const idle = reader.subscribeRunState(runId, { cursor: ready.cursor });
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
  assert.equal(snapshot.state.agentExes, 1);
  assert.deepEqual(snapshot.state.usage, {});
  const stream = kernel.subscribeRunState(runId, {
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
    const update = (await first).value.updateState;
    snapshot = mergeRunStateUpdate(snapshot, update);
    assert.equal(snapshot.state.phase, "preparing");
    await kernel.waitRun(runId);
    const finished = await kernel.getRunState(runId);
    while (snapshot.revision < finished.revision) {
      const { value } = await stream.next();
      if (!value.updateState) continue;
      snapshot = mergeRunStateUpdate(snapshot, value.updateState);
      assert.equal(mergeRunStateUpdate(snapshot, value.updateState), snapshot);
    }
    assert.deepEqual(snapshot, finished);
    assert.equal(snapshot.state.agentExes, 2);
    assert.deepEqual(snapshot.state.usage.totalTokens, {
      known: 600,
      reportedBy: 1,
    });
  } finally {
    await stream.return();
  }
});

test("v6 terminal Runs have a recoverable baseline and reject new executions", async (t) => {
  const { kernel, start, dataDir } = await runtimeFixture(t);
  const { runId } = await start();
  await kernel.waitRun(runId);
  await kernel.stop();
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  t.after(() => db.close());
  db.exec(
    "DROP TABLE settings; DROP TABLE run_state_updates; DROP TABLE run_journal_baselines; ALTER TABLE run_events DROP COLUMN material; PRAGMA user_version = 6",
  );
  // Earlier data handles could attach an unfinished EXE to a finished Run.
  db.prepare(
    "UPDATE executions SET record=json_remove(record,'$.completion'),status='recorded' WHERE run_id=?",
  ).run(runId);
  const { data: reader, runs } = await openDataResources({ dataDir });
  t.after(() => reader.close());
  const initial = await reader.getRunState(runId);
  assert.equal(initial.revision, 0);
  assert.equal(initial.state.resultReady, true);
  const terminal = await reader.getRunResult(runId);
  assert.equal(terminal.status, "ready");
  assert.equal(terminal.result.execution.status, "succeeded");
  assert.equal(terminal.result.value, undefined);
  const history = await reader.listHistory(runId);
  const [{ exeId: legacyId }] = initial.state.exes;
  assert.throws(
    () =>
      runs.completeExe(runId, legacyId, { result: { status: "succeeded" } }),
    /finished/,
  );
  assert.throws(() => runs.createExe(runId, { kind: "agent" }), /finished/);
  assert.deepEqual(await reader.listHistory(runId), history);
  assert.deepEqual(await reader.getRunState(runId), initial);
  assert.deepEqual(rebuildRun(db, runId).state, initial.state);
});

test("active RUN EXE writes commit History, record and incremental state together", async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow", steps:[{name:"wait",exec:{kind:"code",
      async fn(_,ctx){await ctx.user.ask({mode:"confirm",question:"wait"});}
    }}]};`,
  });
  const { runId } = await start();
  await interaction(kernel, runId);
  const { data: reader, runs } = await openDataResources({ dataDir });
  t.after(() => reader.close());
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  t.after(() => db.close());
  const initial = await reader.getRunState(runId);
  const exe = runs.createExe(runId, { kind: "agent" });
  const created = await reader.getRunState(runId);
  db.exec(
    "CREATE TRIGGER reject_delta BEFORE INSERT ON run_state_updates BEGIN SELECT RAISE(FAIL, 'delta rejected'); END",
  );
  const completion = {
    result: { status: "succeeded" },
    agent: { model: "test", usage: { inputTokens: 0 } },
  };
  assert.throws(
    () => runs.completeExe(runId, exe.exeId, completion),
    /delta rejected/,
  );
  assert.deepEqual(await reader.getRunState(runId), created);
  assert.deepEqual(
    (await reader.listHistory(runId))
      .filter((item) => item.exeId === exe.exeId)
      .map((x) => x.action),
    ["created"],
  );
  db.exec("DROP TRIGGER reject_delta");
  runs.completeExe(runId, exe.exeId, completion);
  assert.deepEqual(
    (await reader.listHistory(runId))
      .filter((item) => item.exeId === exe.exeId)
      .map((x) => x.action),
    ["created", "completed"],
  );
  const stream = reader.subscribeRunState(runId, { cursor: initial.cursor });
  assert.deepEqual(
    mergeRunStateUpdate(initial, (await stream.next()).value.updateState),
    created,
  );
  const complete = (await stream.next()).value.updateState;
  assert.throws(() => mergeRunStateUpdate(initial, complete), RunStateGapError);
  assert.deepEqual(
    mergeRunStateUpdate(created, complete),
    await reader.getRunState(runId),
  );
  await stream.return();
  db.prepare(
    "DELETE FROM run_state_updates WHERE run_id = ? AND revision = ?",
  ).run(runId, created.revision);
  const gap = reader.subscribeRunState(runId, { cursor: initial.cursor });
  assert.equal((await gap.next()).value.updateState, undefined);
  await assert.rejects(gap.next(), RunStateGapError);
  const replacement = await reader.getRunState(runId);
  const resumed = reader.subscribeRunState(runId, {
    cursor: replacement.cursor,
    signal: AbortSignal.timeout(10_000),
  });
  try {
    runs.createExe(runId, { kind: "code" });
    assert.deepEqual(
      mergeRunStateUpdate(
        replacement,
        (await resumed.next()).value.updateState,
      ),
      await reader.getRunState(runId),
    );
  } finally {
    await resumed.return();
  }
});
