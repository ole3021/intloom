import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, writeFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { interaction, runtimeFixture } from "./fixtures/runtime.mjs";
import { seal } from "./fixtures/seal.mjs";
import { assertHistoryRebuild } from "./fixtures/history.mjs";
import { openRuntime } from "../dist/runtime.js";
import { applicationOperations } from "../dist/operations.js";
import { decodeResult } from "../dist/protocol/decode.js";

const ref = { type: "openai_compatible", instance: "test", model: "review" };
const fixed = (value) => ({ mode: "fixed", value });
const author = { mode: "author" };
const service = { mode: "service_default" };
const suggested =
  'const agent={kind:"agent",modelPurpose:"reasoning",instructions:"Review",modelOptions:{reasoningEffort:"medium"}};';
const workflow =
  suggested +
  `export default {kind:"workflow",steps:[
  {name:"first",exec:agent},
  {name:"second",exec:agent,input:{transform:({data})=>data},modelOptions:{reasoningEffort:"high"}}
]}`;
const request = { prompt: "check" };
const scope = { scope: "global" };
function client(kernel) {
  const { call } = applicationOperations(kernel, () => {});
  return async (name, input) => decodeResult(name, await call(name, input));
}
async function project(t, options = {}) {
  const received = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    received.push(body);
    if (options.fail?.(received.length)) {
      res.writeHead(503);
      res.end("unavailable");
      return;
    }
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify({
        model: "reviewed",
        ...options.metadata?.(received.length),
        choices: [
          {
            finish_reason: "stop",
            message: { role: "assistant", content: "ok" },
          },
        ],
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const context = await runtimeFixture(t, {
    entryKind: options.entryKind ?? "workflow",
    source: options.source ?? workflow,
  });
  const call = client(context.kernel);
  const configure = async (choices, create = false, capabilities) =>
    call("saveProvider", {
      type: ref.type,
      instance: ref.instance,
      create,
      config: {
        authMethod: "none",
        baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
        models: {
          review: {
            ...(choices && { parameters: { reasoningEffort: { choices } } }),
            ...(capabilities && { capabilities }),
          },
        },
      },
    });
  await configure(["none", "low", "medium", "high", "max"], true);
  const set = async (value) =>
    call("setModel", {
      ...scope,
      purpose: "reasoning",
      model:
        value === undefined
          ? ref
          : { ...ref, options: { reasoningEffort: value } },
    });
  await set();
  const preview = async (reasoningEffort) =>
    (await call("loadLoom", { directory: context.directory, reasoningEffort }))
      .effortPlan;
  const run = async (reasoningEffort) => {
    const { runId } = await context.start(request, { reasoningEffort });
    const result = await context.kernel.waitRun(runId);
    assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
    return runId;
  };
  return { ...context, received, call, configure, set, preview, run };
}
const values = (rows) => rows.map((row) => row.effective.value);
const sent = (requests) => requests.map((body) => body.reasoning_effort);

test("Run and Step policies override saved effort, with distinct author, omit and none requests", async (t) => {
  const { received, call, preview, run, set, kernel } = await project(t);
  assert.deepEqual(values(await preview()), ["medium", "high"]);
  await set("low");
  assert.deepEqual(values(await preview()), ["low", "low"]);
  assert.deepEqual(values(await preview({ all: author })), ["medium", "high"]);
  const mixed = { all: fixed("low"), steps: { second: author } };
  const plan = await preview(mixed);
  assert.deepEqual(values(plan), ["low", "high"]);
  assert.deepEqual(plan[1].choice, { source: "step", mode: "author" });
  assert.deepEqual(plan[1].setting, { source: "global", value: "low" });
  assert.equal(received.length, 0);
  const runId = await run(mixed);
  const history = await call("history", { runId });
  const receipts = history.entries.filter(
    (row) => row.type === "agent-receipt",
  );
  assert.deepEqual(
    receipts.map((row) => row.effort),
    plan.map((p) => ({ ...p, requested: p.effective.value })),
  );
  assert.equal(receipts[1].modelRef.options.reasoningEffort, "high");
  const detail = await call("historyDetail", {
    runId,
    historyId: receipts[1].historyId,
  });
  assert.deepEqual(detail.entry.data.facts.effort, receipts[1].effort);
  await run({ all: fixed("max"), steps: { first: service } });
  await run({ all: service, steps: { second: fixed("none") } });
  assert.deepEqual(sent(received), [
    "low",
    "high",
    undefined,
    "max",
    undefined,
    "none",
  ]);
  assert.equal(
    (await kernel.getGlobalSettings()).reasoning.options.reasoningEffort,
    "low",
  );
  await set(null);
  assert.equal(
    (await call("getSettings", scope)).reasoning.options.reasoningEffort,
    null,
  );
  const defaultRun = await run();
  const last = (await kernel.listHistory(defaultRun)).find(
    (e) => e.type === "agent-receipt",
  );
  assert.deepEqual(last.modelRef, ref);
  assert.equal(last.effort.setting.value, null);
  assert.deepEqual(sent(received.slice(-2)), [undefined, undefined]);
  assert.deepEqual(values(await preview({ all: author })), ["medium", "high"]);
  await assertHistoryRebuild(kernel, runId);
});

test("receipt keeps requested and reported levels separate through history, completion and rebuild", async (t) => {
  const { run, call, kernel } = await project(t, {
    metadata: (i) => ({
      reasoning_effort: i === 1 ? "low" : "medium",
      usage: {
        completion_tokens: 20,
        total_tokens: 50,
        completion_tokens_details: { reasoning_tokens: i === 1 ? 0 : 8 },
      },
    }),
  });
  const runId = await run({ all: fixed("high"), steps: { second: service } });
  const entries = (await call("history", { runId })).entries.filter(
    (e) => e.type === "agent-receipt",
  );
  const exes = (await kernel.listExes({ runId })).entries;
  assert.equal(entries.length, 2);
  assert.equal(entries[0].effort.requested, "high");
  assert.equal(entries[0].effort.reported, "low");
  assert.equal(entries[0].usage.reasoningTokens, 0);
  assert.equal("requested" in entries[1].effort, false);
  assert.equal(entries[1].effort.reported, "medium");
  assert.equal(entries[1].effort.effective.source, "service_default");
  assert.equal(entries[1].usage.reasoningTokens, 8);
  for (const entry of entries) {
    const detail = await call("historyDetail", {
      runId,
      historyId: entry.historyId,
    });
    const facts = detail.entry.data.facts;
    assert.deepEqual(facts.effort, entry.effort);
    assert.deepEqual(facts.usage, entry.usage);
    assert.deepEqual(
      exes.find((e) => e.exeId === entry.exeId).completion.agent,
      facts,
    );
  }
  const state = (await call("state", { runId })).snapshot.state;
  assert.deepEqual(state.usage.reasoningTokens, { known: 8, reportedBy: 2 });
  assert.deepEqual(state.usage.totalTokens, { known: 100, reportedBy: 2 });
  await assertHistoryRebuild(kernel, runId);
});

test("validate only the final choice and keep unknown capabilities distinct", async (t) => {
  const { configure, preview, received, run, set, start, kernel } =
    await project(t);
  await set("medium");
  await configure(["low", "high"]);
  assert.deepEqual(
    (await preview()).map((row) => row.issue),
    ["unsupported_effort", "unsupported_effort"],
  );
  await assert.rejects(
    start(request, { reasoningEffort: { steps: { first: fixed("low") } } }),
    (error) => {
      assert.deepEqual(error.details.invalid, [
        {
          target: "second",
          value: "medium",
          choices: ["low", "high"],
          issue: "unsupported_effort",
        },
      ]);
      return true;
    },
  );
  assert.equal((await kernel.listRuns()).entries.length, 0);
  await run({ all: fixed("low") });
  assert.deepEqual(sent(received), ["low", "low"]);
  assert.equal(
    (await kernel.getGlobalSettings()).reasoning.options.reasoningEffort,
    "medium",
  );
  await set();
  const automatic = await preview();
  assert.equal(automatic[0].warning, "unsupported_suggestion");
  assert.deepEqual(values(automatic), [undefined, "high"]);
  await configure(undefined);
  assert.equal((await preview())[1].warning, "unknown_suggestion");
  assert.equal(
    (await preview({ all: fixed("custom") }))[0].warning,
    "unknown_effort",
  );
  await run({ steps: { second: fixed("custom") } });
  assert.deepEqual(sent(received.slice(-2)), [undefined, "custom"]);
  await configure(["high"], false, { reasoning: false });
  assert.deepEqual((await preview())[0].choices, []);
  await assert.rejects(
    start(request, { reasoningEffort: { all: fixed("high") } }),
    /Unsupported/,
  );
  await configure([]);
  assert.equal((await preview())[1].warning, "unsupported_suggestion");
  await configure(["low", "high"]);
  assert.deepEqual(
    values(await preview({ all: fixed("high"), steps: { first: author } })),
    [undefined, "high"],
  );
});

test("a continuation keeps its accepted intent across restart and replaces or clears it atomically", async (t) => {
  const { kernel, received, call, start, dataDir, directory } = await project(
    t,
    { fail: (n) => n > 1 && n < 5 },
  );
  const initial = { all: fixed("low"), steps: { second: fixed("max") } };
  const { runId } = await start(request, { reasoningEffort: initial });
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  assert.deepEqual(sent(received), ["low", "max"]);
  assert.deepEqual(
    (await call("previewResume", { runId })).reasoningEffort,
    initial,
  );
  await assertHistoryRebuild(kernel, runId);
  await kernel.stop();
  await rm(directory, { recursive: true });
  const reopened = await openRuntime({ dataDir });
  try {
    const next = client(reopened);
    const resume = async (reasoningEffort) => {
      await next("resume", {
        runId,
        ...(reasoningEffort !== undefined && { reasoningEffort }),
      });
      return (await reopened.waitRun(runId)).execution.status;
    };
    await reopened.setGlobalSettings({
      reasoning: { ...ref, options: { reasoningEffort: "medium" } },
    });
    assert.deepEqual(
      values((await next("previewResume", { runId })).effortPlan),
      ["low", "max"],
    );
    assert.deepEqual(
      values(
        (await next("previewResume", { runId, reasoningEffort: null }))
          .effortPlan,
      ),
      ["medium", "medium"],
    );
    await assert.rejects(resume({ all: fixed("unsupported") }), /Unsupported/);
    assert.equal(await resume(), "failed");
    assert.deepEqual((await reopened.getRun(runId)).reasoningEffort, initial);
    const replacement = { steps: { second: author } };
    assert.equal(await resume(replacement), "failed");
    assert.deepEqual(
      (await reopened.getRun(runId)).reasoningEffort,
      replacement,
    );
    assert.equal(await resume(null), "succeeded");
    assert.equal((await reopened.getRun(runId)).reasoningEffort, undefined);
    assert.deepEqual(sent(received), ["low", "max", "max", "high", "medium"]);
    const receipts = (await reopened.listHistory(runId)).filter(
      (e) => e.type === "agent-receipt",
    );
    assert.deepEqual(
      receipts.map((r) => r.effort.effective.value),
      ["low", "medium"],
    );
    await assertHistoryRebuild(reopened, runId);
    await assert.rejects(
      next("previewResume", { runId }),
      /no failed Workflow/,
    );
  } finally {
    await reopened.stop();
  }
});

test("an Agent entry accepts only a Run choice, including raw model-specific levels", async (t) => {
  const { start, run, preview, received } = await project(t, {
    entryKind: "agent",
    source: `${suggested}export default agent`,
  });
  assert.equal((await preview())[0].step, undefined);
  for (const reasoningEffort of [
    {},
    { steps: {} },
    { steps: { entry: author } },
    { all: { mode: "author", value: "high" } },
    { all: fixed("@service") },
  ]) {
    await assert.rejects(start(request, { reasoningEffort }), {
      type: "validation",
    });
  }
  await run({ all: fixed("max") });
  assert.deepEqual(sent(received), ["max"]);
});

test("old artifacts remain executable and do not invent Step assignments", async (t) => {
  const { directory, kernel, received, call } = await project(t, {
    source: `export default {kind:"workflow",steps:[
    {name:"legacy",exec:{kind:"agent",instructions:"review",modelPurpose:"reasoning_low"}}
  ]}`,
  });
  const { artifact } = JSON.parse(
    await readFile(join(directory, "loom.json"), "utf8"),
  );
  delete artifact.definition.steps[0].agent;
  await seal(directory, { definition: artifact.definition });
  const { loom, effortPlan } = await call("loadLoom", { directory });
  assert.deepEqual(
    effortPlan.map((e) => e.modelPurpose),
    ["reasoning_low"],
  );
  assert.equal(effortPlan[0].step, undefined);
  await assert.rejects(
    call("loadLoom", {
      directory,
      reasoningEffort: { steps: { legacy: author } },
    }),
    /Rebuild/,
  );
  const { runId } = await kernel.startRun({
    loom,
    input: request,
    reasoningEffort: { all: fixed("high") },
  });
  assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
  assert.deepEqual(sent(received), ["high"]);
});

test("effort cannot select a Code Step, revive a removed model or force an unsupported host adapter", async (t) => {
  const { start, kernel, directory, loom } = await runtimeFixture(t, {
    entryKind: "workflow",
    source:
      suggested +
      `export default {kind:"workflow",steps:[
    {name:"first",exec:agent},{name:"save",exec:{kind:"code",fn:()=>true}}
  ]}`,
  });
  await kernel.setGlobalSettings({ reasoning: { id: "legacy/model" } });
  const catalog = await kernel.loadLoom({ directory });
  assert.equal(catalog.effortPlan[0].warning, "unsupported_suggestion");
  await assert.rejects(
    start(request, { reasoningEffort: { all: fixed("high") } }),
    /Unsupported/,
  );
  for (const name of ["save", "absent"])
    await assert.rejects(
      start(request, { reasoningEffort: { steps: { [name]: service } } }),
      /Unknown Agent Step/,
    );
  await writeFile(
    join(kernel.dataDir, "settings.json"),
    JSON.stringify({ schemaVersion: 1, models: { reasoning: ref } }),
  );
  await assert.rejects(
    kernel.startRun({
      loom,
      input: request,
      reasoningEffort: { all: service },
    }),
    /not found/,
  );
  const code = await runtimeFixture(t);
  await assert.rejects(
    code.start({}, { reasoningEffort: { all: fixed("low") } }),
    /requires an Agent/,
  );
});

test("an answer keeps the accepted model choice while a later Run reads the new setting", async (t) => {
  const { kernel, start, received, set, call } = await project(t, {
    source: `${suggested}
    export default {kind:"workflow",steps:[
      {name:"confirm",exec:{kind:"code",async fn(_,context){
        await context.user.ask({mode:"confirm",question:"Check?"});
        return "ready";
      }}},
      {name:"review",exec:agent,input:{transform:({data})=>data}}
    ]}`,
  });
  await set("low");
  const { runId } = await start(request);
  const { data: question } = await interaction(kernel, runId);
  await assert.rejects(call("previewResume", { runId }), /no failed Workflow/);
  await set("high");
  await kernel.submitAnswer(question.questionId, {
    status: "answered",
    value: true,
  });
  assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
  const second = await start(request);
  const { data: again } = await interaction(kernel, second.runId);
  await kernel.submitAnswer(again.questionId, {
    status: "answered",
    value: true,
  });
  assert.equal(
    (await kernel.waitRun(second.runId)).execution.status,
    "succeeded",
  );
  assert.deepEqual(sent(received), ["low", "high"]);
});

test("a skipped branch is validated before admission but never records a request", async (t) => {
  const { kernel, start, received, run } = await project(t, {
    source: `${suggested}
    export default {kind:"workflow",steps:[
      {name:"review",exec:agent,output:{transform: data=>({data,next:"_completed_"})}},
      {name:"recheck",exec:agent,input:{transform:({data})=>data}}
    ]}`,
  });
  await assert.rejects(
    start(request, {
      reasoningEffort: { steps: { recheck: fixed("missing") } },
    }),
    /recheck/,
  );
  assert.deepEqual(received, []);
  const runId = await run({ steps: { recheck: fixed("high") } });
  const receipts = (await kernel.listHistory(runId)).filter(
    (row) => row.type === "agent-receipt",
  );
  assert.deepEqual(
    receipts.map((row) => row.effort.step),
    ["review"],
  );
  assert.deepEqual(sent(received), ["medium"]);
});
