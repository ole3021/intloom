import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { createAgentAdapter } from "../dist/executions/agent/model.js";
import { runtimeFixture } from "./fixtures/runtime.mjs";

const textAgent =
  'export default { kind: "agent", instructions: "Plan a short visit." };';
const facts = { model: "offline/agent-entry", usage: { totalTokens: 7 } };

test("an Agent entry creates one observable Agent Execution and returns its terminal value", {
  timeout: 20_000,
}, async (t) => {
  const requested = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    source: `const task = "Plan";
    export default { kind: "agent", instructions({mode}) {
      if (this !== undefined) throw new Error("Unexpected instructions receiver");
      return task + " in " + mode;
    } };`,
    async agent(request) {
      requested.resolve(request);
      await finish.promise;
      return { text: "Morning: a garden. Afternoon: a gallery.", facts };
    },
  });
  const { runId } = await start({ prompt: "Two ideas for Suzhou." });
  let executionId;
  try {
    assert.deepEqual(
      await Promise.race([
        requested.promise,
        kernel
          .waitRun(runId)
          .then((result) => assert.fail(JSON.stringify(result))),
      ]),
      {
        prompt: "Two ideas for Suzhou.",
        instructions: "Plan in run",
        model: "fixture/default",
      },
    );
    const active = await kernel.getRun(runId);
    assert.equal(active.entryKind, "agent");
    assert.equal(active.phase, "running");
    assert.equal(active.workflow, undefined);
    executionId = active.entryExecutionId;
    const [execution] = (await kernel.listExecutions({ runId })).entries;
    assert.equal(execution.executionId, executionId);
    assert.equal(execution.kind, "agent");
    assert.deepEqual(execution.input, { prompt: "Two ideas for Suzhou." });
    assert.equal(execution.completion, undefined);
    assert.equal(execution.metadata.runtime.nodeVersion, process.versions.node);
  } finally {
    finish.resolve();
  }
  const result = await kernel.waitRun(runId);
  assert.deepEqual(result.execution, { status: "succeeded" });
  assert.deepEqual(result.value, {
    data: "Morning: a garden. Afternoon: a gallery.",
  });
  assert.deepEqual(result.files, []);
  const completed = await kernel.getExecution(executionId);
  assert.equal(completed.completion.value, result.value.data);
  assert.partialDeepStrictEqual(completed.completion.agent, facts);
  assert.equal((await kernel.listExecutions({ runId })).entries.length, 1);
  const events = await kernel.listHistory(runId);
  assert.equal(
    events.some(({ type }) => type === "step"),
    false,
  );
  assert.deepEqual(
    events
      .filter(({ type }) => type === "execution")
      .map(({ action }) => action),
    ["created", "completed"],
  );
  await assert.rejects(kernel.resumeRun(runId), /no failed Workflow Step/);
});

test("Agent entry adapts the parsed public input and validates the structured result once", {
  timeout: 20_000,
}, async (t) => {
  let calls = 0;
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    inputSchema: true,
    mapInput: true,
    source: `
      let passes = 0;
      export const inputSchema = z.strictObject({ city: z.string().trim() })
        .transform(({ city }) => ({ city, pass: ++passes }));
      export function adapt(input) { return { prompt: input.city + ":" + input.pass, instructions: "Use a single activity." }; }
      export default {
        kind: "agent",
        instructions() { throw new Error("the invocation override should win"); },
        resultSchema: z.strictObject({ count: z.number() })
          .transform(({ count }) => ({ count: count + 1 })),
      };
    `,
    agent(request) {
      calls++;
      assert.equal(request.prompt, "Suzhou:1");
      assert.match(request.instructions, /^Use a single activity\.\n\n/);
      const shape = JSON.parse(request.instructions.split("\n").at(-1));
      assert.equal(shape.properties.count.type, "number");
      return { text: ' {"count":2}\n', facts };
    },
  });
  const { runId } = await start({ city: " Suzhou " });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  assert.deepEqual(result.value, { data: { count: 3 } });
  const run = await kernel.getRun(runId);
  const execution = await kernel.getExecution(run.entryExecutionId);
  assert.deepEqual(run.input, { city: " Suzhou " });
  assert.deepEqual(execution.input, {
    prompt: "Suzhou:1",
    instructions: "Use a single activity.",
  });
  assert.deepEqual(execution.completion.value, { count: 3 });
  assert.equal(calls, 1);
});

test("Agent input failures do not call the model or create Executions", {
  timeout: 20_000,
}, async (t) => {
  let calls = 0;
  const { kernel, start, root } = await runtimeFixture(t, {
    entryKind: "agent",
    source: textAgent,
    agent() {
      calls++;
      throw new Error("Unexpected invocation");
    },
  });
  const file = join(root, "a.txt");
  for (const [input, options, expected] of [
    [{ prompt: "  " }, {}, /non-empty prompt/],
    [{ prompt: "a", files: [file] }, {}, /file or folder inputs/],
    [
      { prompt: "a" },
      { inputResources: { files: [file] } },
      /attached input resources/,
    ],
  ]) {
    const { runId } = await start(input, options);
    const result = await kernel.waitRun(runId);
    assert.equal(result.execution.error.type, "validation");
    assert.match(result.execution.error.message, expected);
    assert.equal((await kernel.getRun(runId)).entryExecutionId, undefined);
    assert.deepEqual((await kernel.listExecutions({ runId })).entries, []);
  }
  assert.equal(calls, 0);
});

test("dynamic instruction failures remain author execution errors before model invocation", async (t) => {
  let calls = 0;
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    source: `export default { kind: "agent", instructions({ prompt }) {
      if (prompt === "sync") throw new Error("Instruction preparation failed");
      return Promise.reject(new Error("Instruction preparation failed"));
    } };`,
    agent() {
      calls++;
      throw new Error("Unexpected model invocation");
    },
  });
  for (const prompt of ["sync", "async"]) {
    const { runId } = await start({ prompt });
    const result = await kernel.waitRun(runId);
    assert.equal(result.execution.status, "failed");
    assert.equal(result.execution.error.type, "execution");
    assert.equal(result.execution.error.details.stage, "agent.instructions");
    assert.equal(
      result.execution.error.cause.message,
      "Instruction preparation failed",
    );
    assert.deepEqual((await kernel.listExecutions({ runId })).entries, []);
  }
  assert.equal(calls, 0);
});

test("missing compiled tools and unprojectable results fail in Agent preparation", {
  timeout: 20_000,
}, async (t) => {
  for (const [source, expected] of [
    [
      'export default { kind: "agent", instructions: "Plan.", tools: [{ name: "read", description: "Read text.", kind: "code", fn() {} }] };',
      /definition does not match/,
    ],
    [
      'export default { kind: "agent", instructions: "Plan.", resultSchema: z.date() };',
      /cannot be projected/,
    ],
  ]) {
    let calls = 0;
    const { kernel, start } = await runtimeFixture(t, {
      entryKind: "agent",
      source,
      omitTools: true,
      agent() {
        calls++;
        throw new Error("Unexpected invocation");
      },
    });
    const { runId } = await start({ prompt: "Plan a visit." });
    const result = await kernel.waitRun(runId);
    assert.equal(result.execution.status, "failed");
    assert.match(result.execution.error.message, expected);
    assert.deepEqual((await kernel.listExecutions({ runId })).entries, []);
    assert.equal(calls, 0);
  }
});

test("Agent rejects malformed JSON and schema violations without retrying or publishing the candidate", {
  timeout: 20_000,
}, async (t) => {
  let text;
  let calls = 0;
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    source:
      'export default { kind: "agent", instructions: "Plan.", resultRetries:false, resultSchema: z.strictObject({ count: z.number().min(1) }) };',
    agent: async () => {
      calls++;
      return { text, facts };
    },
  });
  for (const [candidate, expected] of [
    ['```json\n{"count":1}\n```\nprivate-candidate', /not valid JSON/],
    ['<think>private-candidate</think>\n{"count":1}', /not valid JSON/],
    ['{"count":0}', /did not match its schema/],
  ]) {
    text = candidate;
    const { runId } = await start({ prompt: "Plan a visit." });
    const result = await kernel.waitRun(runId);
    assert.equal(result.execution.error.type, "validation");
    assert.equal(result.execution.error.details.stage, "output");
    assert.match(result.execution.error.message, expected);
    assert.equal(Object.hasOwn(result, "value"), false);
    const [execution] = (await kernel.listExecutions({ runId })).entries;
    assert.partialDeepStrictEqual(execution.completion.agent, facts);
    assert.equal(Object.hasOwn(execution.completion, "value"), false);
    assert.doesNotMatch(JSON.stringify(execution), /private-candidate/);
  }
  assert.equal(calls, 3);
});

test("a length-limited reply is not accepted as a final result even when it contains valid JSON", {
  timeout: 20_000,
}, async (t) => {
  let calls = 0;
  const model = {
    specificationVersion: "v2",
    provider: "offline",
    modelId: "truncated-json",
    supportedUrls: {},
    async doGenerate() {
      calls++;
      return {
        finishReason: "length",
        content: [{ type: "text", text: '{"count":1}' }],
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
        warnings: [],
      };
    },
    doStream() {
      throw new Error("Unexpected stream");
    },
  };
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    source:
      'export default { kind: "agent", instructions: "Plan.", resultSchema: z.strictObject({ count: z.number() }) };',
    runtime: { modelOverrides: { default: { id: "offline/truncated-json" } } },
    agent: createAgentAdapter(model, "offline/truncated-json"),
  });
  const { runId } = await start({ prompt: "Plan a visit." });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "failed");
  assert.match(result.execution.error.message, /complete final response/);
  assert.equal(Object.hasOwn(result, "value"), false);
  const [execution] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(execution.completion.agent.usage.totalTokens, 15);
  assert.equal(calls, 1);
});

test("cancelling an Agent entry aborts the host call and never publishes a late result", {
  timeout: 20_000,
}, async (t) => {
  const entered = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    source: textAgent,
    async agent(_request, signal) {
      entered.resolve(signal);
      await finish.promise;
      return { text: "late value", facts };
    },
  });
  const { runId } = await start({ prompt: "Plan a visit." });
  try {
    const signal = await Promise.race([
      entered.promise,
      kernel
        .waitRun(runId)
        .then((result) => assert.fail(JSON.stringify(result))),
    ]);
    await kernel.cancelRun(runId, "stop planning");
    assert.equal(signal.aborted, true);
  } finally {
    finish.resolve();
  }
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "cancelled");
  assert.equal(result.execution.error.message, "stop planning");
  assert.equal(Object.hasOwn(result, "value"), false);
  const [execution] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(execution.completion.result.status, "cancelled");
  assert.equal(Object.hasOwn(execution.completion, "value"), false);
});
