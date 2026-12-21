import { downgradeToV13, downgradeToV14 } from "./fixtures/legacy-data.mjs";
import assert from "node:assert/strict";
import { mkdir, readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openKernelData } from "../dist/data.js";
import { startServer } from "../dist/diagnostics.js";
import { mergeRunStateUpdate } from "../dist/index.js";
import { fixture } from "./fixtures/data.mjs";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";
import { assertHistoryRebuild } from "./fixtures/history.mjs";

test("upgrading schema 14 preserves Run, answers, history, receipts and EXEs", async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    source: `export default {kind:"code",async fn(_,ctx){return (await ctx.user.ask({mode:"text",question:"Name?"})).value}}`,
  });
  const { runId, requestId } = await start();
  const { data } = await interaction(kernel, runId);
  await kernel.submitAnswer(data.questionId, {
    status: "answered",
    value: "Ada",
  });
  await kernel.waitRun(runId);
  const run = await kernel.getRun(runId);
  const history = await kernel.listHistory(runId);
  await kernel.stop();
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  downgradeToV14(db);
  db.close();
  const next = await startServer({ dataDir });
  try {
    assert.equal(await next.receipt(requestId), runId);
    assert.deepEqual(await next.getRun(runId), run);
    assert.deepEqual(await next.listHistory(runId), history);
    await assertHistoryRebuild(next, runId);
  } finally {
    await next.stop();
  }
});

test("Run phase and event roll back together if an event write fails", {
  timeout: 20_000,
}, async (t) => {
  const { dataDir, kernel, start } = await runtimeFixture(t, {
    source: `export default { kind: "code", async fn(_, context) { await context.user.ask({ question: "Wait", mode: "confirm" }); } };`,
  });
  const { runId } = await start();
  await interaction(kernel, runId);
  const before = await kernel.getRun(runId);
  const events = await kernel.listHistory(runId);
  const database = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    database.exec(
      "CREATE TRIGGER fail_run_events BEFORE INSERT ON run_events BEGIN SELECT RAISE(FAIL, 'injected Run event failure'); END",
    );
    await assert.rejects(kernel.cancelRun(runId), /injected Run event/);
    assert.deepEqual(await kernel.getRun(runId), before);
    assert.deepEqual(await kernel.listHistory(runId), events);
    database.exec("DROP TRIGGER fail_run_events");
    await kernel.cancelRun(runId);
    assert.equal((await kernel.waitRun(runId)).execution.status, "cancelled");
  } finally {
    database.close();
  }
});

test("old system databases are refused without modifying user records or schema", async (t) => {
  for (const version of [1, 2, 3]) {
    await t.test(`schema ${version}`, async (t) => {
      const { dataDir } = await fixture(t);
      await mkdir(dataDir);
      const path = join(dataDir, "system.sqlite");
      const database = new DatabaseSync(path);
      database.exec(
        `CREATE TABLE history (record TEXT NOT NULL); INSERT INTO history VALUES ('keep'); PRAGMA user_version = ${version};`,
      );
      database.close();
      const before = await readFile(path);
      await assert.rejects(
        openKernelData({ dataDir }),
        /Unsupported database schema version/,
      );
      assert.deepEqual(await readFile(path), before);
    });
  }
});

test("a rejected answer commit does not deliver the answer or run the subsequent write", {
  timeout: 20_000,
}, async (t) => {
  const { dataDir, kernel, root, start } = await runtimeFixture(t, {
    source: `export default { kind: "code", async fn(input, ctx) {
      let validations = 0;
      const answer = await ctx.user.ask({mode:"text",question:"Name?",
        schema:z.string().transform(async v => v.trim() + ":" + ++validations)});
      await ctx.fs.write({path:input.prompt, content:answer.value});
      return answer.value;
    } };`,
  });
  const outside = join(root, "external.txt");
  const { runId } = await start({ prompt: outside });
  const question = await interaction(kernel, runId);
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    async function rejectCommit(id, answer) {
      const before = await kernel.getRunState(runId);
      const history = await kernel.listHistory(runId);
      db.exec(`CREATE TRIGGER fail_answer BEFORE INSERT ON run_events
        WHEN json_extract(NEW.record,'$.type') = 'answer' BEGIN SELECT RAISE(FAIL, 'answer not committed'); END`);
      try {
        await assert.rejects(kernel.submitAnswer(id, answer));
        assert.deepEqual(await kernel.getRunState(runId), before);
        assert.deepEqual(await kernel.listHistory(runId), history);
      } finally {
        db.exec("DROP TRIGGER fail_answer");
      }
    }
    await rejectCommit(question.data.questionId, {
      status: "answered",
      value: "wrong",
    });
    const submissions = await Promise.allSettled([
      kernel.submitAnswer(question.data.questionId, {
        status: "answered",
        value: " first ",
      }),
      kernel.submitAnswer(question.data.questionId, {
        status: "answered",
        value: " second ",
      }),
    ]);
    assert.equal(
      submissions.filter((item) => item.status === "fulfilled").length,
      1,
    );
    const result = await kernel.waitRun(runId);
    assert.equal(result.execution.status, "succeeded");
    assert.equal(
      result.value,
      submissions[0].status === "fulfilled" ? "first:2" : "second:3",
    );
    assert.equal(await readFile(outside, "utf8"), result.value);
    const answers = (await kernel.listHistory(runId)).filter(
      (item) => item.type === "answer",
    );
    assert.deepEqual(
      answers.map((item) => item.questionId),
      [question.data.questionId],
    );
    const { questions } = await kernel.getRun(runId);
    assert.equal(questions.length, 1);
    assert.deepEqual(questions[0].answer, {
      status: "answered",
      value: result.value,
    });
    const { data } = await kernel.getHistoryEntry(answers[0].historyId);
    assert.deepEqual(data.accepted, questions[0].answer);
    assert.notEqual(data.answer.value, data.accepted.value);
  } finally {
    db.close();
  }
});

test("interruption during finalization retains the committed cancellation and cannot reopen the Workflow", {
  timeout: 20_000,
}, async (t) => {
  const { dataDir, directory, kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow", steps:[{name:"decide",exec:{kind: "code", async fn(_,ctx){ await ctx.user.ask({mode:"confirm",question:"Continue?"}); }}}]};`,
  });
  const { runId } = await start();
  const question = await interaction(kernel, runId);
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    db.exec(`CREATE TRIGGER stop_before_terminal BEFORE UPDATE ON runs
      WHEN NEW.phase = 'finished' BEGIN SELECT RAISE(FAIL, 'terminal write stopped'); END`);
    await kernel.cancelRun(runId, "User stopped the review");
    await assert.rejects(kernel.waitRun(runId), /terminal write stopped/);
    assert.equal((await kernel.getRun(runId)).phase, "finalizing");
  } finally {
    db.exec("DROP TRIGGER IF EXISTS stop_before_terminal");
    db.close();
    await kernel.stop();
  }
  await rename(directory, `${directory}-moved`);
  const reopened = await startServer({ dataDir });
  try {
    const interrupted = await reopened.getRun(runId);
    assert.equal(interrupted.interruption.phase, "finalizing");
    assert.equal(interrupted.result, undefined);
    await assert.rejects(
      reopened.finalizeInterruptedRun(runId, { processesStopped: false }),
    );
    await assert.rejects(reopened.resumeRun(runId, { processesStopped: true }));
    const result = await reopened.finalizeInterruptedRun(runId, {
      processesStopped: true,
    });
    assert.equal(result.execution.status, "cancelled");
    assert.equal(result.execution.error.message, "User stopped the review");
    await assert.rejects(reopened.resumeRun(runId));
    const finished = await reopened.getRun(runId);
    assert.deepEqual(finished.interruption, interrupted.interruption);
    assert.equal(
      finished.questions.find(
        (item) => item.questionId === question.data.questionId,
      ).status,
      "cancelled",
    );
    assert.equal((await reopened.listExes({ runId })).entries.length, 1);
    const entries = await reopened.listHistory(runId);
    assert.deepEqual(
      entries.filter((item) => item.type === "step").map((item) => item.action),
      ["started", "stopped"],
    );
  } finally {
    await reopened.stop();
  }
});

for (const command of ["resumeRun", "finalizeInterruptedRun"]) {
  test(`${command} settles the committed terminal Step after the original build is moved`, {
    timeout: 20_000,
  }, async (t) => {
    const { dataDir, directory, kernel, start } = await runtimeFixture(t, {
      entryKind: "workflow",
      source: `export default {kind:"workflow",steps:[{name:"end",exec:{kind: "code", async fn(_,ctx){await ctx.user.ask({mode:"confirm",question:"Finish?"});return "approved"}}}]};`,
    });
    const { runId } = await start();
    const question = await interaction(kernel, runId);
    const db = new DatabaseSync(join(dataDir, "system.sqlite"));
    let snapshot;
    try {
      db.exec(
        "CREATE TRIGGER fail_terminal BEFORE UPDATE ON runs WHEN NEW.phase='finished' BEGIN SELECT RAISE(FAIL,'hold terminal'); END",
      );
      const waiting = assert.rejects(kernel.waitRun(runId), /hold terminal/);
      await kernel.submitAnswer(question.data.questionId, {
        status: "answered",
        value: true,
      });
      await waiting;
      assert.equal((await kernel.getRun(runId)).workflow.next, null);
      snapshot = await kernel.getRunState(runId);
      await kernel.stop();
      db.exec("DROP TRIGGER fail_terminal");
      // Exercise a v7 baseline at an unfinished Run, then append native facts after upgrading.
      if (command === "resumeRun") {
        downgradeToV13(db);
        db.exec(
          "ALTER TABLE runs DROP COLUMN process_tracking; DROP TABLE settings; DROP INDEX state_update_fact; ALTER TABLE run_state_updates DROP COLUMN history_id; DROP TABLE run_journal_baselines; ALTER TABLE run_events DROP COLUMN material; PRAGMA user_version=7",
        );
      }
    } finally {
      db.close();
    }
    await rename(directory, `${directory}-moved`);
    const recovered = await startServer({ dataDir });
    try {
      await recovered[command](runId, { processesStopped: true });
      const { result } = await recovered.getRunResult(runId);
      assert.equal(result.execution.status, "succeeded");
      assert.deepEqual(result.value, { data: "approved" });
      const finished = await recovered.getRunState(runId);
      for await (const { updateState: update } of recovered.subscribeRunState(
        runId,
        {
          cursor: snapshot.cursor,
          signal: AbortSignal.timeout(10_000),
        },
      )) {
        if (!update) continue;
        snapshot = mergeRunStateUpdate(snapshot, update);
        if (snapshot.revision === finished.revision) break;
      }
      assert.deepEqual(snapshot, finished);
      const entries = await recovered.listHistory(runId);
      assert.deepEqual(
        entries.filter((f) => f.type === "step").map((f) => f.action),
        ["started", "committed"],
      );
      await assertHistoryRebuild(recovered, runId);
    } finally {
      await recovered.stop();
    }
  });
}
