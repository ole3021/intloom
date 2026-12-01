import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openKernel, openKernelData } from "../dist/index.js";
import { openDataResources } from "../dist/data.js";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";
import { assertJournalRebuild } from "./fixtures/journal.mjs";

test("continuing a failed Agent Step links both attempts and preserves the public event stream", async (t) => {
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
  const events = await Array.fromAsync(kernel.observeRun(runId));
  const { entries: executions } = await kernel.listExecutions({ runId });
  await kernel.close();
  const { data, runs } = await openDataResources({ dataDir });
  try {
    const { entries } = runs.journal(runId);
    const steps = entries.filter((entry) => entry.type === "step");
    const [first, stopped, second, committed] = steps;
    assert.deepEqual(
      steps.map((entry) => entry.data.action),
      ["started", "stopped", "started", "committed"],
    );
    assert.deepEqual(
      steps.map((entry) => entry.journal.attempt),
      [first.sequence, first.sequence, second.sequence, second.sequence],
    );
    const resumed = entries.find((entry) => entry.journal?.continuation);
    assert.deepEqual(resumed.journal.continuation, {
      reason: "failure",
      from: { name: "draft", attempt: first.sequence },
      target: "draft",
    });
    assert.ok(
      stopped.sequence < resumed.sequence && resumed.sequence < second.sequence,
    );
    assert.equal(stopped.data.result.status, "failed");
    assert.equal(committed.data.next, null);
    assert.notEqual(executions[0].executionId, executions[1].executionId);
    for (const [index, attempt] of [
      first.sequence,
      second.sequence,
    ].entries()) {
      const facts = entries.filter(
        (entry) =>
          entry.type === "execution" && entry.journal?.attempt === attempt,
      );
      assert.deepEqual(
        facts.map((entry) => entry.data.action),
        ["created", "completed"],
      );
      assert.ok(
        facts.every(
          (entry) => entry.data.executionId === executions[index].executionId,
        ),
      );
    }
    assert.deepEqual(executions[0].completion.result, stopped.data.result);
    assert.deepEqual(executions[1].completion.value, { text: "new draft" });
    const { state } = await data.getRunState(runId);
    assert.equal(state.agentExecutions, 2);
    assert.deepEqual(state.usage, {
      totalTokens: { known: 1400, reportedBy: 2 },
      outputTokens: { known: 0, reportedBy: 1 },
    });
    assert.deepEqual(state.workflow, { previous: "draft", next: null });
    assert.equal(state.resultReady, true);
    await assertJournalRebuild(data, runId);
    assert.equal(Object.hasOwn(state, "value"), false);
    assert.deepEqual(
      events.map((entry) => entry.sequence),
      entries
        .filter((entry) => !entry.journal?.internalOnly)
        .map((entry) => entry.sequence),
    );
    assert.ok(events.every((entry) => !Object.hasOwn(entry, "journal")));
    assert.deepEqual(
      (await data.listRunEvents(runId, { cursor: events[0].cursor })).entries,
      events.slice(1),
    );
    assert.deepEqual(
      runs.journal(runId, { cursor: entries[0].cursor }).entries,
      entries.slice(1),
    );
  } finally {
    await data.close();
  }
});

test("Step failure before and after invocation records only the EXE that actually ran", async (t) => {
  for (const boundary of ["input", "output"]) {
    await t.test(boundary, async (t) => {
      const { kernel, start } = await runtimeFixture(t, {
        entryKind: "workflow",
        source: `export default {kind:"workflow",steps:[{name:"draft",exec:{fn:()=>"draft"},
          ${boundary}:{transform:()=>{throw new Error("stop in ${boundary} transform")}}
        }]};`,
      });
      const { runId } = await start();
      assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
      const { entries } = await kernel.listRunJournal(runId);
      const steps = entries.filter((entry) => entry.type === "step");
      const [started, stopped] = steps;
      assert.deepEqual(
        steps.map((item) => item.action),
        ["started", "stopped"],
      );
      assert.equal(stopped.attempt, started.journalId);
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
            entry.attempt === started.journalId &&
            entry.journalId > started.journalId &&
            entry.journalId < stopped.journalId,
        ),
      );
      const calls = entries.filter(
        (entry) =>
          entry.type === "execution" && entry.attempt === started.journalId,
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

test("a public Journal lists facts, scopes filtered pages and reads historical bodies by id", {
  timeout: 20000,
}, async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",steps:[{name:"review",exec:{async fn(_,ctx){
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
  await kernel.submitAnswer(question.data.id, {
    status: "answered",
    value: "private answer",
  });
  const failure = await kernel.waitRun(runId);
  assert.equal(failure.execution.status, "failed");
  const { entries } = await reader.listRunJournal(runId);
  assert.doesNotMatch(
    JSON.stringify(entries),
    /private (answer|question|diagnostic|source)/,
  );
  const created = entries.find((item) => item.type === "created");
  assert.equal(
    (await reader.getRunJournal(created.journalId)).data.input.prompt,
    "private source",
  );
  const answer = entries.find((item) => item.type === "answer");
  assert.equal(
    (await reader.getRunJournal(answer.journalId)).data.answer.value,
    "private answer",
  );
  const boundary = entries.find(
    (item) =>
      item.type === "boundary" &&
      item.boundary === "code.fn" &&
      item.status === "failed",
  );
  const diagnostic = await reader.getRunJournal(boundary.journalId);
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
    (item) => item.id !== question.data.id,
  );
  assert.deepEqual(await reader.getRunResult(runId), { status: "not-ready" });
  await kernel.submitAnswer(next.data.id, {
    status: "answered",
    value: "private result",
  });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded");
  assert.deepEqual(await reader.getRunResult(runId), {
    status: "ready",
    result,
  });
  const detail = await reader.getRunJournal(terminal.journalId);
  assert.equal(detail.runId, runId);
  assert.deepEqual(detail.data, failure);
  const all = (await reader.listRunJournal(runId)).entries;
  const byAttempt = all.filter(
    (item) =>
      item.attempt === boundary.attempt ||
      item.continuation?.from?.attempt === boundary.attempt,
  );
  const { entries: first, nextCursor } = await reader.listRunJournal(runId, {
    attempt: boundary.attempt,
    limit: 1,
  });
  const rest = await reader.listRunJournal(runId, {
    attempt: boundary.attempt,
    cursor: nextCursor,
  });
  assert.deepEqual([...first, ...rest.entries], byAttempt);
  assert.deepEqual(
    (await reader.listRunJournal(runId, { executionId: boundary.executionId }))
      .entries,
    all.filter((item) => item.executionId === boundary.executionId),
  );
  await assert.rejects(
    reader.listRunJournal(runId, { cursor: nextCursor }),
    /cursor/i,
  );
  await assert.rejects(
    reader.listRunJournal(other, {
      attempt: boundary.attempt,
      cursor: nextCursor,
    }),
    /cursor/i,
  );
  await assert.rejects(
    reader.listRunEvents(runId, { cursor: nextCursor }),
    /cursor/i,
  );
  assert.equal(await reader.getRunJournal(Number.MAX_SAFE_INTEGER), undefined);
});

test("interruption between committed and unstarted Steps resumes from the checkpoint, including legacy history", async (t) => {
  const { kernel, dataDir, root, workspace, installation } =
    await runtimeFixture(t, {
      entryKind: "workflow",
      source: `export default {kind:"workflow",steps:[
      {name:"prepare",exec:{fn:()=>{throw new Error("must not repeat")}}},
      {name:"draft",exec:{fn:input=>input.data}}
    ]};`,
    });
  await kernel.close();
  const { data, runs } = await openDataResources({ dataDir });
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  const ids = [randomUUID(), randomUUID()];
  const at = new Date().toISOString();
  try {
    // Persist two checkpoints exactly between Steps, without racing a live worker.
    for (const runId of ids) {
      runs.create({
        runId,
        loom: {
          ...installation.package,
          source: "installed",
          schemaVersion: "0.6",
          directory: installation.directory,
        },
        owner: { id: randomUUID(), pid: process.pid },
        workDir: workspace,
        tempDir: join(root, runId),
        entryKind: "workflow",
        input: {},
        phase: "preparing",
        createdAt: at,
        updatedAt: at,
        processes: [],
        interactions: [],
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
      "UPDATE run_events SET record = json_remove(record,'$.journal') WHERE run_id = ?",
    ).run(ids[1]);
  } finally {
    db.close();
    await data.close();
  }
  const reopened = await openKernel({ dataDir });
  const reader = await openKernelData({ dataDir });
  try {
    const directory = installation.directory;
    await rename(directory, `${directory}-moved`);
    const before = await reopened.getRunState(ids[0]);
    await assert.rejects(
      reopened.resumeRun(ids[0], { processesStopped: true }),
      { code: "ENOENT" },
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
      const { entries } = await reader.listRunJournal(runId);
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
        const old = await reader.getRunJournal(prepare.journalId);
        assert.equal(old.attempt, undefined);
        assert.deepEqual(
          (
            await reader.listRunJournal(runId, {
              attempt: prepare.journalId,
            })
          ).entries,
          [],
        );
      }
      assert.deepEqual([prepare.name, draft.name], ["prepare", "draft"]);
      const accepted = entries.find((entry) => entry.continuation);
      assert.deepEqual(accepted.continuation, {
        reason: "interruption",
        from:
          runId === ids[0]
            ? { name: "prepare", attempt: prepare.journalId }
            : { name: "prepare" },
        target: "draft",
      });
      assert.equal(accepted.attempt, undefined);
      assert.ok(accepted.journalId < draft.journalId);
      assert.ok(
        entries.every(
          (entry, index) =>
            entry.runId === runId &&
            (!index || entries[index - 1].journalId < entry.journalId),
        ),
      );
      assert.equal(
        (await reopened.listExecutions({ runId })).entries.length,
        1,
      );
    }
  } finally {
    await reader.close();
    await reopened.close();
  }
});

test("accepting continuation creates no attempt if the next Step never starts", async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",steps:[{name:"draft",exec:{fn:()=>{throw new Error("first failure")}}}]};`,
  });
  const { runId } = await start();
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  const { data, runs } = await openDataResources({ dataDir });
  try {
    db.exec(`CREATE TRIGGER stop_before_start BEFORE INSERT ON run_events
      WHEN json_extract(NEW.record,'$.type') = 'step' AND json_extract(NEW.record,'$.data.action') = 'started'
      BEGIN SELECT RAISE(FAIL, 'cannot start Step'); END`);
    await kernel.resumeRun(runId);
    assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
    const { entries } = runs.journal(runId);
    const starts = entries.filter(
      (entry) => entry.type === "step" && entry.data.action === "started",
    );
    assert.equal(starts.length, 1);
    const accepted = entries.find((entry) => entry.journal?.continuation);
    assert.deepEqual(accepted.journal.continuation, {
      reason: "failure",
      from: { name: "draft", attempt: starts[0].sequence },
      target: "draft",
    });
    assert.equal((await kernel.listExecutions({ runId })).entries.length, 1);
  } finally {
    db.close();
    await data.close();
  }
});

test("a rejected Journal append rolls back the EXE, its events and the Run update", async (t) => {
  const { kernel, dataDir, start, installation } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",steps:[{name:"wait",
      exec:{async fn(_,ctx){await ctx.user.ask({question:"Wait?",mode:"confirm"})}}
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
    const events = await data.listEvents(id);
    const journal = runs.journal(runId);
    db.exec(`CREATE TRIGGER reject_append BEFORE INSERT ON run_events
      WHEN json_extract(NEW.record,'$.type') = 'execution'
      BEGIN SELECT RAISE(FAIL, 'rejected Journal append'); END`);
    assert.throws(
      () =>
        runs.createExecution({
          runId,
          mode: "run",
          kind: "code",
          package: installation.package,
        }),
      /rejected Journal append/,
    );
    assert.throws(
      () =>
        runs.completeExecution(runId, id, { result: { status: "succeeded" } }),
      /rejected Journal append/,
    );
    assert.deepEqual(await data.listExecutions({ runId }), executions);
    assert.deepEqual(await data.listEvents(id), events);
    assert.deepEqual(await data.getRun(runId), run);
    assert.deepEqual(runs.journal(runId), journal);
  } finally {
    db.exec("DROP TRIGGER IF EXISTS reject_append");
    db.close();
    await data.close();
    await kernel.cancelRun(runId);
    await kernel.waitRun(runId);
  }
});
