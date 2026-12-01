import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { createAgentAdapter } from "../dist/executions/agent.js";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";
import { assertJournalRebuild } from "./fixtures/journal.mjs";

const empty = { type: "object", properties: {}, additionalProperties: false };
const facts = { model: "offline/tool-fixture" };

test("Agent tools serialize calls, accept only empty arguments when schema-less, and persist their outcomes", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    tools: { entry: [{ name: "confirm", parameters: empty }] },
    source: `export default { kind: "agent", instructions: "Ask once.", tools: [{
      name: "confirm", description: "Confirm the plan.",
      async fn(input, context) {
        if (input === undefined || Object.keys(input).length) throw new Error("expected empty object");
        return (await context.user.ask({ question: "Proceed?", mode: "confirm" })).value;
      },
    }] };`,
    async agent(request, _signal, tool) {
      assert.deepEqual(request.tools, [
        {
          name: "confirm",
          description: "Confirm the plan.",
          parameters: empty,
        },
      ]);
      const results = await Promise.all([
        tool("confirm", { unexpected: "not-a-record" }),
        tool("confirm", {}),
      ]);
      assert.deepEqual(results, [
        { status: "rejected" },
        { status: "succeeded", value: false },
      ]);
      return { text: "Declined", facts };
    },
  });
  const { runId } = await start({ prompt: "Check a plan." });
  const question = await interaction(kernel, runId);
  const [active] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(active.kind, "agent");
  assert.deepEqual(
    active.toolCalls.map(({ status }) => status),
    ["rejected", "running"],
  );
  await kernel.submitAnswer(question.data.id, {
    status: "answered",
    value: false,
  });
  const result = await kernel.waitRun(runId);
  assert.deepEqual(result.value, { data: "Declined" });
  assert.equal((await kernel.listExecutions({ runId })).entries.length, 1);
  const record = await kernel.getExecution(active.executionId);
  assert.deepEqual(
    record.toolCalls.map(({ status }) => status),
    ["rejected", "succeeded"],
  );
  assert.ok(
    record.toolCalls.every(
      ({ callId, startedAt, endedAt }) => callId && startedAt && endedAt,
    ),
  );
  const events = (await kernel.listEvents(active.executionId)).entries.filter(
    ({ type }) => type === "tool-call",
  );
  assert.deepEqual(
    events.map(({ data }) => data.status),
    ["running", "rejected", "running", "succeeded"],
  );
  assert.ok(
    events.every(({ data }) => !("input" in data) && !("value" in data)),
  );
  assert.doesNotMatch(JSON.stringify(record), /not-a-record/);
  await assertJournalRebuild(kernel, runId);
});

test("an Agent Workflow Step validates a Code tool's actual input and output once", {
  timeout: 20_000,
}, async (t) => {
  const parameters = {
    type: "object",
    properties: { count: { type: "number" } },
    required: ["count"],
  };
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    tools: { steps: { check: [{ name: "calculate", parameters }] } },
    source: `export default { kind: "workflow", steps: [{ name: "check", exec: {
      kind: "agent", instructions: "Use the tool.",
      tools: [{ name: "calculate", description: "Adjust a count.",
        inputSchema: z.object({ count: z.number() }).transform(({ count }) => ({ count: count + 1 })),
        outputSchema: z.number().transform((count) => count + 1),
        fn(input) { return input.count; },
      }],
    }, input: { transform: (value) => value.prompt } }] };`,
    async agent(_request, _signal, tool) {
      assert.deepEqual(await tool("calculate", { count: 2 }), {
        status: "succeeded",
        value: 4,
      });
      return { text: "Checked", facts };
    },
  });
  const { runId } = await start({ prompt: "Check a count." });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  assert.deepEqual(result.value, { data: "Checked" });
  const [execution] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(execution.kind, "agent");
  assert.equal(execution.toolCalls[0].status, "succeeded");
  assert.equal(
    (await kernel.getRun(runId)).workflow.steps.check.data,
    "Checked",
  );
});

test("Agent Code tools do not gain filesystem permission from a model request", {
  timeout: 20_000,
}, async (t) => {
  const parameters = {
    type: "object",
    properties: { path: { type: "string" } },
    required: ["path"],
  };
  let outside;
  const { kernel, start, root } = await runtimeFixture(t, {
    entryKind: "agent",
    tools: { entry: [{ name: "edit", parameters }] },
    source: `export default { kind: "agent", instructions: "Edit only if allowed.", tools: [{
      name: "edit", description: "Edit a supplied file.", inputSchema: z.object({ path: z.string() }),
      async fn({ path }, ctx) { await ctx.fs.write({ path, content: "changed" }); },
    }] };`,
    async agent(_request, _signal, tool) {
      await tool("edit", { path: outside });
      throw new Error("Unexpected success");
    },
  });
  outside = join(root, "outside.txt");
  await writeFile(outside, "original");
  const { runId } = await start({ prompt: "Change a file." });
  const pending = await interaction(kernel, runId);
  assert.deepEqual(pending.data.request, {
    kind: "path",
    path: outside,
    operation: "write",
  });
  await kernel.submitAnswer(pending.data.id, "deny");
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.error.type, "authorization");
  assert.equal(Object.hasOwn(result, "value"), false);
  assert.equal(await readFile(outside, "utf8"), "original");
  const [execution] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(execution.completion.result.status, "failed");
  assert.equal(execution.toolCalls[0].status, "failed");
});

test("cancelling an active tool preserves earlier tool calls on the cancelled Agent EXE", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    tools: { entry: [{ name: "ask", parameters: empty }] },
    source: `let calls = 0;
      export default { kind: "agent", instructions: "Ask.", tools: [{
      name: "ask", description: "Get confirmation.", async fn(_, ctx) {
        if (++calls === 1) return true;
        return (await ctx.user.ask({ question: "Proceed?", mode: "confirm" })).value;
      },
    }] };`,
    async agent(_request, _signal, tool) {
      assert.deepEqual(await tool("ask", {}), {
        status: "succeeded",
        value: true,
      });
      await tool("ask", {});
      return { text: "Proceed", facts };
    },
  });
  const { runId } = await start({ prompt: "Proceed?" });
  const question = await interaction(kernel, runId);
  const { executionId } = question.data;
  assert.equal((await kernel.getRun(runId)).entryExecutionId, executionId);
  const active = await kernel.getExecution(executionId);
  assert.deepEqual(
    active.toolCalls.map(({ status }) => status),
    ["succeeded", "running"],
  );
  await kernel.cancelRun(runId);
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "cancelled");
  assert.equal(Object.hasOwn(result, "value"), false);
  const record = await kernel.getExecution(executionId);
  assert.deepEqual((await kernel.listExecutions({ runId })).entries, [record]);
  assert.deepEqual(record.completion.result, result.execution);
  assert.equal(Object.hasOwn(record.completion, "value"), false);
  const [earlier, stopped] = record.toolCalls;
  assert.deepEqual(earlier, active.toolCalls[0]);
  assert.equal(stopped.callId, active.toolCalls[1].callId);
  assert.equal(stopped.status, "cancelled");
  const { entries: events } = await kernel.listEvents(executionId);
  assert.deepEqual(
    events.slice(-2).map(({ type, data }) => [type, data]),
    [
      ["tool-call", stopped],
      ["completed", record.completion],
    ],
  );
});

test("an Agent cannot execute more than the bounded number of tool calls", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    tools: { entry: [{ name: "check", parameters: empty }] },
    source:
      'export default { kind: "agent", instructions: "Check.", tools: [{ name: "check", description: "Check.", fn() {} }] };',
    async agent(_request, _signal, tool) {
      for (let index = 0; index < 9; index++)
        assert.deepEqual(await tool("check", {}), { status: "succeeded" });
      return { text: "Unexpected result", facts };
    },
  });
  const { runId } = await start({ prompt: "Check." });
  const result = await kernel.waitRun(runId);
  assert.match(result.execution.error.message, /tool call limit reached/);
  const [execution] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(execution.toolCalls.length, 8);
  assert.ok(execution.toolCalls.every(({ status }) => status === "succeeded"));
});

test("the Mastra adapter does not turn a failed Code tool into a successful Agent result", {
  timeout: 20_000,
}, async (t) => {
  let requests = 0;
  const provider = {
    specificationVersion: "v2",
    provider: "offline",
    modelId: "tool-failure",
    supportedUrls: {},
    async doGenerate() {
      requests++;
      return {
        finishReason: "tool-calls",
        content: [
          {
            type: "tool-call",
            toolCallId: "failure-case",
            toolName: "fail",
            input: "{}",
          },
        ],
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
    tools: { entry: [{ name: "fail", parameters: empty }] },
    source:
      'export default { kind: "agent", instructions: "Call fail.", tools: [{ name: "fail", description: "Fail fixture.", fn() { throw new Error("private fixture detail"); } }] };',
    agent: createAgentAdapter(provider, "offline/tool-failure"),
  });
  const { runId } = await start({ prompt: "Check the tool." });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "failed");
  assert.equal(result.execution.error.details.stage, "tool");
  assert.equal(Object.hasOwn(result, "value"), false);
  assert.equal(requests, 1);
  const [record] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(record.toolCalls[0].status, "failed");
  assert.doesNotMatch(JSON.stringify(record), /private fixture detail/);
});
