import assert from "node:assert/strict";
import { mkdir, readFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  applyRunStateUpdate,
  openKernel,
  openKernelData,
} from "../dist/index.js";
import { fixture } from "./fixtures/data.mjs";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";
import { assertJournalRebuild } from "./fixtures/journal.mjs";

test("Run phase and event roll back together if an event write fails", {
  timeout: 20_000,
}, async (t) => {
  const { dataDir, kernel, start } = await runtimeFixture(t, {
    source: `export default { async fn(_, context) { await context.user.ask({ question: "Wait", mode: "confirm" }); } };`,
  });
  const { runId } = await start();
  await interaction(kernel, runId);
  const before = await kernel.getRun(runId);
  const events = await kernel.listRunEvents(runId);
  const database = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    database.exec(
      "CREATE TRIGGER fail_run_events BEFORE INSERT ON run_events BEGIN SELECT RAISE(FAIL, 'injected Run event failure'); END",
    );
    await assert.rejects(kernel.cancelRun(runId), /injected Run event/);
    assert.deepEqual(await kernel.getRun(runId), before);
    assert.deepEqual(await kernel.listRunEvents(runId), events);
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

test("a rejected answer commit neither delivers the answer nor grants the requested operation", {
  timeout: 20_000,
}, async (t) => {
  const { dataDir, kernel, root, start } = await runtimeFixture(t, {
    source: `export default { async fn(input, ctx) {
      let validations = 0;
      const answer = await ctx.user.ask({mode:"text",question:"Name?",
        schema:z.string().transform(v => v.trim() + ":" + ++validations)});
      try { await ctx.fs.write({path:input.prompt, content:answer.value}); }
      catch (error) { if (error.type !== "authorization") throw error; }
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
      const history = await kernel.listRunEvents(runId);
      db.exec(`CREATE TRIGGER fail_answer BEFORE INSERT ON run_events
        WHEN json_extract(NEW.record,'$.type') = 'answer' BEGIN SELECT RAISE(FAIL, 'answer not committed'); END`);
      try {
        await assert.rejects(kernel.submitAnswer(id, answer));
        assert.deepEqual(await kernel.getRunState(runId), before);
        assert.deepEqual(await kernel.listRunEvents(runId), history);
      } finally {
        db.exec("DROP TRIGGER fail_answer");
      }
    }
    await rejectCommit(question.data.id, {
      status: "answered",
      value: "wrong",
    });
    const submissions = await Promise.allSettled([
      kernel.submitAnswer(question.data.id, {
        status: "answered",
        value: " first ",
      }),
      kernel.submitAnswer(question.data.id, {
        status: "answered",
        value: " second ",
      }),
    ]);
    assert.equal(
      submissions.filter((item) => item.status === "fulfilled").length,
      1,
    );
    const authorization = await interaction(
      kernel,
      runId,
      question.cursor,
      (item) => item.kind === "authorization",
    );
    await rejectCommit(authorization.data.id, "once");
    await kernel.submitAnswer(authorization.data.id, "deny");
    const result = await kernel.waitRun(runId);
    assert.equal(result.execution.status, "succeeded");
    assert.equal(
      result.value,
      submissions[0].status === "fulfilled" ? "first:2" : "second:3",
    );
    await assert.rejects(readFile(outside), { code: "ENOENT" });
    const answers = (await kernel.listRunEvents(runId)).entries.filter(
      (item) => item.type === "answer",
    );
    assert.deepEqual(
      answers.map((item) => item.data.id),
      [question.data.id, authorization.data.id],
    );
    assert.ok(answers[0].sequence < authorization.sequence);
  } finally {
    db.close();
  }
});

test("interruption during finalization retains the committed cancellation and cannot reopen the Workflow", {
  timeout: 20_000,
}, async (t) => {
  const { dataDir, directory, kernel, start } = await runtimeFixture(t, {
    local: true,
    entryKind: "workflow",
    source: `export default {kind:"workflow", steps:[{name:"decide",exec:{async fn(_,ctx){ await ctx.user.ask({mode:"confirm",question:"Continue?"}); }}}]};`,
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
    await kernel.close();
  }
  await rename(directory, `${directory}-moved`);
  const reopened = await openKernel({ dataDir });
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
      finished.interactions.find((item) => item.id === question.data.id).status,
      "cancelled",
    );
    assert.equal((await reopened.listExecutions({ runId })).entries.length, 1);
    const { entries } = await reopened.listRunEvents(runId);
    assert.deepEqual(
      entries
        .filter((item) => item.type === "step")
        .map((item) => item.data.action),
      ["started", "stopped"],
    );
  } finally {
    await reopened.close();
  }
});

for (const command of ["resumeRun", "finalizeInterruptedRun"]) {
  test(`${command} settles the committed terminal Step after the original build is moved`, {
    timeout: 20_000,
  }, async (t) => {
    const { dataDir, directory, kernel, start } = await runtimeFixture(t, {
      local: true,
      entryKind: "workflow",
      source: `export default {kind:"workflow",steps:[{name:"end",exec:{async fn(_,ctx){await ctx.user.ask({mode:"confirm",question:"Finish?"});return "approved"}}}]};`,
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
      await kernel.submitAnswer(question.data.id, {
        status: "answered",
        value: true,
      });
      await waiting;
      assert.equal((await kernel.getRun(runId)).workflow.next, null);
      snapshot = await kernel.getRunState(runId);
      await kernel.close();
      db.exec("DROP TRIGGER fail_terminal");
      // Exercise a v7 baseline at an unfinished Run, then append native facts after upgrading.
      if (command === "resumeRun")
        db.exec(
          "DROP TABLE run_journal_baselines; ALTER TABLE run_events DROP COLUMN material; PRAGMA user_version=7",
        );
    } finally {
      db.close();
    }
    await rename(directory, `${directory}-moved`);
    const recovered = await openKernel({ dataDir });
    try {
      await recovered[command](runId, { processesStopped: true });
      const { result } = await recovered.getRunResult(runId);
      assert.equal(result.execution.status, "succeeded");
      assert.deepEqual(result.value, { data: "approved" });
      const finished = await recovered.getRunState(runId);
      for await (const update of recovered.observeRunState(runId, {
        cursor: snapshot.cursor,
        signal: AbortSignal.timeout(10_000),
      })) {
        snapshot = applyRunStateUpdate(snapshot, update);
        if (snapshot.revision === finished.revision) break;
      }
      assert.deepEqual(snapshot, finished);
      const { entries } = await recovered.listRunJournal(runId);
      assert.deepEqual(
        entries.filter((f) => f.type === "step").map((f) => f.action),
        ["started", "committed"],
      );
      await assertJournalRebuild(recovered, runId);
    } finally {
      await recovered.close();
    }
  });
}
