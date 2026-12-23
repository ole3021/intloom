import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { createServer } from "node:http";
import { startServer } from "../dist/diagnostics.js";
import { runtimeFixture } from "./fixtures/runtime.mjs";
import { assertHistoryRebuild } from "./fixtures/history.mjs";

test("Code maps a parsed result and the original parsed input once, after its Execution completes", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    inputSchema: true,
    mapInput: true,
    source: `export const inputSchema=z.object({name:z.string().trim(),id:z.number()});
      export const adapt=({name})=>name;
      export default {kind:"entry",component:{kind:"code",fn:name=>name.length,outputSchema:z.number().transform(String)},
        async mapOutput(value,input){return {data:value,error:input.id,next:input.name}}};`,
  });
  const { runId } = await start({ name: " abc ", id: 8 });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  assert.deepEqual(result.value, { data: "3", error: 8, next: "abc" });
  assert.deepEqual(
    (await kernel.getRunOutcome(runId)).outcome.value,
    result.value,
  );
  const { entries } = await kernel.listExecutions({ runId });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].completion.value, "3");
  await assertHistoryRebuild(kernel, runId);
});

test("Agent model guidance omits factories and maps the parsed reply without another call", async (t) => {
  let calls = 0;
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    source: `let count=0;
      export default {kind:"entry",component:{kind:"agent",instructions:"Reply.",
        resultSchema:z.object({title:z.string().default(()=>"factory-"+(++count)).describe("Short title")})},
        mapOutput:(value,input)=>({data:value.title,error:input.prompt})};`,
    async agent(request) {
      calls++;
      assert.match(request.instructions, /Short title/);
      assert.doesNotMatch(request.instructions, /factory-/);
      return { text: "{}", facts: { model: "offline" } };
    },
  });
  const { runId } = await start({ prompt: "Go" });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  assert.equal(calls, 1);
  const { entries } = await kernel.listExecutions({ runId });
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0].completion.value, { title: "factory-1" });
  assert.equal(entries[0].completion.agent.model, "offline");
  assert.deepEqual((await kernel.getRunOutcome(runId)).outcome.value, {
    data: "factory-1",
    error: "Go",
  });
  await assertHistoryRebuild(kernel, runId);
});

test("cancelling delivery leaves the successful Execution and no published value", async (t) => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const { kernel, start } = await runtimeFixture(t, {
    runtime: { cancellationGraceMs: 100 },
    source: `export default {kind:"entry",component:{kind:"code",fn:()=>"private"},
      async mapOutput(){await fetch("http://127.0.0.1:${server.address().port}/");return "late"}};`,
  });
  const entered = once(server, "request", {
    signal: AbortSignal.timeout(10000),
  });
  const { runId } = await start();
  const [, response] = await entered;
  assert.equal(
    (await kernel.listExecutions({ runId })).entries[0].completion.value,
    "private",
  );
  await kernel.cancelRun(runId, "stop delivery");
  response.end();
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "cancelled");
  assert.equal(result.value, undefined);
  assert.equal((await kernel.getRunOutcome(runId)).outcome.value, undefined);
  const { entries } = await kernel.listExecutions({ runId });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].completion.result.status, "succeeded");
  await assertHistoryRebuild(kernel, runId);
});

test("a JSON Agent result supports recursive JSON guidance at execution time", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    source: `export default {kind:"agent",instructions:"JSON.",resultSchema:z.json()}`,
    async agent() {
      return { text: '{"a":[true,null]}', facts: { model: "offline" } };
    },
  });
  const { runId } = await start({ prompt: "JSON" });
  const result = await kernel.waitRun(runId);
  assert.deepEqual(
    result.value,
    { data: { a: [true, null] } },
    JSON.stringify(result),
  );
});

for (const scenario of ["mapped", "throw", "unfinished"]) {
  test(`recovery never publishes the component value of a mapped entry: ${scenario}`, async (t) => {
    let server;
    t.after(() => server?.stop());
    const { kernel, start, dataDir } = await runtimeFixture(t, {
      source: `export default {kind:"entry",component:{kind:"code",fn:()=>"internal"},mapOutput(){
        ${scenario === "throw" ? 'throw new Error("failed")' : "return null"}
      }};`,
    });
    const db = new DatabaseSync(join(dataDir, "system.sqlite"));
    const phase = scenario === "unfinished" ? "finalizing" : "finished";
    db.exec(`CREATE TRIGGER before_terminal BEFORE UPDATE ON runs WHEN NEW.phase='${phase}'
      BEGIN SELECT RAISE(FAIL,'terminal commit interrupted'); END`);
    t.after(() => db.close());
    const { runId } = await start();
    await assert.rejects(kernel.waitRun(runId), /terminal commit interrupted/);
    await kernel.stop();
    db.exec("DROP TRIGGER before_terminal");
    server = await startServer({ dataDir });
    const result = await server.finalizeInterruptedRun(runId, {
      processesStopped: true,
    });
    assert.equal(
      result.execution.status,
      scenario === "mapped" ? "succeeded" : "failed",
    );
    assert.equal(result.value, scenario === "mapped" ? null : undefined);
    if (scenario === "throw")
      assert.equal(
        result.execution.error.details.stage,
        "entry.output.transform",
      );
    const { entries } = await server.listExecutions({ runId });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].completion.value, "internal");
    await assertHistoryRebuild(server, runId);
  });
}
