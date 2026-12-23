import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { stat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openDataResources, openKernelData } from "../dist/data.js";
import { records } from "../dist/executions/records.js";
import { systemSchema } from "../dist/persistence/schema.js";
import { mergeRunStateUpdate } from "../dist/protocol/event.js";
import { runRecords } from "../dist/runs/records.js";
import { rebuildRun } from "../dist/runs/rebuild.js";
import { runStateStream } from "../dist/runs/state/stream.js";
import { fixture } from "./fixtures/data.mjs";

function initialRun(directory, name = "@fixture/records") {
  const at = new Date().toISOString();
  return {
    runId: randomUUID(),
    loom: {
      name,
      source: "local-build",
      directory,
      version: "1.0.0",
      loomProtocol: "0.8",
    },
    owner: { id: randomUUID(), pid: process.pid },
    workDir: directory,
    tempDir: directory,
    entryKind: "code",
    input: {},
    phase: "running",
    createdAt: at,
    updatedAt: at,
    processes: [],
    questions: [],
    files: [],
    cleanupFailures: [],
  };
}

function question(executionId) {
  const at = new Date().toISOString();
  return {
    questionId: randomUUID(),
    kind: "question",
    executionId,
    status: "pending",
    createdAt: at,
    updatedAt: at,
    question: { mode: "confirm", question: "Continue?" },
    issues: [],
  };
}

test("question updates grow linearly, replay in order and match complete snapshots", async (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(systemSchema);
  const dir = import.meta.dirname;
  const runs = runRecords(db, dir, records(db, dir));
  const stream = runStateStream(db, dir, runs, new AbortController().signal);
  let firstBytes;
  for (const count of [50, 100, 1000]) {
    const { runId } = runs.create(initialRun(dir));
    const { executionId } = runs.createExecution(runId, { kind: "code" });
    let snapshot = stream.snapshot(runId);
    const ids = [];
    for (let i = 0; i < count; i++) {
      const pending = question(executionId);
      const { questionId } = pending;
      ids.push(questionId);
      runs.question(runId, pending);
      runs.answer(runId, {
        questionId,
        answer: { status: "answered", value: true },
        accepted: { status: "answered", value: true },
        result: { status: "accepted" },
      });
    }
    const current = stream.snapshot(runId);
    assert.deepEqual(
      current.state.recordedQuestions.map((q) => q.questionId),
      ids,
    );
    assert.deepEqual(current.state.questions, []);
    const { bytes } = db
      .prepare(
        "SELECT sum(length(CAST(change AS BLOB))) AS bytes FROM run_state_updates WHERE run_id=? AND json_type(change,'$.question')='object'",
      )
      .get(runId);
    firstBytes ??= bytes;
    assert.ok(bytes > 0 && bytes <= ((firstBytes * count) / 50) * 1.15);
    let updates = 0;
    for await (const event of stream.observe(runId, {
      cursor: snapshot.cursor,
      signal: AbortSignal.timeout(10000),
    })) {
      if (event.updateState) {
        const { change } = event.updateState;
        assert.equal(change.question.questionId, ids[Math.floor(updates / 2)]);
        assert.equal(
          change.question.status,
          updates % 2 ? "answered" : "pending",
        );
        assert.equal(change.set.recordedQuestions, undefined);
        assert.equal(change.set.questions, undefined);
        snapshot = mergeRunStateUpdate(snapshot, event.updateState);
        updates++;
      }
      if (event.cursor === current.cursor) break;
    }
    assert.equal(updates, 2 * count);
    assert.equal(snapshot.revision, current.revision);
    assert.deepEqual(snapshot.state, current.state);
    assert.deepEqual(rebuildRun(db, runId).state, current.state);
  }
});

test("history pages stop at the snapshot, follow history-only writes and resume without duplication", async (t) => {
  const { root, dataDir } = await fixture(t);
  const { data, runs } = await openDataResources({ dataDir });
  t.after(() => data.close());
  const { runId } = runs.create(initialRun(root));
  const boundary = {
    type: "boundary",
    data: { boundary: "code.fn", outcome: { status: "started" } },
  };
  for (let i = 0; i < 105; i++) runs.recordFact(runId, boundary);
  const snapshot = await data.getRunState(runId);
  const expected = await data.listHistory(runId);
  runs.recordFact(runId, boundary);
  const first = await data.historyPage(runId, { through: snapshot.cursor });
  assert.equal(first.entries.length, 100);
  const frozen = await data.historyPage(runId);
  runs.recordFact(runId, boundary);
  const rest = await data.historyPage(runId, { cursor: first.nextCursor });
  assert.deepEqual([...first.entries, ...rest.entries], expected);
  assert.equal(rest.nextCursor, undefined);
  assert.equal(
    (await data.historyPage(runId, { cursor: frozen.nextCursor })).entries
      .length,
    7,
  );
  const other = runs.create(initialRun(root));
  await assert.rejects(
    data.historyPage(other.runId, { through: snapshot.cursor }),
    /query/,
  );
  await assert.rejects(
    data.historyPage(other.runId, { cursor: first.nextCursor }),
    /query/,
  );
  await assert.rejects(
    data.historyPage(runId, {
      cursor: frozen.nextCursor,
      through: snapshot.cursor,
    }),
    /snapshot/,
  );
  await assert.rejects(data.historyPage(runId, { limit: 0 }));
  for await (const firstEvent of data.subscribeRunState(runId, {
    cursor: snapshot.cursor,
    signal: AbortSignal.timeout(2000),
  })) {
    assert.equal(firstEvent.updateState, undefined);
    assert.ok(firstEvent.entry.historyId > expected.at(-1).historyId);
    const tail = await data.getRunState(runId);
    for await (const event of data.subscribeRunState(runId, {
      cursor: firstEvent.cursor,
      signal: AbortSignal.timeout(2000),
    })) {
      assert.equal(event.cursor, tail.cursor);
      assert.ok(event.entry.historyId > firstEvent.entry.historyId);
      break;
    }
    break;
  }
});

test("opening a reader never creates or upgrades a database, including while a writer holds a reservation", async (t) => {
  const { root, dataDir } = await fixture(t);
  await assert.rejects(openKernelData({ dataDir }), { code: "ENOENT" });
  await assert.rejects(stat(dataDir), { code: "ENOENT" });
  const { runs, data } = await openDataResources({ dataDir });
  const { runId } = runs.create(initialRun(root));
  const { executionId } = runs.createExecution(runId, { kind: "code" });
  const pending = question(executionId);
  runs.question(runId, pending);
  await data.close();
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  t.after(() => db.close());
  db.exec("PRAGMA user_version=13");
  await assert.rejects(openKernelData({ dataDir }), /schema version: 13/);
  assert.equal(db.prepare("PRAGMA user_version").get().user_version, 13);
  await assert.rejects(openDataResources({ dataDir }), /schema version: 13/);
  db.exec("PRAGMA user_version=17");
  const host = await openDataResources({ dataDir });
  t.after(() => host.data.close());
  assert.deepEqual(host.runs.findQuestion(pending.questionId), {
    runId,
    question: pending,
  });
  const next = host.runs.create(
    initialRun(root, "@fixture/second"),
    randomUUID(),
    true,
  );
  const shared = (await host.data.listHistory(next.runId)).at(-1);
  assert.equal(shared.type, "shared-work-dir");
  assert.deepEqual(
    (await host.data.getHistoryEntry(shared.historyId)).data.looms,
    ["@fixture/records"],
  );
  db.exec("BEGIN IMMEDIATE");
  try {
    const reader = await openKernelData({ dataDir });
    try {
      assert.deepEqual((await reader.getRun(runId)).questions, [pending]);
    } finally {
      await reader.close();
    }
  } finally {
    db.exec("ROLLBACK");
  }
});

test("question, directory and request lookups use indexes and Run history alone reconstructs agent execution", async (t) => {
  const { root, dataDir } = await fixture(t);
  const { runs, data } = await openDataResources({ dataDir });
  t.after(() => data.close());
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  t.after(() => db.close());
  assert.equal(
    db.prepare("SELECT 1 FROM sqlite_schema WHERE name='events'").get(),
    undefined,
  );
  const { runId } = runs.create(
    { ...initialRun(root), entryKind: "agent" },
    randomUUID(),
  );
  const { executionId } = runs.createExecution(runId, { kind: "agent" });
  runs.recordToolCall(executionId, {
    callId: randomUUID(),
    name: "lookup",
    status: "running",
    startedAt: new Date().toISOString(),
  });
  runs.recordFact(runId, {
    type: "agent-receipt",
    data: {
      executionId,
      facts: { model: "test", usage: { totalTokens: 120 } },
    },
  });
  runs.completeExecution(runId, executionId, {
    result: { status: "succeeded" },
  });
  const rebuilt = rebuildRun(db, runId);
  assert.deepEqual(rebuilt.run, await data.getRun(runId));
  assert.deepEqual(rebuilt.executions, [await data.getExecution(executionId)]);
  assert.equal(rebuilt.executions[0].toolCalls[0].status, "interrupted");
  assert.deepEqual(rebuilt.state, (await data.getRunState(runId)).state);
  for (const query of [
    "SELECT run_id,record FROM run_questions WHERE question_id=?",
    "SELECT DISTINCT loom_id FROM run_directories WHERE work_dir=? AND scope<>?",
    "SELECT run_id FROM run_receipts WHERE request_id=?",
    "SELECT record FROM run_events WHERE run_id=? AND json_extract(record,'$.type')='execution' AND json_extract(record,'$.data.action')='created' AND json_extract(record,'$.data.executionId')=? ORDER BY sequence DESC LIMIT 1",
  ]) {
    const plans = db.prepare(`EXPLAIN QUERY PLAN ${query}`).all();
    assert.ok(
      plans.some(({ detail }) => /SEARCH .*USING .*INDEX/.test(detail)),
      JSON.stringify(plans),
    );
  }
});

test("a database with an older live owner is refused before any existing records or schema change", async (t) => {
  const { root, dataDir } = await fixture(t);
  const first = await openDataResources({ dataDir });
  t.after(() => first.data.close());
  const run = initialRun(root);
  first.runs.claim(run.owner);
  first.runs.create(run);
  const pending = question(
    first.runs.createExecution(run.runId, { kind: "code" }).executionId,
  );
  first.runs.question(run.runId, pending);
  const path = join(dataDir, "system.sqlite");
  const db = new DatabaseSync(path);
  t.after(() => db.close());
  db.exec("PRAGMA user_version=13");
  const before = await readFile(path);
  await assert.rejects(openDataResources({ dataDir }), /schema version: 13/);
  assert.deepEqual(await readFile(path), before);
  assert.equal(db.prepare("PRAGMA user_version").get().user_version, 13);
  first.runs.release(run.owner);
  await first.data.close();
  db.exec("PRAGMA user_version=17");
  const upgraded = await openDataResources({ dataDir });
  t.after(() => upgraded.data.close());
  assert.deepEqual(upgraded.runs.findQuestion(pending.questionId), {
    runId: run.runId,
    question: pending,
  });
});

test("existence checks and request preflight agree with the admission transaction", async (t) => {
  const { root, dataDir } = await fixture(t);
  const { runs, data } = await openDataResources({ dataDir });
  t.after(() => data.close());
  const requestId = randomUUID();
  const run = initialRun(root);
  assert.equal(runs.exists(run.runId), false);
  runs.checkRequest(requestId);
  runs.create(run, requestId);
  assert.equal(runs.exists(run.runId), true);
  const conflict = {
    type: "validation",
    details: { requestId, runId: run.runId },
  };
  assert.throws(() => runs.checkRequest(requestId), conflict);
  const duplicate = initialRun(root);
  assert.throws(() => runs.create(duplicate, requestId), conflict);
  assert.equal(runs.exists(duplicate.runId), false);
});
