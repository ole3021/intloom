import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import {
  applyRunStateUpdate,
  openKernel,
  openKernelData,
  RunInterruptedError,
} from "../dist/index.js";
import { openDataResources } from "../dist/data.js";
import { prepared } from "./fixtures/data.mjs";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";
import { getRuntimeInfo } from "../src/executions/runtime-info.ts";
import { assertJournalRebuild } from "./fixtures/journal.mjs";

test("continuing a failed Step preserves committed data and earlier writes", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    permissions: ["storage.create"],
    source: `export default { kind: "workflow", steps: [
      { name: "prepare", exec: { fn: input => input.prompt } },
      { name: "save", exec: { async fn(input, context) {
        if (await context.storage.save({ filename: "notes.md", content: input.data }) === "saved") throw new Error("stop after writing");
        await context.storage.save({ filename: "notes-2.md", content: input.data });
        return input.data;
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
    prepare: { data: "original" },
  });
  const { entries: before } = await kernel.listExecutions({ runId });
  assert.equal(before.length, 2);
  await assertJournalRebuild(kernel, runId);
  const failedCall = before[1].executionId;
  const failedFacts = (
    await kernel.listRunJournal(runId, { executionId: failedCall })
  ).entries;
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
  await assertJournalRebuild(kernel, runId);
  assert.deepEqual(result.value, { data: "original" });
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
  const events = await Array.fromAsync(kernel.observeRun(runId));
  assert.deepEqual(
    events
      .filter(({ type }) => type === "step")
      .map(({ data }) => [data.name, data.action]),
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
    events.filter(({ type }) => type === "storage").map(({ data }) => data),
    result.files,
  );
});

test("cancel after Storage keeps the receipt, stops the Step, and does not continue it", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    permissions: ["storage.create"],
    source: `export default { kind: "workflow", steps: [
      { name: "save", exec: { async fn(_, context) {
        await context.storage.save({ filename: "notes.md", content: "saved", description: "Minutes" });
        await context.user.ask({ question: "Wait", mode: "confirm" });
      } } },
      { name: "next", exec: { fn: () => { throw new Error("must not run"); } } }
    ] };`,
  });
  const { runId } = await start();
  await interaction(kernel, runId);
  let snapshot = await kernel.getRunState(runId);
  const [waiting] = snapshot.state.interactions;
  await kernel.cancelRun(runId);
  const result = await kernel.waitRun(runId);
  const finished = await kernel.getRunState(runId);
  const phases = [];
  for await (const update of kernel.observeRunState(runId, {
    cursor: snapshot.cursor,
    signal: AbortSignal.timeout(10_000),
  })) {
    snapshot = applyRunStateUpdate(snapshot, update);
    if (update.change.set.phase) phases.push(snapshot.state.phase);
    if (snapshot.revision === finished.revision) break;
  }
  assert.deepEqual(phases, ["cancelling", "finalizing", "finished"]);
  assert.deepEqual(snapshot, finished);
  assert.deepEqual(snapshot.state.interactions, []);
  assert.deepEqual(snapshot.state.files, result.files);
  assert.deepEqual(await kernel.getRunResult(runId), {
    status: "ready",
    result,
  });
  await assert.rejects(
    kernel.submitAnswer(waiting.id, { status: "answered", value: true }),
  );
  const run = await kernel.getRun(runId);
  assert.equal(result.execution.status, "cancelled");
  assert.deepEqual(result.files, [
    {
      path: join(run.workDir, "notes.md"),
      change: "created",
      description: "Minutes",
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
  const { loom } = await kernel.loadLocalLoom({ directory: otherDirectory });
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
  const notice = (await kernel.listRunEvents(runId)).entries.find(
    ({ type }) => type === "shared-work-dir",
  );
  assert.deepEqual(notice.data, {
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
      export default { kind: "workflow", steps: [{ name: "review",
        exec: { kind: "agent", instructions: "Review", resultSchema: schema },
        input: { transform: () => "source" },
        output: { schema, transform: ({ text }) => ({ data: { checks, text } }) }
      }] };`,
  });
  const { runId } = await start();
  const result = await kernel.waitRun(runId);
  assert.deepEqual(result.value, { data: { checks: 1, text: "draft" } });
  const [record] = (await kernel.listExecutions({ runId })).entries;
  assert.deepEqual(record.completion.agent, { model: "fixture" });
  assert.deepEqual(record.metadata.context.runtime, hostRuntime);
  assert.deepEqual(record.metadata.runtime, hostRuntime);
});

test("reopening Kernel can continue the interrupted Step from durable progress", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, dataDir, installation } = await runtimeFixture(t, {
    entryKind: "workflow",
    permissions: ["storage.create"],
    source: `export default { kind: "workflow", steps: [
      { name: "prepare", exec: { fn: (_, context) => context.startedAt } },
      { name: "save", exec: { async fn({ data }, context) {
        const answer = await context.user.ask({question:"Save?",mode:"confirm"});
        if (!answer.value) throw new Error("not confirmed");
        if (await context.storage.save({ filename: "notes.md", content: data }) === "saved")
          await context.user.ask({ question: "Pause after saving", mode: "confirm" });
        else await context.storage.save({ filename: "notes-2.md", content: data });
        return data;
      } } }
    ] };`,
  });
  await kernel.close();
  const host = fork(
    new URL("./fixtures/runtime.mjs", import.meta.url),
    ["host", dataDir, JSON.stringify(installation.package), "answer-first"],
    { stdio: ["ignore", "ignore", "inherit", "ipc"] },
  );
  t.after(() => host.kill("SIGKILL"));
  const [message] = await once(host, "message");
  const observer = await openKernelData({ dataDir });
  t.after(() => observer.close());
  let snapshot = await observer.getRunState(message.runId);
  const updates = observer.observeRunState(message.runId, {
    cursor: snapshot.cursor,
  });
  assert.equal(snapshot.state.interactions.length, 1);
  const prior = (await observer.listRunJournal(message.runId)).entries.find(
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
  const reopened = await openKernel({ dataDir });
  try {
    await assert.rejects(
      reopened.resumeRun(message.runId),
      RunInterruptedError,
    );
    const interrupted = await reopened.getRun(message.runId);
    assert.equal(interrupted.files.length, 1);
    assert.equal(interrupted.interruption.phase, "running");
    await assertJournalRebuild(reopened, message.runId);
    while (!snapshot.state.interruption) {
      snapshot = applyRunStateUpdate(snapshot, (await updates.next()).value);
    }
    assert.deepEqual(snapshot, await reopened.getRunState(message.runId));
    await reopened.resumeRun(message.runId, { processesStopped: true });
    const fresh = await interaction(
      reopened,
      message.runId,
      message.cursor,
      (item) => item.kind === "question" && item.question.question === "Save?",
    );
    assert.notEqual(fresh.data.id, prior.interactionId);
    await assert.rejects(
      reopened.submitAnswer(prior.interactionId, {
        status: "answered",
        value: true,
      }),
    );
    assert.equal(
      (await observer.getRunState(message.runId)).state.interactions[0].id,
      fresh.data.id,
    );
    assert.deepEqual(await observer.getRunResult(message.runId), {
      status: "not-ready",
    });
    await reopened.submitAnswer(fresh.data.id, {
      status: "answered",
      value: true,
    });
    const result = await reopened.waitRun(message.runId);
    assert.equal(result.execution.status, "succeeded");
    assert.deepEqual(result.value, { data: message.record.createdAt });
    assert.equal(result.files.length, 2);
    const finished = await reopened.getRunState(message.runId);
    while (snapshot.revision < finished.revision) {
      snapshot = applyRunStateUpdate(snapshot, (await updates.next()).value);
    }
    await updates.return();
    assert.deepEqual(snapshot, finished);
    assert.equal(snapshot.state.interruption, undefined);
    assert.equal(snapshot.state.interactions.length, 0);
    assert.deepEqual(snapshot.state.files, result.files);
    assert.deepEqual(
      (await reopened.listExecutions({ runId: message.runId })).entries.map(
        ({ completion }) => completion.result.status,
      ),
      ["succeeded", "failed", "succeeded"],
    );
    const { data, runs } = await openDataResources({ dataDir });
    try {
      const { entries } = runs.journal(message.runId);
      const settled = entries.find(
        (entry) => entry.type === "execution" && entry.journal?.internalOnly,
      );
      assert.equal(settled.data.action, "completed");
      const attempt = settled.journal.attempt;
      const started = entries.find((entry) => entry.sequence === attempt);
      assert.deepEqual(started.data, { name: "save", action: "started" });
      assert.deepEqual(
        entries.find((entry) => entry.journal?.continuation).journal
          .continuation,
        {
          reason: "interruption",
          from: { name: "save", attempt },
          target: "save",
        },
      );
      const publicEntries = await Array.fromAsync(
        reopened.observeRun(message.runId),
      );
      assert.ok(
        publicEntries.every(
          (entry) =>
            entry.sequence !== settled.sequence &&
            !Object.hasOwn(entry, "journal"),
        ),
      );
    } finally {
      await data.close();
    }
  } finally {
    await reopened.close();
  }
});
