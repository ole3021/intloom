import assert from "node:assert/strict";
import { test } from "node:test";
import { runtimeFixture } from "./fixtures/runtime.mjs";
import { assertHistoryRebuild } from "./fixtures/history.mjs";

test("cancellation preserves earlier receipts and marks missing usage as incomplete", async (t) => {
  const pending = Promise.withResolvers();
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    source: `export default {kind:"agent",instructions:"Check"}`,
    async agent(_request, signal, _tool, record, requestStarted) {
      requestStarted();
      record({ model: "fixture", modelMs: 12, usage: { totalTokens: 80 } });
      requestStarted();
      pending.resolve();
      return new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        }),
      );
    },
  });
  const { runId } = await start({ prompt: "Check" });
  await pending.promise;
  await kernel.cancelRun(runId);
  assert.equal((await kernel.waitRun(runId)).execution.status, "cancelled");
  const { state } = await kernel.getRunState(runId);
  assert.equal(state.metrics.incomplete, true);
  assert.equal(state.metrics.requests, 2);
  assert.equal(state.metrics.generations, 1);
  assert.ok(state.metrics.modelMs >= 12);
  assert.equal(state.usage.totalTokens.known, 80);
  assert.deepEqual(
    (await kernel.listHistory(runId))
      .filter((e) => e.type === "agent-receipt")
      .map((e) => e.usage?.totalTokens),
    [80, undefined],
  );
  await assertHistoryRebuild(kernel, runId);
});

test("a failed correction preserves both the first charge and the unknown request", async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    source: `export default {kind:"agent",instructions:"Check",resultSchema:z.boolean()}`,
    async agent(request, _signal, _tool, _record, requestStarted) {
      requestStarted();
      if (request.correction) throw new Error("request failed");
      return {
        text: "invalid",
        facts: { model: "fixture", usage: { totalTokens: 120 } },
      };
    },
  });
  const { runId } = await start({ prompt: "Test" });
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  const { state } = await kernel.getRunState(runId);
  assert.partialDeepStrictEqual(state.metrics, {
    generations: 2,
    corrections: 1,
    requests: 2,
    incomplete: true,
  });
  assert.equal(state.usage.totalTokens.known, 120);
  await assertHistoryRebuild(kernel, runId);
});

for (const first of ["not JSON", '{"ok":"false"}']) {
  test(`a single Agent Execution corrects ${first} without tools and accumulates receipts`, async (t) => {
    const requests = [];
    const { kernel, start } = await runtimeFixture(t, {
      entryKind: "agent",
      source: `
   export default {kind:"agent",instructions:"Check",ask:true,resultSchema:z.object({ok:z.boolean()})};`,
      agent: async (request, _signal, tool) => {
        requests.push([request, !!tool]);
        return {
          text: requests.length === 1 ? first : '{"ok":false}',
          facts: {
            model: "fixture",
            usage: { totalTokens: requests.length === 1 ? 120 : 30 },
          },
        };
      },
    });
    const { runId } = await start({ prompt: "Test" });
    const result = await kernel.waitRun(runId);
    assert.deepEqual(
      result.value,
      { data: { ok: false } },
      JSON.stringify(result.execution),
    );
    assert.equal(requests.length, 2);
    assert.ok(requests[0][1]);
    assert.equal(requests[1][1], false);
    assert.equal(requests[1][0].tools, undefined);
    const { state } = await kernel.getRunState(runId);
    assert.equal(state.agentExecutionCount, 1);
    assert.equal(state.metrics.corrections, 1);
    assert.equal(state.metrics.generations, 2);
    assert.equal(state.metrics.requests, 2);
    assert.equal(state.usage.totalTokens.known, 150);
    assert.equal(
      (await kernel.listExecutions({ runId })).entries[0].completion.agent.usage
        .totalTokens,
      150,
    );
    await assertHistoryRebuild(kernel, runId);
  });
}

test("disabled retries, schema exceptions and business outcomes never request a correction", async (t) => {
  for (const [options, reply, status] of [
    ["resultSchema:z.number(),resultRetries:false", "invalid", "failed"],
    ["resultSchema:z.number(),resultRetries:0", '"bad"', "failed"],
    [
      'resultSchema:z.number().transform(()=>{throw Error("bug")})',
      "3",
      "failed",
    ],
    ["resultSchema:z.boolean()", "false", "succeeded"],
  ]) {
    let calls = 0;
    const { kernel, start } = await runtimeFixture(t, {
      entryKind: "agent",
      source: `export default {kind:"agent",instructions:"Check",${options}}`,
      agent: async () => {
        calls++;
        return { text: reply, facts: { model: "fixture" } };
      },
    });
    assert.equal(
      (await kernel.waitRun((await start({ prompt: "check" })).runId)).execution
        .status,
      status,
    );
    assert.equal(calls, 1);
  }
});
