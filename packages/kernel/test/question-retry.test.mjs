import assert from "node:assert/strict";
import { test } from "node:test";
import { startServer } from "../dist/diagnostics.js";
import { assertHistoryRebuild } from "./fixtures/history.mjs";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";

test("a keyed answer survives an uncommitted Step, a worker exit and a new host", {
  timeout: 15_000,
}, async (t) => {
  const { kernel, dataDir, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(),steps:[{name:"edit",component:{kind:"code",async fn(_,c){
      const answer = await c.user.ask({key:"name",mode:"text",question:"Name?",context:"report-1",
        schema:z.string().trim().toUpperCase()});
      if (!await c.storage.get("attempted")) {
        await c.storage.set("attempted",true);
        throw Error("before commit");
      }
      return answer.value;
    }}}]};`,
  });
  const { runId } = await start();
  const {
    data: { questionId },
  } = await interaction(kernel, runId);
  await kernel.submitAnswer(questionId, {
    status: "answered",
    value: "  ada ",
  });
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  await kernel.stop();
  const next = await startServer({ dataDir });
  try {
    const [saved] = (await next.getRunState(runId)).state.recordedQuestions;
    assert.deepEqual(saved.answer, { status: "answered", value: "ADA" });
    await assert.rejects(
      next.submitAnswer(questionId, { status: "answered", value: "duplicate" }),
    );
    await next.resumeRun(runId);
    assert.equal((await next.waitRun(runId)).value, "ADA");
    assert.equal((await next.getRun(runId)).questions.length, 1);
    await assertHistoryRebuild(next, runId);
  } finally {
    await next.stop();
  }
});

test("changed business context or validation and unkeyed questions require a fresh answer", {
  timeout: 15_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.array(z.string()), steps:[{name:"review",component:{kind:"code",async fn(_,c) {
      const retry = await c.storage.get("retry");
      const values = [];
      for (const options of [
        {key:"action", context:retry ? "report-b" : "report-a"},
        {key:"name", schema:retry ? z.string().toUpperCase() : z.string()},
        {},
      ]) values.push((await c.user.ask({mode:"text",question:"Review?",...options})).value);
      if (!retry) { await c.storage.set("retry",true); throw Error("retry"); }
      return values;
    }}}]};`,
  });
  const { runId } = await start();
  for (const value of ["first", "again"]) {
    for (let i = 0; i < 3; i++) {
      const { data } = await interaction(kernel, runId);
      await kernel.submitAnswer(data.questionId, { status: "answered", value });
    }
    const result = await kernel.waitRun(runId);
    if (value === "first") await kernel.resumeRun(runId);
    else assert.deepEqual(result.value, ["again", "AGAIN", "again"]);
  }
  await assertHistoryRebuild(kernel, runId);
});
