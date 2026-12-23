import assert from "node:assert/strict";
import { rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { startServer } from "../dist/diagnostics.js";
import { assertHistoryRebuild } from "./fixtures/history.mjs";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";

const wait = `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.null(),steps:[{name:"wait",component:{kind:"code",async fn(_,ctx){
  await ctx.user.ask({mode:"confirm",question:"Ready?"});
  return null;
}}}]};`;

test("pause stops the worker and its command, retains materials and continues the pinned Step on a new host", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, dataDir, root, directory, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `import {readFile} from "node:fs/promises";
    export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.tuple([z.string(),z.string(),z.string(),z.number()]),steps:[
      {name:"first",component:{kind:"code",async fn(input,c) {
        const path = (await c.fs.mkdtemp({directory:c.tempDir}))+"/saved";
        await c.fs.write({path,content:"retained"});
        return {path, source: input.files[0]};
      }}},
      {name:"second",input:{transform:prev=>({...prev,token:Math.random()})},component:{kind:"code",async fn(input,c){
        const name = await c.user.ask({mode:"text",key:"name",question:"Name?",schema:z.string().trim()});
        if (!await c.storage.get("started")) {
          await c.storage.set("started",true);
          const command = c.process.run({command:process.execPath,args:["-e","setInterval(()=>{},1000)"],cwd:c.workDir});
          command.catch(()=>{});
          await c.user.ask({mode:"confirm",question:"Continue?"});
          await command;
        }
        return [name.value, await readFile(input.path,"utf8"),await readFile(input.source,"utf8"),input.token];
      }}}
    ]};`,
  });
  const source = join(root, "report.txt");
  await writeFile(source, "original");
  const { runId } = await start(
    { files: [source] },
    { env: { PRIVATE_RUN_VALUE: "do-not-persist" } },
  );
  const first = await interaction(kernel, runId);
  await kernel.submitAnswer(first.data.questionId, {
    status: "answered",
    value: "  Ada ",
  });
  const second = await interaction(kernel, runId, first.cursor);
  const before = await kernel.getRun(runId);
  assert.equal(before.processes.length, 2);
  const token = before.workflow.stepInput.token;
  assert.equal(typeof token, "number");
  const pausing = kernel.pauseRun(runId);
  assert.equal((await kernel.getRun(runId)).phase, "pausing");
  await pausing;
  const paused = await kernel.getRun(runId);
  for (const { pid } of before.processes)
    assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
  assert.equal(paused.phase, "paused");
  assert.deepEqual(paused.pause, { type: "user" });
  assert.deepEqual(paused.processes, []);
  assert.equal(paused.result, undefined);
  assert.equal(paused.workflow.next, "second");
  assert.equal(paused.workflow.current, undefined);
  assert.equal(paused.questions[1].status, "cancelled");
  assert.deepEqual((await kernel.getRunState(runId)).state.status, {
    kind: "open",
  });
  assert.equal(
    (await kernel.listRuns({ phase: "paused", status: "open" })).entries.length,
    1,
  );
  assert.ok(!JSON.stringify(paused).includes("do-not-persist"));
  await assert.rejects(
    kernel.submitAnswer(second.data.questionId, {
      status: "answered",
      value: true,
    }),
  );
  await assertHistoryRebuild(kernel, runId);
  await kernel.stop();
  await rm(directory, { recursive: true });
  await rm(source);
  const next = await startServer({ dataDir });
  try {
    assert.deepEqual(await next.getRun(runId), paused);
    await assert.rejects(next.resumeRun(runId), /environment variables/);
    assert.equal((await next.getRun(runId)).phase, "paused");
    await assert.rejects(
      next.resumeRun(runId, { env: { PRIVATE_RUN_VALUE: "replacement" } }),
      /inputs are unavailable/,
    );
    await writeFile(source, "updated");
    await next.resumeRun(runId, { env: { PRIVATE_RUN_VALUE: "replacement" } });
    const result = await next.waitRun(runId);
    assert.deepEqual(
      result.value,
      ["Ada", "retained", "updated", token],
      JSON.stringify(result),
    );
    const { entries } = await next.listExecutions({ runId });
    assert.equal(entries.length, 3);
    assert.equal(entries[1].completion.result.status, "cancelled");
    assert.notEqual(entries[1].executionId, entries[2].executionId);
    assert.deepEqual(entries[1].input, entries[2].input);
    const history = await next.listHistory(runId);
    const restart = history.find((e) => e.continuation?.reason === "pause");
    assert.equal(
      restart.continuation.from.attempt,
      history.find((e) => e.name === "second" && e.action === "started")
        .historyId,
    );
    assert.equal(history.filter((e) => e.action === "committed").length, 2);
    await assert.rejects(stat(paused.tempDir), { code: "ENOENT" });
    await assertHistoryRebuild(next, runId);
  } finally {
    await next.stop();
  }
});

test("a pause before preparation can resume, a paused Run can be cancelled, and cancellation wins during pause", {
  timeout: 15_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: wait,
  });
  const { runId } = await start();
  await kernel.pauseRun(runId);
  await kernel.resumeRun(runId);
  await interaction(kernel, runId);
  await kernel.pauseRun(runId);
  await kernel.cancelRun(runId);
  assert.equal((await kernel.waitRun(runId)).execution.status, "cancelled");
  await assert.rejects(kernel.resumeRun(runId));
  await assertHistoryRebuild(kernel, runId);
  const next = await start();
  await interaction(kernel, next.runId);
  const pausing = kernel.pauseRun(next.runId);
  await kernel.cancelRun(next.runId);
  await assert.rejects(pausing, /not paused/);
  assert.equal(
    (await kernel.waitRun(next.runId)).execution.status,
    "cancelled",
  );
  await assertHistoryRebuild(kernel, next.runId);
});

test("standalone Code cannot be paused and remains active", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    source: `export default {kind:"code",async fn(_,ctx){await ctx.user.ask({mode:"confirm",question:"Ready?"})}}`,
  });
  const { runId } = await start();
  await interaction(kernel, runId);
  await assert.rejects(kernel.pauseRun(runId), /Only Workflow/);
  assert.equal((await kernel.getRun(runId)).phase, "running");
  await kernel.cancelRun(runId);
});

test("a suspended Agent Step aborts promptly and ignores late provider replies", {
  timeout: 10_000,
}, async (t) => {
  const entered = Promise.withResolvers();
  const finish = Promise.withResolvers();
  let calls = 0;
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(),steps:[{name:"review",component:{kind:"agent",instructions:"Summarize"}}]};`,
    async agent(request, signal, _tool, receipt) {
      if (++calls === 1) {
        entered.resolve(signal);
        await finish.promise;
        receipt({ model: "late", usage: { inputTokens: 400 } });
        return { text: "late", facts: { model: "late" } };
      }
      assert.equal(request.model, "fixture/default");
      return { text: "new", facts: { model: "now" } };
    },
  });
  const { runId } = await start({ prompt: "Review" });
  const signal = await entered.promise;
  try {
    await kernel.pauseRun(runId);
    assert.ok(signal.aborted);
    await kernel.resumeRun(runId);
    assert.equal((await kernel.waitRun(runId)).value, "new");
  } finally {
    finish.resolve();
  }
  const history = await kernel.listHistory(runId);
  assert.deepEqual(
    history
      .filter((item) => item.type === "agent-receipt")
      .map((item) => item.model),
    ["now"],
  );
  await assertHistoryRebuild(kernel, runId);
});

test("a user pause overrides the upgrade reason; unavailable folder references block continuation", async (t) => {
  const { kernel, start, workspace } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: wait,
  });
  const { runId } = await start({ folders: [workspace] });
  await interaction(kernel, runId);
  const reason = { type: "upgrade", upgradeId: crypto.randomUUID() };
  await kernel.requestPause(runId, reason);
  assert.deepEqual((await kernel.getRunState(runId)).state.pause, reason);
  await kernel.pauseRun(runId);
  await kernel.requestPause(runId, reason);
  assert.deepEqual((await kernel.getRunState(runId)).state.pause, {
    type: "user",
  });
  await rm(workspace, { recursive: true });
  await assert.rejects(kernel.resumeRun(runId), /inputs are unavailable/);
  await assertHistoryRebuild(kernel, runId);
});
