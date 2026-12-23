import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { applicationOperations } from "../dist/operations.js";
import { decodeResult } from "../dist/protocol/decode.js";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";

test("readers preserve recorded package identities, questions and business values without the package or an execution-compatible manifest", async (t) => {
  const { start, kernel, directory, dataDir } = await runtimeFixture(t, {
    source: `export default {kind:"code",async fn(_,ctx){return (await ctx.user.ask({mode:"confirm",question:"Continue?"})).value}}`,
  });
  const { call } = applicationOperations(kernel, () => {});
  const ids = [];
  for (const value of [false, true, true]) {
    const { runId } = await start();
    const {
      data: { questionId },
    } = await interaction(kernel, runId);
    await kernel.submitAnswer(questionId, { status: "answered", value });
    await kernel.waitRun(runId);
    ids.push({ runId, questionId });
  }
  const [{ runId, questionId }, bad, good] = ids;
  await rm(directory, { recursive: true });
  const db = new DatabaseSync(join(dataDir, "system.sqlite"));
  t.after(() => db.close());
  db.prepare(
    "UPDATE runs SET record=json_set(record,'$.loom.loomProtocol','0.5') WHERE run_id=?",
  ).run(runId);
  db.prepare(
    "UPDATE run_events SET record=json_set(record,'$.data.loom.loomProtocol','0.5') WHERE run_id=? AND json_extract(record,'$.type')='created'",
  ).run(runId);
  db.prepare(
    "UPDATE runs SET record=json_set(record,'$.loom.source','unsupported') WHERE run_id=?",
  ).run(bad.runId);
  const added = db
    .prepare("INSERT INTO run_events(run_id,record) VALUES(?,?)")
    .run(
      runId,
      JSON.stringify({
        type: "removed",
        at: new Date().toISOString(),
        runId,
        data: { private: "not for clients" },
      }),
    );
  async function read(op, input) {
    return decodeResult(
      op,
      JSON.parse(JSON.stringify(await call(op, input))),
      input,
    );
  }
  const first = await read("runs", { limit: 2 });
  assert.deepEqual(
    first.entries.map((r) => r.runId),
    [runId],
  );
  assert.equal(first.entries[0].loom.loomProtocol, "0.5");
  assert.deepEqual(first.issues, [
    { runId: bad.runId, reason: "unsupported-record" },
  ]);
  assert.equal(
    (await read("runs", { limit: 2, cursor: first.nextCursor })).entries[0]
      .runId,
    good.runId,
  );
  const state = (await read("state", { runId })).snapshot.state;
  assert.equal(state.loom.loomProtocol, "0.5");
  assert.equal(
    (await read("question", { questionId })).question.answer.value,
    false,
  );
  assert.equal((await read("result", { runId })).outcome.value, false);
  const history = await read("history", { runId });
  const entry = await read("historyDetail", {
    runId,
    historyId: history.entries[0].historyId,
  });
  assert.deepEqual(entry.entry.data.loom, state.loom);
  assert.equal(history.entries.at(-1).type, "unavailable");
  assert.equal(history.entries.at(-1).historyId, added.lastInsertRowid);
  await assert.rejects(
    read("historyDetail", { runId, historyId: added.lastInsertRowid }),
    (error) => error.details?.reason === "unsupported-record",
  );
  assert.ok(!JSON.stringify(history).includes("not for clients"));
  assert.ok(
    history.entries.some(
      (item) => item.type === "answer" && item.status === "accepted",
    ),
  );
  await assert.rejects(kernel.startRun({ loom: state.loom, input: {} }));
});
