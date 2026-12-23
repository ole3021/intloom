import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgentAdapter } from "../dist/executions/agent/model.js";
import { runtimeFixture } from "./fixtures/runtime.mjs";

const parameters = {
  type: "object",
  properties: {},
  additionalProperties: false,
};

function message(id, phase, ...text) {
  return {
    type: "message",
    role: "assistant",
    id,
    phase,
    content: text.map((part) => ({
      type: "output_text",
      text: part,
      annotations: [],
    })),
  };
}

test("the Mastra adapter selects the structured final answer after multiple tool rounds", {
  timeout: 20_000,
}, async (t) => {
  const url = "http://127.0.0.1:1";
  const model = "offline-response-phases";
  const id = `opencode/${model}`;
  let replies;
  let calls = 0;
  let reasoning;
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const request = new Request(input, init);
    assert.equal(request.url, `${url}/responses`);
    const output = replies.shift();
    assert.ok(output, "unexpected model call");
    const body = await request.json();
    assert.equal(body.text?.format, undefined);
    if (replies.length === 0) {
      assert.ok(
        body.input.some(
          (item) =>
            item.type === "function_call_output" &&
            item.output.includes("checked-pace"),
        ),
      );
    }
    const tokens = reasoning.shift();
    return Response.json({
      id: `response_${++calls}`,
      model,
      output,
      usage: {
        input_tokens: 10,
        output_tokens: 5,
        ...(tokens !== undefined && {
          output_tokens_details: { reasoning_tokens: tokens },
        }),
      },
    });
  });

  const { kernel, start } = await runtimeFixture(t, {
    entryKind: "agent",
    tools: { entry: [{ name: "pace", parameters }] },
    source: `export default {
      kind: "agent", instructions: "Plan a visit.",
      resultSchema: z.strictObject({ count: z.number() }),
      tools: [{ name: "pace", description: "Check the pace.", kind: "code", fn() { return "checked-pace"; } }],
    };`,
    runtime: { modelOverrides: { default: { id } } },
    agent: createAgentAdapter(
      { id, url, api: "responses", apiKey: "offline-placeholder" },
      id,
    ),
  });

  for (const [messages, expected, counts, total] of [
    [
      [
        message("msg_progress", "commentary", "Pace guidance is ready."),
        message("msg_final", "final_answer", '{"count":', "1}"),
      ],
      { data: { count: 1 } },
      [1, 2, 3, 4, 5, 0],
      15,
    ],
    [
      [message("msg_plain", undefined, '{"count":2}')],
      { data: { count: 2 } },
      [undefined, 2],
      2,
    ],
    [
      [message("msg_progress", "commentary", '{"count":3}')],
      undefined,
      [0, 0],
      0,
    ],
  ]) {
    reasoning = [...counts];
    const toolRounds = counts.slice(0, -1);
    replies = [
      ...toolRounds.map((_, i) => [
        {
          type: "function_call",
          id: `fc_pace_${i}`,
          call_id: `call_pace_${i}`,
          name: "pace",
          arguments: "{}",
        },
      ]),
      messages,
    ];
    const { runId } = await start({ prompt: "Plan a visit." });
    const result = await kernel.waitRun(runId);
    assert.deepEqual(result.value, expected, JSON.stringify(result));
    if (expected === undefined) {
      assert.equal(result.execution.status, "failed");
      assert.match(result.execution.error.message, /complete final response/);
    } else assert.equal(result.execution.status, "succeeded");
    const { entries } = await kernel.listExecutions({ runId });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].completion.agent.usage.reasoningTokens, total);
    assert.equal(entries[0].completion.agent.metrics.requests, counts.length);
    assert.equal(entries[0].completion.agent.metrics.generations, 1);
    assert.deepEqual(
      (await kernel.listHistory(runId))
        .filter((event) => event.type === "agent-receipt")
        .map((event) => event.usage.reasoningTokens),
      counts,
    );
    assert.deepEqual(
      entries[0].toolCalls.map(({ name, status }) => ({ name, status })),
      toolRounds.map(() => ({ name: "pace", status: "succeeded" })),
    );
    assert.equal(replies.length, 0);
  }
  assert.equal(calls, 10);
});
