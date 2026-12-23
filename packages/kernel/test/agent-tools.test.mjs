import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { createAgentAdapter } from "../dist/executions/agent/model.js";
import { mergeRunStateUpdate } from "../dist/index.js";
import { decodeEvent } from "../dist/protocol/decode.js";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";
import { assertHistoryRebuild } from "./fixtures/history.mjs";

const empty = { type: "object", properties: {}, additionalProperties: false };
const facts = { model: "offline/tool-fixture" };

test("four Step attempts record three Executions and two tool calls in one Run", {
  timeout: 20_000,
}, async (t) => {
  const toolExecutionIds = [];
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `export default sdk.workflow({
      inputSchema: sdk.loomInputSchema,
      outputSchema: z.strictObject({ exeId: z.string(), exes: z.array(z.string()) }),
    })
      .step("prepare", sdk.code({fn: input => input.prompt}))
      .step("approval", sdk.ask({mode:"confirm",question:"Continue?"}),
        {output: answer => answer.value ? "approved" : "declined"})
      .step("review", sdk.agent({instructions: "Look up both records.", tools: [
        sdk.code({name:"lookup",description:"Look up one record.",fn:(_,ctx)=>ctx.executionId}),
      ]}))
      .step("save", sdk.code({fn: text => ({exeId:"business key", exes:[text]})}))
      .build();`,
    async agent(_request, _signal, tool) {
      for (let i = 0; i < 2; i++) {
        const call = await tool("lookup", {});
        assert.equal(call.status, "succeeded");
        toolExecutionIds.push(call.value);
      }
      return { text: "checked", facts };
    },
  });
  const { runId } = await start({ prompt: "Review" });
  const { data: question } = await interaction(kernel, runId);
  assert.equal(question.executionId, undefined);
  let snapshot = await kernel.getRunState(runId);
  await kernel.submitAnswer(question.questionId, {
    status: "answered",
    value: true,
  });
  const result = await kernel.waitRun(runId);
  assert.deepEqual(result.value, { exeId: "business key", exes: ["checked"] });
  const final = await kernel.getRunState(runId);
  for await (const event of kernel.subscribeRunState(runId, {
    cursor: snapshot.cursor,
    signal: AbortSignal.timeout(3000),
  })) {
    const { entry, updateState } = decodeEvent(event, runId);
    if (entry.type === "tool-call" && updateState) {
      assert.throws(
        () =>
          decodeEvent({
            ...event,
            entry: { ...entry, executionId: randomUUID() },
          }),
        /executionId/,
      );
      assert.throws(
        () =>
          decodeEvent({ ...event, entry: { ...entry, status: "succeeded" } }),
        /Unexpected execution delta/,
      );
    }
    if (updateState) snapshot = mergeRunStateUpdate(snapshot, updateState);
    if (snapshot.revision === final.revision) break;
  }
  assert.deepEqual(snapshot, final);
  const { executions, agentExecutionCount, metrics } = snapshot.state;
  assert.deepEqual(
    executions.map((e) => e.kind),
    ["code", "agent", "code"],
  );
  assert.equal(agentExecutionCount, 1);
  assert.equal(metrics.toolCalls, 2);
  const history = await kernel.listHistory(runId);
  assert.deepEqual(
    history
      .filter((e) => e.type === "step" && e.action === "started")
      .map((e) => e.name),
    ["prepare", "approval", "review", "save"],
  );
  assert.deepEqual(
    history
      .filter((e) => e.type === "execution" && e.action === "created")
      .map((e) => e.executionId),
    executions.map((e) => e.executionId),
  );
  const review = await kernel.getExecution(executions[1].executionId);
  assert.deepEqual(toolExecutionIds, [review.executionId, review.executionId]);
  assert.deepEqual(
    review.toolCalls.map((call) => call.status),
    ["succeeded", "succeeded"],
  );
  await assertHistoryRebuild(kernel, runId);
});

test("Agent tools serialize calls, accept only empty arguments when schema-less, and persist their outcomes", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    tools: { entry: [{ name: "confirm", parameters: empty }] },
    source: `export default { kind: "agent", instructions: "Ask once.", tools: [{
      name: "confirm", description: "Confirm the plan.",
      kind: "code", async fn(input, context) {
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
  const snapshot = await kernel.getRunState(runId);
  const stream = kernel.subscribeRunState(runId, {
    cursor: snapshot.cursor,
    signal: AbortSignal.timeout(10_000),
  });
  const question = await interaction(kernel, runId);
  const [active] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(active.kind, "agent");
  assert.deepEqual(
    active.toolCalls.map(({ status }) => status),
    ["rejected", "running"],
  );
  const notifications = [];
  while (true) {
    const { entry, updateState } = (await stream.next()).value;
    if (entry.type !== "tool-call") continue;
    assert.equal(!!updateState, entry.status === "running");
    notifications.push(entry);
    if (entry.callId === active.toolCalls[1].callId) {
      assert.equal(entry.status, "running");
      break;
    }
  }
  await kernel.submitAnswer(question.data.questionId, {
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
  for await (const { entry, updateState } of stream) {
    if (entry.type === "tool-call") {
      assert.equal(updateState, undefined);
      notifications.push(entry);
    }
    if (entry.type === "finished") break;
  }
  const events = (await kernel.listHistory(runId)).filter(
    ({ type }) => type === "tool-call",
  );
  assert.deepEqual(
    events.map(({ status }) => status),
    ["running", "rejected", "running", "succeeded"],
  );
  assert.deepEqual(notifications, events);
  assert.ok(events.every((data) => !("input" in data) && !("value" in data)));
  assert.doesNotMatch(JSON.stringify(record), /not-a-record/);
  await assertHistoryRebuild(kernel, runId);
});

test("Workflow Agents resolve their own instructions and invoke declared Code tools", {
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
    source: `function reviewer(rule, tools) {
      return { kind: "agent", tools, instructions({prompt}) {
        if (this !== undefined) throw new Error("Unexpected instructions receiver");
        return rule + ": " + prompt;
      }};
    }
    const calculate = { kind: "code", name: "calculate", description: "Adjust a count.",
        inputSchema: z.object({ count: z.number() }).transform(({ count }) => ({ count: count + 1 })),
        outputSchema: z.number().transform((count) => count + 1),
        fn(input) { return input.count; },
    };
    export default { kind: "workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(), steps: [
      { name: "prepare", component: { kind: "code", fn: input => input.prompt } },
      { name: "read", component: reviewer("Read", []) },
      { name: "check", component: reviewer("Count", [calculate]) },
    ] };`,
    async agent(request, _signal, tool) {
      if (!request.tools) {
        assert.equal(request.instructions, "Read: Check a count.");
        return { text: "Ready", facts };
      }
      assert.equal(request.instructions, "Count: Ready");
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
  assert.equal(result.value, "Checked");
  const [prepare, read, execution] = (await kernel.listExecutions({ runId }))
    .entries;
  assert.equal(prepare.kind, "code");
  assert.equal(read.kind, "agent");
  assert.equal(execution.kind, "agent");
  assert.equal(execution.toolCalls[0].status, "succeeded");
  assert.equal((await kernel.getRun(runId)).workflow.steps.check, "Checked");
});

test("fixture build rejects missing Code tags and Agent-local entry adapters", async (t) => {
  const untagged = '{ name: "count", description: "Count.", fn() {} }';
  const agent = `{kind:"agent", instructions:"Count.", tools:[${untagged}]}`;
  const workflow = (component) =>
    `{kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(), steps:[{name:"check",component:${component}}]}`;
  for (const [entryKind, definition] of [
    ["code", untagged],
    ["agent", agent],
    ["workflow", workflow(untagged)],
    ["workflow", workflow(agent)],
    ["agent", '{kind:"agent", instructions:"Count.", mapInput() {}}'],
  ]) {
    await assert.rejects(
      runtimeFixture(t, { entryKind, source: `export default ${definition};` }),
      /INVALID_DEFINITION/,
    );
  }
});

test("Agent Code tools use the Run context and do not create authorization questions", {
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
      kind: "code", async fn({ path }, ctx) { await ctx.fs.write({ path, content: "changed", overwrite: true }); },
    }] };`,
    async agent(_request, _signal, tool) {
      await tool("edit", { path: outside });
      return { text: "done", facts };
    },
  });
  outside = join(root, "outside.txt");
  await writeFile(outside, "original");
  const { runId } = await start({ prompt: "Change a file." });
  const result = await kernel.waitRun(runId);
  assert.equal(result.execution.status, "succeeded");
  assert.deepEqual((await kernel.getRun(runId)).questions, []);
  assert.equal(await readFile(outside, "utf8"), "changed");
  const [execution] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(execution.completion.result.status, "succeeded");
  assert.equal(execution.toolCalls[0].status, "succeeded");
});

test("cancelling an active tool preserves earlier tool calls on the cancelled Agent Execution", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    tools: { entry: [{ name: "ask", parameters: empty }] },
    source: `let calls = 0;
      export default { kind: "agent", instructions: "Ask.", tools: [{
      name: "ask", description: "Get confirmation.", kind: "code", async fn(_, ctx) {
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
  const events = (await kernel.listHistory(runId)).filter(
    (item) =>
      item.executionId === executionId &&
      (item.type === "execution" || item.type === "tool-call"),
  );
  assert.deepEqual(
    events.slice(-2).map((item) => item.status ?? item.action),
    ["cancelled", "completed"],
  );
  assert.deepEqual(
    (await kernel.getHistoryEntry(events.at(-2).historyId)).data.call,
    stopped,
  );
});

test("an Agent can finish a batch of nine tool calls in one Execution", {
  timeout: 20_000,
}, async (t) => {
  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    tools: { entry: [{ name: "check", parameters: empty }] },
    source: `let checked = 0;
      export default { kind: "agent", instructions: "Check.", tools: [{
        name: "check", description: "Check the next item.", kind: "code", fn() { return ++checked; }
      }] };`,
    async agent(_request, _signal, tool) {
      const results = await Promise.all(
        Array.from({ length: 9 }, () => tool("check", {})),
      );
      return { text: results.map((result) => result.value).join(","), facts };
    },
  });
  const { runId } = await start({ prompt: "Check." });
  const result = await kernel.waitRun(runId);
  assert.deepEqual(result.value, { data: "1,2,3,4,5,6,7,8,9" });
  const { entries } = await kernel.listExecutions({ runId });
  assert.equal(entries.length, 1);
  const [execution] = entries;
  assert.equal(execution.toolCalls.length, 9);
  assert.ok(execution.toolCalls.every(({ status }) => status === "succeeded"));
  assert.equal((await kernel.getRunState(runId)).state.metrics.toolCalls, 9);
  await assertHistoryRebuild(kernel, runId);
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
      'export default { kind: "agent", instructions: "Call fail.", tools: [{ name: "fail", description: "Fail fixture.", kind: "code", fn() { throw new Error("private fixture detail"); } }] };',
    runtime: { modelOverrides: { default: { id: "offline/tool-failure" } } },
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
  assert.equal(record.completion.agent.usage.totalTokens, 15);
  assert.equal(record.completion.agent.metrics.requests, 1);
  const events = await kernel.listHistory(runId);
  const receipt = events.findIndex((event) => event.type === "agent-receipt");
  assert.ok(
    receipt >= 0 &&
      receipt < events.findIndex((event) => event.type === "tool-call"),
  );
  assert.doesNotMatch(JSON.stringify(record), /private fixture detail/);
});
