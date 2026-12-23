import assert from "node:assert/strict";
import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { mergeRunStateUpdate, runResultSchema } from "@intloom/kernel";
import { readLoomOutcome } from "@intloom/loom-sdk";
import { assertEntryRecords } from "./entry-records.mjs";

import { itinerary, needsInfo } from "./example-data.mjs";
import { startServer } from "@intloom/kernel/diagnostics";
import { modelOverrides, modelResponse } from "./offline-model.mjs";

process.env.OPENAI_API_KEY = "offline-cli-fixture";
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
const kernel = await startServer({
  dataDir: join(root, "planner-tools-data"),
  globalModulesDir: join(root, "node_modules"),
  modelOverrides,
});
let requests = 0;
let toolResults = 0;
let afterTool;
globalThis.fetch = (input, init) =>
  modelResponse(new Request(input, init), async (body) => {
    requests++;
    const prompt = JSON.stringify(body.input);
    assert.equal(body.text?.format?.type ?? "text", "text");
    assert.ok(prompt.includes("oneOf"));
    assert.ok(!prompt.includes("intloom.loom-outcome/"));
    assert.ok(prompt.includes("Omit when no date was supplied."));
    assert.ok(prompt.includes("The packaged references are guidance"));
    if (prompt.includes("Correct only the format")) {
      assert.equal(body.tools?.length ?? 0, 0);
      return { value: { ...needsInfo, plan: itinerary.plan } };
    }
    const tool = body.tools.find(({ name }) => name === "get_pace_guidance");
    assert.equal(tool.parameters.type, "object");
    if (prompt.includes("No destination yet.")) return { value: needsInfo };
    if (prompt.includes("Mixed result branches fixture."))
      return { value: { ...needsInfo, plan: itinerary.plan } };
    const receivedGuide = body.input.some(
      (item) =>
        item.type === "function_call_output" &&
        JSON.stringify(item).includes(guide),
    );
    assert.equal(prompt.includes(guide), receivedGuide);
    if (!receivedGuide)
      return { tool: { name: tool.name, args: { pace: "relaxed" } } };
    toolResults++;
    const {
      entries: [active],
    } = await kernel.listExecutions({ status: "recorded" });
    afterTool = await kernel.getExecution(active.executionId);
    return { value: itinerary };
  });
try {
  assert.ok(process.argv[2]);
  const local = await kernel.resolveLoom({ directory: process.argv[2] });
  const installed = await kernel.resolveLoom({ name });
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
    assert.equal(snapshot.state.agentExecutionCount, 1);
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
      (item) => item.executionId === execution.executionId,
    );
    assert.deepEqual(
      facts
        .filter((fact) => fact.type === "agent-receipt")
        .map((fact) => fact.usage.totalTokens),
      [15, 15],
    );
    assert.equal(afterTool.executionId, execution.executionId);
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
  async function runInstalled(prompt) {
    const { runId } = await kernel.startRun({
      loom: installed.loom,
      input: { prompt },
    });
    return runResultSchema.parse(await kernel.waitRun(runId));
  }
  const clarification = await runInstalled("No destination yet.");
  const { outcome } = await kernel.getRunOutcome(clarification.runId);
  const display = readLoomOutcome(outcome.value);
  assert.equal(display.summary, needsInfo.question);
  assert.deepEqual(display.data, needsInfo);
  assert.deepEqual(clarification.files, []);
  const agent = await assertEntryRecords(kernel, "agent", clarification);
  assert.equal(agent.toolCalls, undefined);

  const invalid = await runInstalled("Mixed result branches fixture.");
  assert.equal(invalid.execution.status, "failed");
  const { error } = invalid.execution;
  assert.equal(error.type, "validation");
  assert.equal(error.details.stage, "output");
  assert.deepEqual(
    error.details.issues.map(({ code, path }) => ({ code, path })),
    [{ code: "unrecognized_keys", path: [] }],
  );
  assert.equal(Object.hasOwn(invalid, "value"), false);
  assert.deepEqual(invalid.files, []);
  const { entries } = await kernel.listExecutions({ runId: invalid.runId });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].toolCalls, undefined);
  assert.equal(Object.hasOwn(entries[0].completion, "value"), false);
  assert.equal(entries[0].completion.agent.metrics.corrections, 1);
  assert.equal(requests, 7);
} finally {
  await kernel.stop();
}
console.log(
  "Trip Planner passed: installed Skill, managed Code tool, validated itinerary, and one Agent Execution per Run.",
);
