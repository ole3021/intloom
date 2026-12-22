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
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(), steps:[{name:"draft", input:{transform:()=>"draft"}, component:{kind:"agent", instructions:"draft", resultRetries:0,resultSchema:z.string()}}]};`,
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
  assert.equal(local.state.executions.length, 2);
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

test("replay after another Run and a continuation counts only the reported usage of this Run", {
  timeout: 15_000,
}, async (t) => {
  const responses = [
    { text: "not JSON", facts: { model: "fixture" } },
    {
      text: '"another Run"',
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
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(),steps:[{name:"draft",input:{transform:()=>"draft"},component:{kind:"agent",instructions:"draft",resultRetries:false,resultSchema:z.string()}}]};`,
    agent: async () => responses.shift(),
  });
  const { runId } = await start();
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  let snapshot = await kernel.getRunState(runId);
  assert.equal(snapshot.state.agentExecutionCount, 1);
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
    assert.equal(snapshot.state.agentExecutionCount, 2);
    assert.deepEqual(snapshot.state.usage, {
      totalTokens: { known: 600, reportedBy: 1 },
      reasoningTokens: { known: 0, reportedBy: 1 },
    });
  } finally {
    await stream.return();
  }
});

test("accepted answers clear rejected drafts across lookup, snapshot, replay and History rebuild", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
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
  assert.ok(invalid.issues.length > 0);
  assert.equal(accepted.draft, undefined);
  assert.deepEqual(accepted.issues, []);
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

test("file deliveries replay incrementally across a restart", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start, workspace, dataDir } = await runtimeFixture(t, {
    useWorkDir: true,
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.null(), steps:[
      {name:"deliver", component:{kind:"code", async fn(_, ctx) {
        await ctx.user.ask({mode:"confirm", question:"Start delivery?"});
        await ctx.fs.write({deliver:true,path:"a", content:"a"});
        await ctx.fs.write({deliver:true,path:"b", content:"b"});
        return null;
      }}},
      {name:"revise", component:{kind:"code", async fn(_, ctx) {
        if (!await ctx.storage.get("attempted")) {
          await ctx.storage.set("attempted", true);
          throw Error("Retry this step after upgrade");
        }
        await ctx.fs.write({deliver:true,path:"a", content:"new a", overwrite:true});
        await ctx.fs.write({deliver:true,path:"c", content:"c"});
        return null;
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
  };
  const b = { path: join(workspace, "b"), change: "created" };
  const revised = { path: a.path, change: "overwritten" };
  const c = { path: join(workspace, "c"), change: "created" };
  const lists = [[a], [a, b], [b, revised], [b, revised, c]];
  assert.deepEqual(failed.state.files, lists[1]);
  await kernel.stop();

  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  t.after(() => db.close());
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
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 17);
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
      [a, b, revised, c],
    );

    for (const start of [initial, failed]) {
      let snapshot = start;
      let count = snapshot.state.files.length;
      for await (const { entry, updateState } of host.subscribeRunState(runId, {
        cursor: snapshot.cursor,
        signal,
      })) {
        if (!updateState) continue;
        snapshot = mergeRunStateUpdate(snapshot, updateState);
        if (entry.type === "storage") {
          const files = lists[count++];
          assert.deepEqual(snapshot.state.files, files);
          assert.deepEqual(updateState.change.file, files.at(-1));
          assert.equal(updateState.change.set.files, undefined);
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

test("active Run Execution writes commit History, record and incremental state together", async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.null(), steps:[{name:"wait",component:{kind:"code",
      async fn(_,ctx){await ctx.user.ask({mode:"confirm",question:"wait"});return null;}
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
  const execution = runs.createExecution(runId, { kind: "agent" });
  const created = await reader.getRunState(runId);
  db.exec(
    "CREATE TRIGGER reject_delta BEFORE INSERT ON run_state_updates BEGIN SELECT RAISE(FAIL, 'delta rejected'); END",
  );
  const completion = {
    result: { status: "succeeded" },
    agent: { model: "test", usage: { inputTokens: 0 } },
  };
  assert.throws(
    () => runs.completeExecution(runId, execution.executionId, completion),
    /delta rejected/,
  );
  assert.deepEqual(await reader.getRunState(runId), created);
  assert.deepEqual(
    (await reader.listHistory(runId))
      .filter((item) => item.executionId === execution.executionId)
      .map((x) => x.action),
    ["created"],
  );
  db.exec("DROP TRIGGER reject_delta");
  runs.completeExecution(runId, execution.executionId, completion);
  assert.deepEqual(
    (await reader.listHistory(runId))
      .filter((item) => item.executionId === execution.executionId)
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
    runs.createExecution(runId, { kind: "code" });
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
