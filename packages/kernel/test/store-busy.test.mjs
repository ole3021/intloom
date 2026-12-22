import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { loomDataKey, loomDirectory } from "../dist/paths.js";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";

test("Code receives a store-stage LoomError when a Loom KV write is blocked", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start, dataDir, loom } = await runtimeFixture(t, {
    source: `export default { kind: "code", async fn(_, c) {
      await c.storage.set("count", 1,{scope:"loom"});
      await c.user.ask({ mode: "confirm", question: "Update count?" });
      try {
        await c.storage.set("count", 2,{scope:"loom"});
      } catch (error) {
        return {
          name: error.name, type: error.type, details: error.details,
          count: await c.storage.get("count",{scope:"loom"})
        };
      }
    } };`,
  });
  const { runId } = await start();
  const { data } = await interaction(kernel, runId);
  // Wait until the store is open so the lock blocks the write, not schema setup.
  const directory = loomDirectory(dataDir, loomDataKey(loom));
  const db = new DatabaseSync(join(directory, "store.sqlite"));
  try {
    db.exec("BEGIN IMMEDIATE");
    await kernel.submitAnswer(data.questionId, {
      status: "answered",
      value: true,
    });
    const { execution, value } = await kernel.waitRun(runId);
    assert.deepEqual(execution, { status: "succeeded" });
    assert.equal(value?.name, "LoomError");
    assert.equal(value.type, "internal");
    assert.equal(value.details.stage, "store");
    assert.equal(value.details.sqliteCode, "SQLITE_BUSY");
    assert.equal(value.details.attempts, 1);
    assert.ok(Number.isFinite(value.details.elapsedMs));
    assert.equal(value.count, 1);
  } finally {
    db.close();
  }
});
