import assert from "node:assert/strict";
import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { mergeRunStateUpdate, runResultSchema } from "@intloom/kernel";
import { readLoomOutcome } from "@intloom/loom-sdk";
import { assertEntryRecords } from "./entry-records.mjs";

const kernelModule = import.meta.resolve("@intloom/kernel");
const { createAgentAdapter } = await import(
  new URL("./executions/agent/model.js", kernelModule)
);
const { openRuntime } = await import(new URL("./runtime.js", kernelModule));
const root = await realpath(process.cwd());
const name = "@intloom-example/trip-planner";
const guide = "Cluster stops in one district and allow unhurried breaks.";
const asset = join(
  root,
  "node_modules",
  name,
  "skills/trip-planning/references/relaxed-pace.md",
);
assert.ok((await readFile(asset, "utf8")).includes(guide));
const itinerary = {
  status: "planned",
  plan: {
    title: "A relaxed day in Suzhou",
    destination: "Suzhou",
    days: [
      {
        title: "Day 1",
        activities: [
          {
            kind: "place",
            title: "A garden",
            description: "Take breaks and stay in one area.",
          },
        ],
      },
    ],
    preparation: [],
    verifyBeforeTrip: ["Check opening times."],
    assumptions: [],
  },
  summary: "Keeping the stops nearby gives you time to rest.",
};
const needsInfo = {
  status: "needs_info",
  question: "Which city would you like to visit?",
};
const datedItinerary = {
  ...itinerary,
  plan: {
    ...itinerary.plan,
    days: [{ ...itinerary.plan.days[0], date: "2027-03-14" }],
  },
};
const invalidDateItinerary = {
  ...datedItinerary,
  plan: {
    ...datedItinerary.plan,
    days: [{ ...datedItinerary.plan.days[0], date: null }],
  },
};
const scriptedReplies = [
  ["No destination yet.", needsInfo],
  ["A visit on 2027-03-14.", datedItinerary],
  ["Invalid optional date fixture.", invalidDateItinerary],
  ["Mixed result branches fixture.", { ...needsInfo, plan: itinerary.plan }],
];
let requests = 0;
let toolResults = 0;
let afterTool;
const kernel = await openRuntime(
  {
    dataDir: join(root, "planner-tools-data"),
    globalModulesDir: join(root, "node_modules"),
    modelOverrides: { default: { id: "offline/archived-trip-tools" } },
  },
  createAgentAdapter(
    {
      specificationVersion: "v2",
      provider: "offline",
      modelId: "archived-trip-tools",
      supportedUrls: {},
      async doGenerate(request) {
        requests++;
        const prompt = JSON.stringify(request.prompt);
        assert.notEqual(request.responseFormat?.type, "json");
        assert.ok(prompt.includes("oneOf"));
        assert.ok(!prompt.includes("intloom.loom-outcome/"));
        assert.ok(prompt.includes("Omit when no date was supplied."));
        assert.ok(prompt.includes("The packaged references are guidance"));
        const tool = request.tools.find(
          ({ name }) => name === "get_pace_guidance",
        );
        assert.equal(tool.inputSchema.type, "object");
        const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 };
        const scripted = scriptedReplies.find(([input]) =>
          prompt.includes(input),
        )?.[1];
        const receivedGuide = request.prompt.some(
          ({ role, content }) =>
            role === "tool" && JSON.stringify(content).includes(guide),
        );
        assert.equal(prompt.includes(guide), receivedGuide);
        if (scripted || receivedGuide) {
          if (receivedGuide) {
            toolResults++;
            const {
              entries: [active],
            } = await kernel.listExes({ status: "recorded" });
            afterTool = await kernel.getExe(active.exeId);
          }
          return {
            finishReason: "stop",
            content: [
              {
                type: "text",
                text: JSON.stringify(scripted ?? itinerary),
              },
            ],
            usage,
            warnings: [],
          };
        }
        return {
          finishReason: "tool-calls",
          content: [
            { type: "text", text: "I will check the pace guidance first." },
            {
              type: "tool-call",
              toolCallId: `pace-${requests}`,
              toolName: "get_pace_guidance",
              input: '{"pace":"relaxed"}',
            },
          ],
          usage,
          warnings: [],
        };
      },
      doStream() {
        throw new Error("Unexpected stream");
      },
    },
    "offline/archived-trip-tools",
  ),
);
try {
  assert.ok(process.argv[2]);
  const local = await kernel.loadLoom({ directory: process.argv[2] });
  const installed = await kernel.loadLoom({ name });
  for (const { loom } of [local, installed]) {
    const { runId } = await kernel.startRun({
      loom,
      input: { prompt: "A day in Suzhou with less walking." },
    });
    let snapshot = await kernel.getRunState(runId);
    const result = runResultSchema.parse(await kernel.waitRun(runId));
    const finished = await kernel.getRunState(runId);
    assert.ok(snapshot.revision < finished.revision);
    for await (const { updateState: update } of kernel.subscribeRunState(
      runId,
      {
        cursor: snapshot.cursor,
        signal: AbortSignal.timeout(10000),
      },
    )) {
      if (!update) continue;
      snapshot = mergeRunStateUpdate(snapshot, update);
      if (snapshot.revision === finished.revision) break;
    }
    assert.deepEqual(snapshot, finished);
    assert.equal(snapshot.state.agentExes, 1);
    assert.deepEqual(snapshot.state.usage.totalTokens, {
      known: 30,
      reportedBy: 1,
    });
    assert.ok(!JSON.stringify(snapshot).includes(itinerary.plan.title));
    assert.deepEqual(await kernel.getRunResult(runId), {
      status: "ready",
      result,
    });
    assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
    const { outcome } = await kernel.getRunOutcome(runId);
    assert.deepEqual(outcome.status, { kind: "ended", reason: "completed" });
    const display = readLoomOutcome(outcome.value);
    assert.equal(display.summary, itinerary.summary);
    assert.equal(display.items[0].label, itinerary.plan.days[0].title);
    assert.deepEqual(display.data, itinerary);
    assert.deepEqual(outcome.value, result.value.data);
    assert.deepEqual(result.files, []);
    const execution = await assertEntryRecords(kernel, "agent", result);
    const facts = (await kernel.listHistory(runId)).filter(
      (item) => item.exeId === execution.exeId,
    );
    assert.deepEqual(
      facts
        .filter((fact) => fact.type === "agent-receipt")
        .map((fact) => fact.usage.totalTokens),
      [30],
    );
    assert.equal(afterTool.exeId, execution.exeId);
    assert.equal(afterTool.completion, undefined);
    assert.deepEqual(afterTool.toolCalls, execution.toolCalls);
    assert.equal(execution.toolCalls.length, 1);
    const { callId, startedAt, endedAt } = execution.toolCalls[0];
    assert.ok(callId && startedAt && endedAt);
    const identity = { callId, startedAt, name: "get_pace_guidance" };
    const settled = { ...identity, endedAt, status: "succeeded" };
    assert.deepEqual(execution.toolCalls, [settled]);
    const events = facts.filter((item) => item.type === "tool-call");
    assert.deepEqual(
      events.map((item) => item.status),
      ["running", "succeeded"],
    );
    assert.deepEqual(
      (await kernel.getHistoryEntry(events[0].historyId)).data.call,
      { ...identity, status: "running" },
    );
    assert.deepEqual(
      (await kernel.getHistoryEntry(events[1].historyId)).data.call,
      settled,
    );
  }
  assert.equal(toolResults, 2);
  for (const [prompt, expected] of scriptedReplies.slice(0, 2)) {
    const { runId } = await kernel.startRun({
      loom: installed.loom,
      input: { prompt },
    });
    const result = runResultSchema.parse(await kernel.waitRun(runId));
    assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
    const display = readLoomOutcome(
      (await kernel.getRunOutcome(runId)).outcome.value,
    );
    assert.deepEqual(display.data, expected);
    assert.equal(display.summary, expected.summary ?? expected.question);
    assert.deepEqual(result.files, []);
    const execution = await assertEntryRecords(kernel, "agent", result);
    assert.equal(execution.toolCalls, undefined);
  }
  for (const [prompt, code, path] of [
    [
      "Invalid optional date fixture.",
      "invalid_type",
      ["plan", "days", 0, "date"],
    ],
    ["Mixed result branches fixture.", "unrecognized_keys", []],
  ]) {
    const { runId } = await kernel.startRun({
      loom: installed.loom,
      input: { prompt },
    });
    const result = runResultSchema.parse(await kernel.waitRun(runId));
    assert.equal(result.execution.status, "failed");
    assert.equal(result.execution.error.type, "validation");
    assert.equal(result.execution.error.details.stage, "output");
    assert.deepEqual(
      result.execution.error.details.issues.map(({ code, path }) => ({
        code,
        path,
      })),
      [{ code, path }],
    );
    assert.equal(Object.hasOwn(result, "value"), false);
    assert.deepEqual(result.files, []);
    const { entries } = await kernel.listExes({ runId });
    assert.equal(entries.length, 1);
    assert.equal(entries[0].toolCalls, undefined);
    assert.equal(Object.hasOwn(entries[0].completion, "value"), false);
  }
  assert.equal(requests, 8);
} finally {
  await kernel.stop();
}
console.log(
  "Trip Planner passed: installed Skill, managed Code tool, validated itinerary, and one Agent EXE per RUN.",
);
