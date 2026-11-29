import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { openKernelData } from "../dist/index.js";
import { fixture } from "./fixtures/data.mjs";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";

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
