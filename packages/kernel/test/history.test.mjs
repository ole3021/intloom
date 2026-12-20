import { downgradeToV13 } from "./fixtures/legacy-data.mjs";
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
    source: `export default {kind:"workflow", steps:[{name:"draft",
      input:{transform:()=>"source"},
      exec:{kind:"agent",instructions:"draft",resultSchema:z.object({text:z.string()})}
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
  const { entries: executions } = await kernel.listExes({ runId });
  const { dispatch } = applicationOperations(kernel, () => {});
  const { execution } = await dispatch("historyDetail", {
    runId,
    exeId: executions[1].exeId,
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
    assert.notEqual(executions[0].exeId, executions[1].exeId);
    for (const [index, attempt] of [
      first.historyId,
      second.historyId,
    ].entries()) {
      const facts = entries.filter(
        (entry) => entry.type === "exe" && entry.attempt === attempt,
      );
      assert.deepEqual(
        facts.map((entry) => entry.action),
        ["created", "completed"],
      );
      assert.ok(
        facts.every((entry) => entry.exeId === executions[index].exeId),
      );
    }
    assert.deepEqual(
      executions[0].completion.result,
      (await data.getHistoryEntry(stopped.historyId)).data.result,
    );
    assert.deepEqual(executions[1].completion.value, { text: "new draft" });
    const { state } = await data.getRunState(runId);
    assert.equal(state.agentExes, 2);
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

test("Step failure before and after invocation records only the EXE that actually ran", async (t) => {
  for (const boundary of ["input", "output"]) {
    await t.test(boundary, async (t) => {
      const { kernel, start } = await runtimeFixture(t, {
        entryKind: "workflow",
        source: `export default {kind:"workflow",steps:[{name:"draft",exec:{kind: "code", fn:()=>"draft"},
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
        (entry) => entry.type === "exe" && entry.attempt === started.historyId,
      );
      assert.equal(calls.length, boundary === "input" ? 0 : 2);
      if (calls.length)
        assert.equal(
          (await kernel.getExe(calls[0].exeId)).completion.result.status,
          "succeeded",
        );
    });
  }
});

test("History provides complete summaries with Step and EXE links and historical bodies by id", {
  timeout: 20000,
}, async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",steps:[{name:"review",exec:{kind: "code", async fn(_,ctx){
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
  assert.equal(answer.exeId, boundary.exeId);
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
      .filter((item) => item.exeId === boundary.exeId)
      .every((item) => item.attempt === boundary.attempt),
  );
  assert.equal(
    await reader.getHistoryEntry(Number.MAX_SAFE_INTEGER),
    undefined,
  );
});

test("interruption between committed and unstarted Steps resumes from the checkpoint, including legacy history", async (t) => {
  const { kernel, dataDir, root, workspace, loom } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",steps:[
      {name:"prepare",exec:{kind: "code", fn:()=>{throw new Error("must not repeat")}}},
      {name:"draft",exec:{kind: "code", fn:input=>input.data}}
    ]};`,
  });
  await kernel.stop();
  const { data, runs } = await openDataResources({ dataDir });
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  const ids = [randomUUID(), randomUUID()];
  const legacyBinding = { ...loom, source: "installed" };
  const registration = JSON.stringify({
    directory: loom.directory,
    packagePath: ".",
  });
  const at = new Date().toISOString();
  try {
    // Persist two checkpoints exactly between Steps, without racing a live worker.
    for (const runId of ids) {
      runs.create({
        runId,
        loom: runId === ids[0] ? loom : legacyBinding,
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
        { prepared: { input: {}, next: "prepare" } },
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
        { stepValue: { data: "kept" } },
      );
    }
    db.prepare(
      "UPDATE run_events SET record = json_set(record, '$.at', ?)",
    ).run(at);
    db.prepare(
      "UPDATE run_events SET record = json_remove(record,'$.history') WHERE run_id = ?",
    ).run(ids[1]);
    downgradeToV13(db);
    // A v9 database may still contain the old catalog and a Run bound to one of its directories.
    db.exec(`CREATE TABLE installations (name TEXT, version TEXT, record TEXT, PRIMARY KEY (name, version)) STRICT;
      ALTER TABLE runs DROP COLUMN process_tracking; DROP TABLE settings; DROP INDEX state_update_fact; ALTER TABLE run_state_updates DROP COLUMN history_id; PRAGMA user_version = 9`);
    db.prepare("INSERT INTO installations VALUES (?, ?, ?)").run(
      loom.name,
      loom.version,
      registration,
    );
  } finally {
    db.close();
    await data.close();
  }
  const reopened = await startServer({ dataDir });
  const reader = await openKernelData({ dataDir });
  try {
    const directory = join(buildsDirectory(dataDir), loom.installationId);
    const upgraded = new DatabaseSync(join(dataDir, "system.sqlite"), {
      readOnly: true,
    });
    try {
      assert.equal(
        upgraded
          .prepare(
            "SELECT record FROM installations WHERE name = ? AND version = ?",
          )
          .get(loom.name, loom.version).record,
        registration,
      );
    } finally {
      upgraded.close();
    }
    assert.deepEqual((await reopened.getRun(ids[1])).loom, legacyBinding);
    for (const reference of [
      { name: loom.name, version: loom.version },
      legacyBinding,
    ])
      await assert.rejects(reopened.startRun({ loom: reference, input: {} }), {
        type: "validation",
      });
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
      assert.deepEqual((await reopened.waitRun(runId)).value, { data: "kept" });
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
      if (runId === ids[1]) {
        const old = await reader.getHistoryEntry(prepare.historyId);
        assert.equal(old.attempt, undefined);
        assert.deepEqual(
          entries.filter((item) => item.attempt === prepare.historyId),
          [],
        );
      }
      assert.deepEqual([prepare.name, draft.name], ["prepare", "draft"]);
      const accepted = entries.find((entry) => entry.continuation);
      assert.deepEqual(accepted.continuation, {
        reason: "interruption",
        from:
          runId === ids[0]
            ? { name: "prepare", attempt: prepare.historyId }
            : { name: "prepare" },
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
      assert.equal((await reopened.listExes({ runId })).entries.length, 1);
    }
  } finally {
    await reader.close();
    await reopened.stop();
  }
});

test("accepting continuation creates no attempt if the next Step never starts", async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",steps:[{name:"draft",exec:{kind: "code", fn:()=>{throw new Error("first failure")}}}]};`,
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
    assert.equal((await kernel.listExes({ runId })).entries.length, 1);
  } finally {
    db.close();
  }
});

test("a rejected History append rolls back the EXE, its events and the Run update", async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",steps:[{name:"wait",
      exec:{kind: "code", async fn(_,ctx){await ctx.user.ask({question:"Wait?",mode:"confirm"})}}
    }]};`,
  });
  const { runId } = await start();
  await interaction(kernel, runId);
  const { data, runs } = await openDataResources({ dataDir });
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    const run = await data.getRun(runId);
    const executions = await data.listExes({ runId });
    const id = executions.entries[0].exeId;
    const history = await data.listHistory(runId);
    db.exec(`CREATE TRIGGER reject_append BEFORE INSERT ON run_events
      WHEN json_extract(NEW.record,'$.type') = 'exe'
      BEGIN SELECT RAISE(FAIL, 'rejected History append'); END`);
    assert.throws(
      () => runs.createExe(runId, { kind: "code" }),
      /rejected History append/,
    );
    assert.throws(
      () => runs.completeExe(runId, id, { result: { status: "succeeded" } }),
      /rejected History append/,
    );
    assert.deepEqual(await data.listExes({ runId }), executions);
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
