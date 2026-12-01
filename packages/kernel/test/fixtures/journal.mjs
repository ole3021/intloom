import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { rebuildRun } from "../../dist/runs/rebuild.js";

export async function assertJournalRebuild(kernel, runId) {
  const db = new DatabaseSync(":memory:");
  try {
    db.prepare("ATTACH DATABASE ? AS original").run(
      join(kernel.dataDir, "system.sqlite"),
    );
    db.exec(`BEGIN;
      CREATE TABLE run_events AS SELECT * FROM original.run_events;
      CREATE TABLE run_journal_baselines AS SELECT * FROM original.run_journal_baselines;
      COMMIT; DETACH DATABASE original`);
    const rebuilt = rebuildRun(db, runId);
    assert.deepEqual(rebuilt.run, await kernel.getRun(runId));
    assert.deepEqual(rebuilt.state, (await kernel.getRunState(runId)).state);
    assert.deepEqual(
      rebuilt.executions,
      (await kernel.listExecutions({ runId, mode: "run" })).entries,
    );
  } finally {
    db.close();
  }
}
