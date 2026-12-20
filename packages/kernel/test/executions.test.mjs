import { downgradeToV13 } from "./fixtures/legacy-data.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openDataResources } from "../dist/data.js";
import { fixture, kernelUrl } from "./fixtures/data.mjs";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";

test("opening v8 records renames EXE identities without renaming Loom data or inventing Runs", async (t) => {
  const { dataDir } = await fixture(t);
  const { data: initial } = await openDataResources({ dataDir });
  await initial.close();
  const exeId = randomUUID();
  const input = { executionId: "business ID", journal: { execution: 42 } };
  const legacy = {
    executionId: exeId,
    mode: "chat",
    package: { name: "@fixture/report", version: "1.0.0" },
    kind: "code",
    input,
    createdAt: new Date().toISOString(),
  };
  const patch = {
    ...legacy,
    executionId: randomUUID(),
    mode: "patch",
    patchId: "PCH-0001",
    runId: randomUUID(),
  };
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  try {
    downgradeToV13(db);
    const insert =
      db.prepare(`INSERT INTO executions (execution_id, mode, run_id, loom_id, version, status, record)
      VALUES (?, ?, ?, '@fixture/report', '1.0.0', 'recorded', ?)`);
    insert.run(exeId, "chat", null, JSON.stringify(legacy));
    insert.run(patch.executionId, "patch", patch.runId, JSON.stringify(patch));
    db.prepare("INSERT INTO events (execution_id, record) VALUES (?, ?)").run(
      exeId,
      JSON.stringify({
        type: "recorded",
        at: legacy.createdAt,
        executionId: exeId,
        data: legacy,
      }),
    );
    db.exec(
      "ALTER TABLE runs DROP COLUMN process_tracking; DROP TABLE settings; DROP INDEX state_update_fact; ALTER TABLE run_state_updates DROP COLUMN history_id; PRAGMA user_version = 8",
    );
  } finally {
    db.close();
  }
  const { data: kernel } = await openDataResources({ dataDir });
  t.after(() => kernel.close());
  const migrated = new DatabaseSync(join(dataDir, "system.sqlite"));
  t.after(() => migrated.close());
  const read = migrated.prepare(
    "SELECT record FROM executions WHERE execution_id=?",
  );
  const exeRecord = JSON.parse(read.get(exeId).record);
  assert.equal(exeRecord.exeId, exeId);
  assert.equal(Object.hasOwn(exeRecord, "executionId"), false);
  assert.deepEqual(exeRecord.input, input);
  const event = JSON.parse(
    migrated
      .prepare("SELECT record FROM events WHERE execution_id=?")
      .get(exeId).record,
  );
  assert.equal(event.exeId, exeId);
  assert.deepEqual(event.data, exeRecord);
  assert.equal(await kernel.getExe(exeId), undefined);
  assert.deepEqual((await kernel.listExes()).entries, []);
  await assert.rejects(kernel.listExes({ mode: "patch" }));
  const stored = JSON.parse(read.get(patch.executionId).record);
  assert.equal(stored.exeId, patch.executionId);
  assert.equal(stored.patchId, patch.patchId);
  assert.equal(stored.runId, patch.runId);
  assert.deepEqual((await kernel.listRuns()).entries, []);
});

test("real invocations, filtered pagination and event positions survive process reopening", async (t) => {
  const { kernel, dataDir, loom, start } = await runtimeFixture(t, {
    source: `export default {kind:"code", async fn({prompt}, ctx) {
      if (prompt === "wait") await ctx.user.ask({mode:"confirm", question:"Finish?"});
      if (prompt === "fail") throw new Error("Evidence failed");
      return null;
    }};`,
  });
  const first = await start({ prompt: "succeed" });
  assert.equal(
    (await kernel.waitRun(first.runId)).execution.status,
    "succeeded",
  );
  const [exe] = (await kernel.listExes({ runId: first.runId })).entries;
  const second = await start({ prompt: "fail" });
  const failed = await kernel.waitRun(second.runId);
  assert.equal(failed.execution.status, "failed");
  const third = await start({ prompt: "wait" });
  await interaction(kernel, third.runId);
  const page = await kernel.listExes({ loomId: loom.name, limit: 1 });
  assert.deepEqual(page.entries, [exe]);
  const rest = await kernel.listExes({
    loomId: loom.name,
    cursor: page.nextCursor,
  });
  assert.deepEqual(
    rest.entries.map(({ runId }) => runId),
    [second.runId, third.runId],
  );
  assert.deepEqual(
    (await kernel.listExes({ status: "recorded" })).entries.map(
      ({ runId }) => runId,
    ),
    [third.runId],
  );
  assert.deepEqual(
    (await kernel.listExes({ status: "failed" })).entries[0].completion.result,
    failed.execution,
  );
  await assert.rejects(
    kernel.listExes({ status: "recorded", cursor: page.nextCursor }),
    /query/,
  );
  const history = await kernel.listHistory(first.runId);
  assert.deepEqual(
    history.filter((item) => item.type === "exe").map((item) => item.action),
    ["created", "completed"],
  );
  await kernel.stop();
  const output = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `import { startServer } from ${JSON.stringify(kernelUrl)};
       const data = await startServer({ dataDir: process.argv[1] });
       console.log(JSON.stringify({
         record: await data.getExe(process.argv[2]),
         history: await data.listHistory(process.argv[3])
       }));
       await data.stop();`,
      dataDir,
      exe.exeId,
      first.runId,
    ],
    { encoding: "utf8" },
  );
  const persisted = JSON.parse(output);
  assert.deepEqual(persisted.record, exe);
  assert.deepEqual(persisted.history, history);
});

test("state and events roll back together when the event write fails", async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    source: `export default {kind:"code", async fn(_,ctx){await ctx.user.ask({mode:"confirm",question:"Finish?"});}};`,
  });
  const { runId } = await start();
  const question = await interaction(kernel, runId);
  const { data, runs } = await openDataResources({ dataDir });
  const database = new DatabaseSync(join(dataDir, "system.sqlite"));
  const [exe] = (await kernel.listExes({ runId })).entries;
  try {
    assert.throws(
      () => runs.createExe(randomUUID(), { kind: "code" }),
      /Run does not exist/,
    );
    database.exec(
      "CREATE TRIGGER fail_events BEFORE INSERT ON run_events BEGIN SELECT RAISE(FAIL, 'injected event failure'); END",
    );
    assert.throws(
      () =>
        runs.completeExe(runId, exe.exeId, { result: { status: "succeeded" } }),
      /injected/,
    );
    assert.throws(() => runs.createExe(runId, { kind: "code" }), /injected/);
    assert.deepEqual((await data.listExes({ runId })).entries, [exe]);
    assert.equal(
      (await data.listHistory(runId)).filter((item) => item.type === "exe")
        .length,
      1,
    );
  } finally {
    database.exec("DROP TRIGGER IF EXISTS fail_events");
    database.close();
    await data.close();
  }
  await kernel.submitAnswer(question.data.questionId, {
    status: "answered",
    value: true,
  });
  assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
  assert.equal(
    (await kernel.listHistory(runId)).filter((item) => item.type === "exe")
      .length,
    2,
  );
});
