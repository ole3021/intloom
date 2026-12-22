import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { openKernelData } from "../dist/data.js";
import { startServer } from "../dist/diagnostics.js";
import { mergeRunStateUpdate, RunInterruptedError } from "../dist/index.js";
import { prepared } from "./fixtures/data.mjs";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";
import { getRuntimeInfo } from "../src/executions/runtime-info.ts";
import { assertHistoryRebuild } from "./fixtures/history.mjs";

test("a retry preserves Run and Step identity and starts a new Execution", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.array(z.record(z.string(),z.string())), steps:[{
      name:"deliver", component:{kind:"code", async fn(_, context) {
        const {runId, stepName, executionId} = context;
        const previous = await context.storage.get("first");
        if (!previous) {
          await context.storage.set("first", {runId, stepName, executionId});
          throw new Error("retry");
        }
        await context.user.ask({mode:"confirm", question:"Ready?", context:undefined, allowSkip:undefined});
        return [previous, {runId, stepName, executionId}];
      }},
    }]};`,
  });
  const { runId } = await start();
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  await kernel.resumeRun(runId);
  const { data: question } = await interaction(kernel, runId);
  assert.deepEqual(question.question, { mode: "confirm", question: "Ready?" });
  await kernel.submitAnswer(question.questionId, {
    status: "answered",
    value: true,
  });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  const records = (await kernel.listExecutions({ runId })).entries;
  assert.equal(records.length, 2);
  assert.notEqual(records[0].executionId, records[1].executionId);
  assert.deepEqual(
    result.value,
    records.map(({ executionId }) => ({
      runId,
      stepName: "deliver",
      executionId,
    })),
  );
});

test("a committed Map feeds the next Step and preserves the original Workflow input across retries", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `
      const inputSchema = z.strictObject({city: z.string()});
      const outputSchema = z.strictObject({prev:z.tuple([z.null(),z.string()]),city:z.string()});
      export default {kind: "workflow",inputSchema,outputSchema, steps: [
        {kind:"map",name:"adapt",transform: input=>input.city.trim()?null:"unexpected"},
        {name:"first", input:{transform:(value, step) => [value, step.input.city]}, component:{kind:"code", async fn(value, context) {
          if (!await context.storage.get("retried",{scope:"loom"})) { await context.storage.set("retried", true,{scope:"loom"}); throw new Error("retry"); }
          return value;
        }}},
        {name:"second", input:{transform:(prev, step) => ({prev, city:step.input.city})}, component:{kind:"code",fn:value=>value}}
      ]};`,
  });
  const { runId } = await start({ city: " Suzhou " });
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  await kernel.resumeRun(runId);
  const result = await kernel.waitRun(runId);
  assert.deepEqual(result.value, {
    prev: [null, " Suzhou "],
    city: " Suzhou ",
  });
  const history = await kernel.listHistory(runId);
  assert.equal(
    history.filter(
      (item) =>
        item.type === "boundary" &&
        item.boundary === "step.map" &&
        item.status === "started",
    ).length,
    1,
  );
  await assertHistoryRebuild(kernel, runId);
});

test("a failed Step output transform preserves the execution error and can be retried", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default { kind: "workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(), steps: [{
      name: "format",
      component: { kind: "code", async fn(_, context) {
        const attempt = (await context.storage.get("attempt") ?? 0) + 1;
        await context.storage.set("attempt", attempt);
        return attempt;
      } },
      output: { transform(attempt) {
        if (attempt === 1) throw new Error("Formatting failed");
        return "formatted";
      } },
    }] };`,
  });
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "failed");
  assert.equal(result.execution.error.type, "execution");
  assert.deepEqual(result.execution.error.details, {
    step: "format",
    stage: "step.output.transform",
  });
  assert.equal(result.execution.error.cause.message, "Formatting failed");
  assert.equal(Object.hasOwn(result, "value"), false);
  const [execution] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(execution.completion.result.status, "succeeded");
  const failure = (await kernel.listHistory(runId)).find(
    (entry) => entry.type === "boundary" && entry.status === "failed",
  );
  assert.deepEqual(
    (await kernel.getHistoryEntry(failure.historyId)).data.outcome.error,
    result.execution.error,
  );
  assert.deepEqual((await kernel.getRun(runId)).workflow.steps, {});
  await kernel.resumeRun(runId);
  assert.equal(
    (await kernel.waitRun(runId)).execution.error.cause.message,
    "Formatting failed",
  );
  assert.equal((await kernel.listExecutions({ runId })).entries.length, 1);
  await assertHistoryRebuild(kernel, runId);
});

test("continuing a failed Step preserves committed data and earlier writes", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    permissions: ["storage.create"],
    source: `export default { kind: "workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(), steps: [
      { name: "prepare", component: { kind: "code", fn: input => input.prompt } },
      { name: "save", component: { kind: "code", async fn(input, context) {
        if (!await context.fs.stat({path:"notes.md"}) && (await context.fs.write({path:"notes.md",content:input,deliver:true}))===undefined) throw new Error("stop after writing");
        await context.fs.write({deliver:true,path: "notes-2.md", content: input });
        return input;
      } } }
    ] };`,
  });
  const { runId } = await start({ prompt: "original" });
  const first = await kernel.waitRun(runId);
  const checkpoint = await kernel.getRun(runId);
  assert.equal(first.execution.status, "failed");
  assert.deepEqual(first.files, [
    { path: join(checkpoint.workDir, "notes.md"), change: "created" },
  ]);
  assert.equal(checkpoint.workflow.next, "save");
  assert.deepEqual(checkpoint.workflow.steps, {
    prepare: "original",
  });
  const { entries: before } = await kernel.listExecutions({ runId });
  assert.equal(before.length, 2);
  await assertHistoryRebuild(kernel, runId);
  const failedCall = before[1].executionId;
  const failedFacts = (await kernel.listHistory(runId)).filter(
    (item) => item.executionId === failedCall,
  );
  const receipt = failedFacts.find((item) => item.type === "storage");
  assert.equal(receipt.path, first.files[0].path);
  assert.ok(receipt.attempt);
  assert.equal(
    receipt.attempt,
    failedFacts.find((item) => item.type === "execution").attempt,
  );
  await kernel.resumeRun(runId);
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded");
  assert.equal(result.runId, runId);
  await assertHistoryRebuild(kernel, runId);
  assert.equal(result.value, "original");
  assert.equal((await kernel.getRun(runId)).workDir, checkpoint.workDir);
  assert.deepEqual(result.files, [
    ...first.files,
    { path: join(checkpoint.workDir, "notes-2.md"), change: "created" },
  ]);
  for (const file of result.files)
    assert.equal(await readFile(file.path, "utf8"), "original");
  const { entries: after } = await kernel.listExecutions({ runId });
  assert.deepEqual(after.slice(0, 2), before);
  assert.deepEqual(
    after.map(({ completion }) => completion.result.status),
    ["succeeded", "failed", "succeeded"],
  );
  const events = await kernel.listHistory(runId);
  assert.deepEqual(
    events
      .filter(({ type }) => type === "step")
      .map((item) => [item.name, item.action]),
    [
      ["prepare", "started"],
      ["prepare", "committed"],
      ["save", "started"],
      ["save", "stopped"],
      ["save", "started"],
      ["save", "committed"],
    ],
  );
  assert.deepEqual(
    events
      .filter(({ type }) => type === "storage")
      .map(({ change, path }) => ({ change, path })),
    result.files,
  );
});

test("cancel after Storage keeps the receipt, stops the Step, and does not continue it", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    permissions: ["storage.create"],
    source: `export default { kind: "workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.null(), steps: [
      { name: "save", component: { kind: "code", async fn(_, context) {
        await context.fs.write({deliver:true,path: "notes.md", content: "saved" });
        await context.user.ask({ question: "Wait", mode: "confirm" });
        return null;
      } } },
      { name: "next", component: { kind: "code", fn: () => { throw new Error("must not run"); } } }
    ] };`,
  });
  const { runId } = await start();
  await interaction(kernel, runId);
  let snapshot = await kernel.getRunState(runId);
  const [waiting] = snapshot.state.questions;
  await kernel.cancelRun(runId);
  const result = await kernel.waitRun(runId);
  const finished = await kernel.getRunState(runId);
  const phases = [];
  for await (const { updateState: update } of kernel.subscribeRunState(runId, {
    cursor: snapshot.cursor,
    signal: AbortSignal.timeout(10_000),
  })) {
    if (!update) continue;
    snapshot = mergeRunStateUpdate(snapshot, update);
    if (update.change.set.phase) phases.push(snapshot.state.phase);
    if (snapshot.revision === finished.revision) break;
  }
  assert.deepEqual(phases, ["cancelling", "finalizing", "finished"]);
  assert.deepEqual(snapshot, finished);
  assert.deepEqual(snapshot.state.questions, []);
  assert.deepEqual(snapshot.state.files, result.files);
  assert.deepEqual(await kernel.getRunResult(runId), {
    status: "ready",
    result,
  });
  await assert.rejects(
    kernel.submitAnswer(waiting.questionId, {
      status: "answered",
      value: true,
    }),
  );
  const run = await kernel.getRun(runId);
  assert.equal(result.execution.status, "cancelled");
  assert.deepEqual(result.files, [
    {
      path: join(run.workDir, "notes.md"),
      change: "created",
    },
  ]);
  assert.deepEqual(run.workflow.steps, {});
  assert.equal((await kernel.listExecutions({ runId })).entries.length, 1);
  await assert.rejects(kernel.resumeRun(runId), /no failed Workflow Step/);
});

test("shared external workspaces are noticed but not claimed by one Loom", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start, root, workspace, dataDir } = await runtimeFixture(t, {
    useWorkDir: true,
  });
  const first = await start();
  assert.equal(
    (await kernel.waitRun(first.runId)).execution.status,
    "succeeded",
  );
  const otherDirectory = await prepared(
    join(root, "second"),
    "1.0.0",
    "@fixture/other",
  );
  const { loom } = await kernel.resolveLoom({ directory: otherDirectory });
  await assert.rejects(
    kernel.startRun({ loom, input: {}, workDir: dataDir }),
    /Invalid workDir/,
  );
  const { runId } = await kernel.startRun({
    loom,
    input: {},
    workDir: workspace,
  });
  assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
  const notice = (await kernel.listHistory(runId)).find(
    ({ type }) => type === "shared-work-dir",
  );
  assert.deepEqual((await kernel.getHistoryEntry(notice.historyId)).data, {
    path: workspace,
    looms: ["@fixture/report"],
  });
});

test("Agent JSON guidance is data and an identical Step schema never repeats the author effects", {
  timeout: 20_000,
}, async (t) => {
  const hostRuntime = getRuntimeInfo();
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    runtime: {
      env: { TZ: hostRuntime.timeZone === "UTC" ? "Asia/Tokyo" : "UTC" },
    },
    agent: async ({ instructions }) => {
      const shape = JSON.parse(instructions.split("\n").at(-1));
      assert.equal(Object.hasOwn(shape, "~standard"), false);
      assert.deepEqual(shape.required, ["text"]);
      return { text: '{"text":" draft "}', facts: { model: "fixture" } };
    },
    source: `let checks = 0;
      const schema = z.strictObject({ text: z.string() }).superRefine(async () => { checks++; }).transform(({ text }) => ({ text: text.trim() }));
      export default { kind: "workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.strictObject({checks:z.int(),text:z.string()}), steps: [{ name: "review",
        component: { kind: "agent", instructions: "Review", resultSchema: schema },
        input: { transform: () => "source" },
        output: { schema, transform: ({ text }) => ({ checks, text }) }
      }] };`,
  });
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.deepEqual(result.value, { checks: 1, text: "draft" });
  const [record] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(record.completion.agent.model, "fixture");
  assert.deepEqual(record.metadata.context.runtime, hostRuntime);
  assert.deepEqual(record.metadata.runtime, hostRuntime);
});

test("reopening Kernel can continue the interrupted Step from durable progress", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, dataDir, loom } = await runtimeFixture(t, {
    entryKind: "workflow",
    permissions: ["storage.create"],
    source: `export default { kind: "workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(), steps: [
      { name: "prepare", component: { kind: "code", fn: (_, context) => context.startedAt } },
      { name: "save", component: { kind: "code", async fn(data, context) {
        const answer = await context.user.ask({question:"Save?",mode:"confirm"});
        if (!answer.value) throw new Error("not confirmed");
        if (!await context.fs.stat({path:"notes.md"}) && (await context.fs.write({path:"notes.md",content:data,deliver:true}))===undefined)
          await context.user.ask({ question: "Pause after saving", mode: "confirm" });
         else await context.fs.write({deliver:true,path: "notes-2.md", content: data });
         return data;
      } }, route:"[END_WORKFLOW]" },
      { name: "review", component: { kind: "agent", instructions: "Review notes" } }
    ] };`,
  });
  const models = { default: { id: "fixture/review" } };
  await kernel.setLoomSettings(loom, models);
  await kernel.stop();
  const host = fork(
    new URL("./fixtures/runtime.mjs", import.meta.url),
    ["host", dataDir, JSON.stringify(loom), "answer-first"],
    { stdio: ["ignore", "ignore", "inherit", "ipc"] },
  );
  t.after(() => host.kill("SIGKILL"));
  const [message] = await once(host, "message");
  const observer = await openKernelData({ dataDir });
  t.after(() => observer.close());
  let snapshot = await observer.getRunState(message.runId);
  const updates = observer.subscribeRunState(message.runId, {
    cursor: snapshot.cursor,
  });
  assert.equal(snapshot.state.questions.length, 1);
  const prior = (await observer.listHistory(message.runId)).find(
    (item) => item.type === "answer",
  );
  assert.equal(prior.status, "accepted");
  const exited = once(host, "exit");
  host.kill("SIGKILL");
  await exited;
  for (const { pid } of message.record.processes) {
    try {
      process.kill(pid, "SIGKILL");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
  const reopened = await startServer({ dataDir });
  try {
    await assert.rejects(
      reopened.resumeRun(message.runId),
      RunInterruptedError,
    );
    const interrupted = await reopened.getRun(message.runId);
    assert.equal(interrupted.files.length, 1);
    assert.equal(interrupted.interruption.phase, "running");
    await assertHistoryRebuild(reopened, message.runId);
    while (!snapshot.state.interruption) {
      const { updateState } = (await updates.next()).value;
      if (updateState) snapshot = mergeRunStateUpdate(snapshot, updateState);
    }
    assert.deepEqual(snapshot, await reopened.getRunState(message.runId));
    await reopened.setLoomSettings(loom, {});
    const historyBeforeResume = await reopened.listHistory(message.runId);
    await assert.rejects(
      reopened.resumeRun(message.runId, { processesStopped: true }),
      { type: "validation", details: { missingPurposes: ["default"] } },
    );
    assert.deepEqual(await reopened.getRun(message.runId), interrupted);
    assert.deepEqual(await reopened.getRunState(message.runId), snapshot);
    assert.deepEqual(
      await reopened.listHistory(message.runId),
      historyBeforeResume,
    );
    assert.deepEqual(await reopened.getRunOutcome(message.runId), {
      status: "not-ready",
    });
    await reopened.setLoomSettings(loom, models);
    await reopened.resumeRun(message.runId, { processesStopped: true });
    const fresh = await interaction(
      reopened,
      message.runId,
      message.cursor,
      (item) => item.kind === "question" && item.question.question === "Save?",
    );
    assert.notEqual(fresh.data.questionId, prior.questionId);
    await assert.rejects(
      reopened.submitAnswer(prior.questionId, {
        status: "answered",
        value: true,
      }),
    );
    assert.equal(
      (await observer.getRunState(message.runId)).state.questions[0].questionId,
      fresh.data.questionId,
    );
    assert.deepEqual(await observer.getRunResult(message.runId), {
      status: "not-ready",
    });
    await reopened.submitAnswer(fresh.data.questionId, {
      status: "answered",
      value: true,
    });
    const result = await reopened.waitRun(message.runId);
    assert.equal(result.execution.status, "succeeded");
    assert.equal(result.value, message.record.createdAt);
    assert.equal(result.files.length, 2);
    const finished = await reopened.getRunState(message.runId);
    while (snapshot.revision < finished.revision) {
      const { updateState } = (await updates.next()).value;
      if (updateState) snapshot = mergeRunStateUpdate(snapshot, updateState);
    }
    await updates.return();
    assert.deepEqual(snapshot, finished);
    assert.equal(snapshot.state.interruption, undefined);
    assert.equal(snapshot.state.questions.length, 0);
    assert.deepEqual(snapshot.state.files, result.files);
    assert.deepEqual(
      (await reopened.listExecutions({ runId: message.runId })).entries.map(
        ({ completion }) => completion.result.status,
      ),
      ["succeeded", "failed", "succeeded"],
    );
    const entries = await reopened.listHistory(message.runId);
    const settled = entries.find(
      (entry) =>
        entry.type === "execution" &&
        entry.action === "completed" &&
        entry.executionId === prior.executionId,
    );
    const attempt = settled.attempt;
    assert.deepEqual((await reopened.getHistoryEntry(attempt)).data, {
      name: "save",
      action: "started",
    });
    assert.deepEqual(entries.find((entry) => entry.continuation).continuation, {
      reason: "interruption",
      from: { name: "save", attempt },
      target: "save",
    });
    assert.ok(entries.every((item) => !Object.hasOwn(item, "history")));
  } finally {
    await reopened.stop();
  }
});
