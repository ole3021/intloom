import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openKernelData } from "../dist/data.js";
import { startServer } from "../dist/diagnostics.js";
import { buildsDirectory } from "../dist/paths.js";
import { applicationOperations } from "../dist/operations.js";
import { openDataResources } from "../dist/data.js";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";
import { assertHistoryRebuild } from "./fixtures/history.mjs";

test("continuing a failed Agent Step links both attempts and preserves the complete history", async (t) => {
  const replies = ["not JSON", '{"text":"new draft"}'];
  const { dataDir, kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.strictObject({text:z.string()}), steps:[{name:"draft",
      input:{transform:()=>"source"},
      component:{kind:"agent",instructions:"draft",resultRetries:0,resultSchema:z.object({text:z.string()})}
    }]};`,
    agent: async () => {
      const totalTokens = replies.length === 2 ? 800 : 600;
      return {
        text: replies.shift(),
        facts: {
          model: "fixture",
          usage: {
            totalTokens,
            ...(totalTokens === 600 && { outputTokens: 0 }),
          },
        },
      };
    },
  });
  const { runId } = await start();
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  await kernel.resumeRun(runId);
  assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
  const events = await kernel.listHistory(runId);
  const { entries: executions } = await kernel.listExecutions({ runId });
  const { dispatch } = applicationOperations(kernel, () => {});
  const { execution } = await dispatch("historyDetail", {
    runId,
    executionId: executions[1].executionId,
  });
  assert.equal(execution.completion.agent.usage.outputTokens, 0);
  assert.equal(execution.completion.agent.usage.totalTokens, 600);
  const { entries: matches } = await dispatch("runs", { text: "new draft" });
  assert.equal(matches[0].hits[0].source, "result");
  assert.equal(
    matches[0].hits[0].excerpt,
    JSON.stringify({ text: "new draft" }),
  );
  await kernel.stop();
  const data = await openKernelData({ dataDir });
  try {
    const entries = await data.listHistory(runId);
    const steps = entries.filter((entry) => entry.type === "step");
    const [first, stopped, second, committed] = steps;
    assert.deepEqual(
      steps.map((entry) => entry.action),
      ["started", "stopped", "started", "committed"],
    );
    assert.deepEqual(
      steps.map((entry) => entry.attempt),
      [first.historyId, first.historyId, second.historyId, second.historyId],
    );
    const resumed = entries.find((entry) => entry.continuation);
    assert.deepEqual(resumed.continuation, {
      reason: "failure",
      from: { name: "draft", attempt: first.historyId },
      target: "draft",
    });
    assert.ok(
      stopped.historyId < resumed.historyId &&
        resumed.historyId < second.historyId,
    );
    assert.equal(stopped.status, "failed");
    assert.equal(committed.next, null);
    assert.notEqual(executions[0].executionId, executions[1].executionId);
    for (const [index, attempt] of [
      first.historyId,
      second.historyId,
    ].entries()) {
      const facts = entries.filter(
        (entry) => entry.type === "execution" && entry.attempt === attempt,
      );
      assert.deepEqual(
        facts.map((entry) => entry.action),
        ["created", "completed"],
      );
      assert.ok(
        facts.every(
          (entry) => entry.executionId === executions[index].executionId,
        ),
      );
    }
    assert.deepEqual(
      executions[0].completion.result,
      (await data.getHistoryEntry(stopped.historyId)).data.result,
    );
    assert.deepEqual(executions[1].completion.value, { text: "new draft" });
    const { state } = await data.getRunState(runId);
    assert.equal(state.agentExecutionCount, 2);
    assert.deepEqual(state.usage, {
      totalTokens: { known: 1400, reportedBy: 2 },
      outputTokens: { known: 0, reportedBy: 1 },
    });
    assert.deepEqual(state.workflow, { previous: "draft", next: null });
    assert.equal(state.resultReady, true);
    await assertHistoryRebuild(data, runId);
    assert.equal(Object.hasOwn(state, "value"), false);
    assert.deepEqual(entries, events);
  } finally {
    await data.close();
  }
});

test("Step failure before and after invocation records only the Execution that actually ran", async (t) => {
  for (const boundary of ["input", "output"]) {
    await t.test(boundary, async (t) => {
      const { kernel, start } = await runtimeFixture(t, {
        entryKind: "workflow",
        source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(),steps:[{name:"draft",component:{kind: "code", fn:()=>"draft"},
          ${boundary}:{transform:()=>{throw new Error("stop in ${boundary} transform")}}
        }]};`,
      });
      const { runId } = await start();
      assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
      const entries = await kernel.listHistory(runId);
      const steps = entries.filter((entry) => entry.type === "step");
      const [started, stopped] = steps;
      assert.deepEqual(
        steps.map((item) => item.action),
        ["started", "stopped"],
      );
      assert.equal(stopped.attempt, started.historyId);
      const facts = entries.filter(
        (entry) =>
          entry.type === "boundary" &&
          entry.boundary === `step.${boundary}.transform`,
      );
      assert.deepEqual(
        facts.map(({ status }) => status),
        ["started", "failed"],
      );
      assert.ok(
        facts.every(
          (entry) =>
            entry.attempt === started.historyId &&
            entry.historyId > started.historyId &&
            entry.historyId < stopped.historyId,
        ),
      );
      const calls = entries.filter(
        (entry) =>
          entry.type === "execution" && entry.attempt === started.historyId,
      );
      assert.equal(calls.length, boundary === "input" ? 0 : 2);
      if (calls.length)
        assert.equal(
          (await kernel.getExecution(calls[0].executionId)).completion.result
            .status,
          "succeeded",
        );
    });
  }
});

test("History provides complete summaries with Step and Execution links and historical bodies by id", {
  timeout: 20000,
}, async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(),steps:[{name:"review",component:{kind: "code", async fn(_,ctx){
      const answer = await ctx.user.ask({mode:"text",question:"private question"});
      if(answer.value === "private answer") throw new Error("private diagnostic");
      return answer.value;
    }}}]};`,
  });
  const reader = await openKernelData({ dataDir });
  t.after(() => reader.close());
  const other = randomUUID();
  assert.deepEqual(await reader.getRunResult(other), { status: "not-found" });
  const { runId } = await start({ prompt: "private source" });
  const question = await interaction(kernel, runId);
  assert.deepEqual(await reader.getRunResult(runId), { status: "not-ready" });
  await kernel.submitAnswer(question.data.questionId, {
    status: "answered",
    value: "private answer",
  });
  const failure = await kernel.waitRun(runId);
  assert.equal(failure.execution.status, "failed");
  const entries = await reader.listHistory(runId);
  assert.doesNotMatch(
    JSON.stringify(entries),
    /private (answer|question|diagnostic|source)/,
  );
  const created = entries.find((item) => item.type === "created");
  assert.equal(
    (await reader.getHistoryEntry(created.historyId)).data.input.prompt,
    "private source",
  );
  const answer = entries.find((item) => item.type === "answer");
  assert.equal(
    (await reader.getHistoryEntry(answer.historyId)).data.answer.value,
    "private answer",
  );
  const boundary = entries.find(
    (item) =>
      item.type === "boundary" &&
      item.boundary === "code.fn" &&
      item.status === "failed",
  );
  const diagnostic = await reader.getHistoryEntry(boundary.historyId);
  assert.equal(answer.executionId, boundary.executionId);
  assert.equal(answer.attempt, boundary.attempt);
  assert.equal(diagnostic.data.outcome.error.type, boundary.errorType);
  assert.match(
    JSON.stringify(diagnostic.data.outcome.error),
    /private diagnostic/,
  );
  const terminal = entries.find((item) => item.type === "finished");
  await kernel.resumeRun(runId);
  const next = await interaction(
    kernel,
    runId,
    question.cursor,
    (item) => item.questionId !== question.data.questionId,
  );
  assert.deepEqual(await reader.getRunResult(runId), { status: "not-ready" });
  await kernel.submitAnswer(next.data.questionId, {
    status: "answered",
    value: "private result",
  });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded");
  assert.deepEqual(await reader.getRunResult(runId), {
    status: "ready",
    result,
  });
  const detail = await reader.getHistoryEntry(terminal.historyId);
  assert.equal(detail.runId, runId);
  assert.deepEqual(detail.data, failure);
  const all = await reader.listHistory(runId);
  const byAttempt = all.filter(
    (item) =>
      item.attempt === boundary.attempt ||
      item.continuation?.from?.attempt === boundary.attempt,
  );
  assert.ok(byAttempt.some((item) => item.type === "step"));
  assert.ok(
    all
      .filter((item) => item.executionId === boundary.executionId)
      .every((item) => item.attempt === boundary.attempt),
  );
  assert.equal(
    await reader.getHistoryEntry(Number.MAX_SAFE_INTEGER),
    undefined,
  );
});

test("interruption between committed and unstarted Steps resumes from the checkpoint", async (t) => {
  const { kernel, dataDir, root, workspace, loom } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(),steps:[
      {name:"prepare",component:{kind: "code", fn:()=>{throw new Error("must not repeat")}}},
      {name:"draft",component:{kind: "code", fn:input=>input}}
    ]};`,
  });
  await kernel.stop();
  const { data, runs } = await openDataResources({ dataDir });
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  const ids = [randomUUID(), randomUUID()];
  const at = new Date().toISOString();
  try {
    // Persist two checkpoints exactly between Steps, without racing a live worker.
    for (const runId of ids) {
      runs.create({
        runId,
        loom,
        owner: { id: randomUUID(), pid: process.pid },
        workDir: workspace,
        tempDir: join(root, runId),
        entryKind: "workflow",
        input: {},
        phase: "preparing",
        createdAt: at,
        updatedAt: at,
        processes: [],
        questions: [],
        files: [],
        cleanupFailures: [],
      });
      runs.update(
        runId,
        { type: "phase", data: { phase: "running" } },
        {
          prepared: {
            input: {},
            next: "prepare",
            stepPath: [{ kind: "step", name: "prepare" }],
          },
        },
      );
      runs.update(runId, {
        type: "step",
        data: { name: "prepare", action: "started" },
      });
    }
    for (const runId of ids) {
      runs.update(
        runId,
        {
          type: "step",
          data: { name: "prepare", action: "committed", next: "draft" },
        },
        {
          commit: {
            kind: "value",
            value: "kept",
            nextPath: [{ kind: "step", name: "draft" }],
          },
        },
      );
    }
    db.prepare(
      "UPDATE run_events SET record = json_set(record, '$.at', ?)",
    ).run(at);
  } finally {
    db.close();
    await data.close();
  }
  const reopened = await startServer({ dataDir });
  const reader = await openKernelData({ dataDir });
  try {
    const directory = join(buildsDirectory(dataDir), loom.installationId);
    await rename(directory, `${directory}-moved`);
    const before = await reopened.getRunState(ids[0]);
    await assert.rejects(
      reopened.resumeRun(ids[0], { processesStopped: true }),
      { type: "load", message: /original Workflow build/ },
    );
    assert.deepEqual(await reopened.getRunState(ids[0]), before);
    await rename(`${directory}-moved`, directory);
    for (const runId of ids) {
      assert.equal(
        (await reopened.getRun(runId)).interruption.phase,
        "running",
      );
      await reopened.resumeRun(runId, { processesStopped: true });
      assert.equal((await reopened.waitRun(runId)).value, "kept");
      const entries = await reader.listHistory(runId);
      const [prepare, draft] = entries.filter(
        (entry) => entry.type === "step" && entry.action === "started",
      );
      assert.equal(
        entries.some(
          (entry) => entry.type === "step" && entry.action === "stopped",
        ),
        false,
      );
      assert.deepEqual([prepare.name, draft.name], ["prepare", "draft"]);
      const accepted = entries.find((entry) => entry.continuation);
      assert.deepEqual(accepted.continuation, {
        reason: "interruption",
        from: { name: "prepare", attempt: prepare.historyId },
        target: "draft",
      });
      assert.equal(accepted.attempt, undefined);
      assert.ok(accepted.historyId < draft.historyId);
      assert.ok(
        entries.every(
          (entry, index) =>
            entry.runId === runId &&
            (!index || entries[index - 1].historyId < entry.historyId),
        ),
      );
      assert.equal(
        (await reopened.listExecutions({ runId })).entries.length,
        1,
      );
    }
  } finally {
    await reader.close();
    await reopened.stop();
  }
});

test("accepting continuation creates no attempt if the next Step never starts", async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.null(),steps:[{name:"draft",component:{kind: "code", fn:()=>{throw new Error("first failure")}}}]};`,
  });
  const { runId } = await start();
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    db.exec(`CREATE TRIGGER stop_before_start BEFORE INSERT ON run_events
      WHEN json_extract(NEW.record,'$.type') = 'step' AND json_extract(NEW.record,'$.data.action') = 'started'
      BEGIN SELECT RAISE(FAIL, 'cannot start Step'); END`);
    await kernel.resumeRun(runId);
    assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
    const entries = await kernel.listHistory(runId);
    const starts = entries.filter(
      (entry) => entry.type === "step" && entry.action === "started",
    );
    assert.equal(starts.length, 1);
    const accepted = entries.find((entry) => entry.continuation);
    assert.deepEqual(accepted.continuation, {
      reason: "failure",
      from: { name: "draft", attempt: starts[0].historyId },
      target: "draft",
    });
    assert.equal((await kernel.listExecutions({ runId })).entries.length, 1);
  } finally {
    db.close();
  }
});

test("a rejected History append rolls back the Execution, its events and the Run update", async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.null(),steps:[{name:"wait",
      component:{kind: "code", async fn(_,ctx){await ctx.user.ask({question:"Wait?",mode:"confirm"});return null}}
    }]};`,
  });
  const { runId } = await start();
  await interaction(kernel, runId);
  const { data, runs } = await openDataResources({ dataDir });
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    const run = await data.getRun(runId);
    const executions = await data.listExecutions({ runId });
    const id = executions.entries[0].executionId;
    const history = await data.listHistory(runId);
    db.exec(`CREATE TRIGGER reject_append BEFORE INSERT ON run_events
      WHEN json_extract(NEW.record,'$.type') = 'execution'
      BEGIN SELECT RAISE(FAIL, 'rejected History append'); END`);
    assert.throws(
      () => runs.createExecution(runId, { kind: "code" }),
      /rejected History append/,
    );
    assert.throws(
      () =>
        runs.completeExecution(runId, id, { result: { status: "succeeded" } }),
      /rejected History append/,
    );
    assert.deepEqual(await data.listExecutions({ runId }), executions);
    assert.deepEqual(await data.getRun(runId), run);
    assert.deepEqual(await data.listHistory(runId), history);
  } finally {
    db.exec("DROP TRIGGER IF EXISTS reject_append");
    db.close();
    await data.close();
    await kernel.cancelRun(runId);
    await kernel.waitRun(runId);
  }
});
