import { downgradeToV13 } from "./fixtures/legacy-data.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { acquireKernel, observeRun } from "@intloom/kernel/client";
import { openKernelData } from "../dist/data.js";
import { mergeRunStateUpdate, RunStateGapError } from "../dist/index.js";
import { decodeEvent, decodeResult } from "../dist/protocol/decode.js";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";
import { assertHistoryRebuild } from "./fixtures/history.mjs";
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
        usage: replies.length
          ? { outputTokens: 100, reasoningTokens: 0, totalTokens: 800 }
          : { outputTokens: 200, reasoningTokens: 58, totalTokens: 600 },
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
  assert.deepEqual(failed.state.usage.reasoningTokens, {
    known: 0,
    reportedBy: 1,
  });
  assert.deepEqual(failed.state.status, { kind: "ended", reason: "failed" });
  assert.deepEqual(
    (await reader.getRunOutcome(runId)).outcome.status,
    failed.state.status,
  );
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
  assert.deepEqual(local.state.status, { kind: "open" });
  assert.equal(Object.hasOwn(local.state, "conclusion"), false);
  assert.equal(Object.hasOwn(local.state, "elapsedMs"), false);
  await stream.return();
  await kernel.waitRun(runId);
  const ready = await kernel.getRunState(runId);
  for await (const event of reader.subscribeRunState(runId, {
    cursor: local.cursor,
  })) {
    const { updateState: change } = decodeEvent(event, runId);
    if (!change) continue;
    local = mergeRunStateUpdate(local, change);
    if (local.revision === ready.revision) break;
  }
  assert.deepEqual(local, ready);
  decodeResult("state", { status: "found", snapshot: ready }, { runId });
  assert.equal(local.state.exes.length, 2);
  assert.deepEqual(local.state.usage, {
    outputTokens: { known: 300, reportedBy: 2 },
    reasoningTokens: { known: 58, reportedBy: 2 },
    totalTokens: { known: 1400, reportedBy: 2 },
  });
  await assertHistoryRebuild(kernel, runId);
  assert.equal(local.state.conclusion.status, "succeeded");
  assert.deepEqual(local.state.status, { kind: "ended", reason: "completed" });
  const { outcome } = await reader.getRunOutcome(runId);
  assert.equal(outcome.value, "done");
  assert.deepEqual(outcome.status, local.state.status);
  assert.deepEqual(
    (await reader.listRuns({ status: "ended" })).entries[0].status,
    outcome.status,
  );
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
      facts: {
        model: "fixture",
        usage: { totalTokens: 600, reasoningTokens: 0 },
      },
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
    assert.deepEqual(snapshot.state.usage, {
      totalTokens: { known: 600, reportedBy: 1 },
      reasoningTokens: { known: 0, reportedBy: 1 },
    });
  } finally {
    await stream.return();
  }
});

test("old accepted questions agree across the Run, lookup, snapshot, replay and History rebuild", async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    source: `export default {kind:"code",async fn(_,ctx) {
      return (await ctx.user.ask({mode:"text",question:"Name?",schema:{type:"string",minLength:2}})).value;
    }};`,
  });
  const { runId } = await start();
  const {
    data: { questionId },
  } = await interaction(kernel, runId);
  const { question: invalid } = await kernel.submitAnswer(questionId, {
    status: "answered",
    value: "x",
  });
  let snapshot = await kernel.getRunState(runId);
  await kernel.submitAnswer(questionId, { status: "answered", value: "Ada" });
  await kernel.waitRun(runId);
  const expected = await kernel.getRunState(runId);
  const [accepted] = expected.state.recordedQuestions;
  assert.deepEqual(accepted.question, { mode: "text", question: "Name?" });
  // Older records included the answer schema in the displayed question.
  accepted.question.schema = { type: "string", minLength: 2 };
  const legacy = JSON.stringify({
    ...accepted,
    draft: invalid.draft,
    issues: invalid.issues,
  });
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    db.prepare("UPDATE run_questions SET record=? WHERE run_id=?").run(
      legacy,
      runId,
    );
    assert.equal(
      db
        .prepare(`UPDATE run_events SET record=json_set(record,'$.data',json(?))
        WHERE run_id=? AND json_extract(record,'$.type')='question'
        AND json_extract(record,'$.data.status')='answered'`)
        .run(legacy, runId).changes,
      1,
    );
    assert.ok(
      db
        .prepare(`UPDATE run_state_updates SET change=json_set(json_remove(change,'$.question'),'$.set.recordedQuestions',json_array(json(?)),'$.set.questions',json('[]'))
      WHERE run_id=? AND json_extract(change,'$.question.status')='answered'`)
        .run(legacy, runId).changes > 0,
    );
  } finally {
    db.close();
  }
  assert.deepEqual((await kernel.getRun(runId)).questions, [accepted]);
  assert.deepEqual(kernel.findQuestion(questionId).question, accepted);
  assert.deepEqual(await kernel.getRunState(runId), expected);
  await assertHistoryRebuild(kernel, runId);
  for await (const { updateState } of kernel.subscribeRunState(runId, {
    cursor: snapshot.cursor,
    signal: AbortSignal.timeout(10_000),
  })) {
    if (updateState) snapshot = mergeRunStateUpdate(snapshot, updateState);
    if (snapshot.revision === expected.revision) break;
  }
  assert.deepEqual(snapshot, expected);
});

test("file deliveries replay from format 12 cursors with full lists or individual receipts", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start, workspace, dataDir } = await runtimeFixture(t, {
    useWorkDir: true,
    entryKind: "workflow",
    source: `export default {kind:"workflow", steps:[
      {name:"deliver", exec:{kind:"code", async fn(_, ctx) {
        await ctx.user.ask({mode:"confirm", question:"Start delivery?"});
        await ctx.fs.save({path:"a", content:"a", description:"original"});
        await ctx.fs.save({path:"b", content:"b"});
      }}},
      {name:"revise", exec:{kind:"code", async fn(_, ctx) {
        if (!await ctx.storage.get("attempted")) {
          await ctx.storage.set("attempted", true);
          throw Error("Retry this step after upgrade");
        }
        await ctx.fs.save({path:"a", content:"new a", overwrite:true});
        await ctx.fs.save({path:"c", content:"c"});
      }}}
    ]};`,
  });
  const { runId } = await start();
  const {
    data: { questionId },
  } = await interaction(kernel, runId);
  const initial = await kernel.getRunState(runId);
  await kernel.submitAnswer(questionId, { status: "answered", value: true });
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  const failed = await kernel.getRunState(runId);
  const a = {
    path: join(workspace, "a"),
    change: "created",
    description: "original",
  };
  const b = { path: join(workspace, "b"), change: "created" };
  const revised = { path: a.path, change: "overwritten" };
  const c = { path: join(workspace, "c"), change: "created" };
  const lists = [[a], [a, b], [b, revised], [b, revised, c]];
  assert.deepEqual(failed.state.files, lists[1]);
  await kernel.stop();

  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  t.after(() => db.close());
  const legacy = db.prepare(`UPDATE run_state_updates
    SET change=json_set(json_remove(change,'$.file'),'$.set.files',json(?))
    WHERE run_id=? AND json_extract(change,'$.file.path')=?`);
  for (const files of lists.slice(0, 2))
    assert.equal(
      legacy.run(JSON.stringify(files), runId, files.at(-1).path).changes,
      1,
    );
  downgradeToV13(db);
  db.exec("PRAGMA user_version=12");

  const host = await acquireKernel({ dataDir });
  try {
    await host.call("resume", { runId });
    const signal = AbortSignal.timeout(15_000);
    for await (const snapshot of observeRun(host, runId, { signal })) {
      if (snapshot.state.status.kind === "ended") break;
    }
    const { snapshot: final } = await host.call("state", { runId });
    assert.equal(final.state.status.reason, "completed");
    assert.deepEqual(final.state.files, lists[3]);
    assert.deepEqual(
      (await host.call("result", { runId })).outcome.files,
      lists[3],
    );
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 14);
    const compact = db
      .prepare(`SELECT change FROM run_state_updates
      WHERE run_id=? AND json_type(change,'$.file') IS NOT NULL ORDER BY revision`)
      .all(runId);
    assert.deepEqual(
      compact.map(({ change }) => {
        const delta = JSON.parse(change);
        assert.equal(Object.hasOwn(delta.set, "files"), false);
        return delta.file;
      }),
      [revised, c],
    );

    for (const fileDeltas of [true, false]) {
      let snapshot = fileDeltas ? initial : failed;
      let count = snapshot.state.files.length;
      for await (const { entry, updateState } of host.subscribeRunState(runId, {
        cursor: snapshot.cursor,
        signal,
        ...(fileDeltas && { fileDeltas }),
      })) {
        if (!updateState) continue;
        snapshot = mergeRunStateUpdate(snapshot, updateState);
        if (entry.type === "storage") {
          const files = lists[count++];
          assert.deepEqual(snapshot.state.files, files);
          if (fileDeltas && count > 2) {
            assert.deepEqual(updateState.change.file, files.at(-1));
            assert.equal(updateState.change.set.files, undefined);
          } else {
            assert.deepEqual(updateState.change.set.files, files);
            assert.equal(updateState.change.file, undefined);
          }
        }
        if (snapshot.revision === final.revision) break;
      }
      assert.equal(count, lists.length);
      assert.deepEqual(snapshot, final);
    }
  } finally {
    await host.call("stop", { force: true });
  }
});

test("v6 terminal Runs have a recoverable baseline and reject new executions", async (t) => {
  const { kernel, start, dataDir } = await runtimeFixture(t);
  const { runId } = await start();
  await kernel.waitRun(runId);
  await kernel.stop();
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  t.after(() => db.close());
  downgradeToV13(db);
  db.exec(
    "ALTER TABLE runs DROP COLUMN process_tracking; DROP TABLE settings; DROP TABLE run_state_updates; DROP TABLE run_journal_baselines; ALTER TABLE run_events DROP COLUMN material; PRAGMA user_version = 6",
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
  assert.deepEqual(initial.state.status, {
    kind: "ended",
    reason: "completed",
  });
  assert.deepEqual(
    (await reader.getRunOutcome(runId)).outcome.status,
    initial.state.status,
  );
  assert.equal("value" in (await reader.getRunOutcome(runId)).outcome, false);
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
  assert.deepEqual(initial.state.status, { kind: "open" });
  assert.deepEqual(await reader.getRunOutcome(runId), { status: "not-ready" });
  assert.deepEqual(
    await reader.getRunOutcome("00000000-0000-4000-8000-000000000000"),
    { status: "not-found" },
  );
  assert.deepEqual(
    (await reader.listRuns({ status: "open" })).entries.map(
      (entry) => entry.runId,
    ),
    [runId],
  );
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
