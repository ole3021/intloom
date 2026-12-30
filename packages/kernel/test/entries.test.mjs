import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import {
  artifactIdentity,
  describeDefinition,
  readDefinition,
} from "@intloom/loom-sdk/framework";
import { applicationOperations } from "../dist/operations.js";
import { decodeResult } from "../dist/protocol/decode.js";
import { openRuntime } from "../dist/runtime.js";
import { assertHistoryRebuild } from "./fixtures/history.mjs";
import {
  npmFixture,
  npmLoom,
  projectLoom as name,
  writeJson,
} from "./fixtures/npm.mjs";
import { interaction } from "./fixtures/runtime.mjs";

async function toolbox(root, ids, { revision = 1, defaultEntry } = {}) {
  const directory = await npmLoom(join(root, "author"), {
    usage: "project",
    source: `
      import {z} from ${JSON.stringify(import.meta.resolve("zod"))};
      export default {kind:"code",fn(){throw new Error("not selected")}};
      export const save = {kind:"entry",inputSchema:z.strictObject({note:z.string()}),
        mapInput: ({note}) => note,
        component:{kind:"code",async fn(text,c) {
          await c.storage.set("note",text,{scope:"loom"});
          await c.fs.write({path:"note.md",content:text,deliver:true});
          return c.entryId;
        }},
        mapOutput: (id,input) => [id,input.note]};
      export const read = {kind:"code",async fn(_,c){
        return [c.entryId,await c.storage.get("note",{scope:"loom"})??null,${revision}];
      }};
      export const query = {kind:"agent",instructions:({entryId})=>"Selected "+entryId};
      const inputSchema=z.strictObject({prompt:z.string()});
      export const compose = {kind:"workflow",inputSchema,outputSchema:z.string(),steps:[
        {name:"draft",component:query},
        {name:"review",component:{kind:"agent",modelPurpose:"reasoning",instructions:"Review"}},
      ]};
      export const inspect = {kind:"workflow",inputSchema,outputSchema:z.string(),steps:[
        {name:"draft",component:{kind:"agent",modelPurpose:"reasoning",instructions:"Inspect"}},
      ]};
      export const approve = {kind:"workflow",inputSchema:z.strictObject({}),outputSchema:z.tuple([z.string(),z.string(),z.number()]),steps:[
        {name:"draft",component:{kind:"ask",request:{mode:"text",question:"Name?",schema:z.string().trim().min(2).toUpperCase()}}},
        {name:"finish",component:{kind:"code",fn:(answer,c)=>[c.entryId,answer.value,${revision}]}},
      ]};
    `,
  });
  const path = join(directory, "loom.json");
  const {
    entries: {
      main: { entry, output },
    },
    artifact,
    ...base
  } = JSON.parse(await readFile(path, "utf8"));
  const exports = await import(
    `${pathToFileURL(join(directory, entry.module))}?build=${artifact.buildId}`
  );
  const entries = {};
  for (const id of ids) {
    const selected = readDefinition(exports, id);
    assert.ok(selected.ok, JSON.stringify(selected.issues));
    const ref = { module: entry.module, export: id };
    entries[id] = {
      entry: { ...ref, kind: selected.kind },
      ...(selected.kind === "workflow" && {
        inputSchema: { ...ref, property: "inputSchema" },
      }),
      output,
      ...(id === "save" && {
        name: "Save note",
        inputSchema: ref,
        mapInput: ref,
        output: { note: { type: "markdown", path: "note.md" } },
      }),
      ...describeDefinition(selected, selected.entry?.inputSchema),
    };
  }
  const manifest = {
    ...base,
    loomProtocol: "0.8",
    entries,
    ...(defaultEntry && { defaultEntry }),
    artifact: { formatVersion: 5, files: artifact.files },
  };
  manifest.artifact.buildId = createHash("sha256")
    .update(artifactIdentity(manifest))
    .digest("hex");
  await writeJson(path, manifest);
  return directory;
}

test("a package preflights the selected entry and only binds the selected entry's Steps, input, output and tools", async (t) => {
  let kernel;
  t.after(() => kernel?.stop());
  const { root, dataDir } = await npmFixture(t);
  const ids = ["save", "read", "query", "compose", "inspect"];
  const directory = await toolbox(root, ids);
  const projectDir = join(root, "project");
  const calls = [];
  kernel = await openRuntime({ dataDir }, async ({ instructions, model }) => {
    calls.push([instructions, model]);
    return { text: "done", facts: { model } };
  });
  const ops = applicationOperations(kernel, () => {});
  const call = async (op, request) =>
    decodeResult(op, await ops.call(op, request), request);
  const preview = await call("resolveLoom", { directory, inspectOnly: true });
  assert.equal(preview.usage, "project");
  assert.equal(preview.store, undefined);
  assert.throws(() =>
    decodeResult("resolveLoom", { ...preview, entryKind: "code" }),
  );
  assert.throws(() =>
    decodeResult("resolveLoom", { ...preview, entries: undefined }),
  );
  assert.deepEqual(
    preview.entries.map((e) => e.entryId),
    ids,
  );
  assert.deepEqual(preview.requiredPurposes, ["default", "reasoning"]);
  for (const reasoningEffort of [
    { all: { mode: "fixed", value: "high" } },
    { steps: { noSuchStep: { mode: "fixed", value: "high" } } },
  ]) {
    await assert.rejects(
      call("resolveLoom", {
        directory,
        inspectOnly: true,
        entryId: "query",
        reasoningEffort,
      }),
      { type: "validation", details: { reason: "project-effort-required" } },
    );
  }
  await assert.rejects(call("resolveLoom", { directory }), {
    type: "load",
    details: { reason: "project-required" },
  });
  await assert.rejects(
    kernel.startRun({ loom: preview.loom, entryId: "read", input: {} }),
    /project selection/,
  );
  await assert.rejects(
    kernel.migrateLoom({ loom: preview.loom }),
    /project selection/,
  );
  await mkdir(projectDir);
  await call("project", { action: "init", projectDir });
  await call("project", { action: "add", projectDir, directory });
  const select = { name, projectDir };
  const info = await call("resolveLoom", select);
  const { loom } = info;
  assert.equal(info.entryKind, undefined);
  assert.equal(info.input, undefined);
  assert.equal(loom.source, "project-file");
  assert.deepEqual(info.missingPurposes, ["default", "reasoning"]);
  for (const entryId of [undefined, "missing", "default", "toString"]) {
    await assert.rejects(
      kernel.startRun({ loom, input: {}, entryId }),
      (error) => {
        assert.deepEqual(error.details.entries, ids);
        return true;
      },
    );
  }
  await assert.rejects(
    call("resolveLoom", { ...select, entryId: "unknown" }),
    /Unknown Loom entry/,
  );
  const start = (entryId, input = {}) =>
    call("startRun", { loom, entryId, input });
  assert.deepEqual(
    (await call("resolveLoom", { ...select, entryId: "read" })).missingPurposes,
    [],
  );
  assert.equal(
    (await kernel.waitRun((await start("read")).runId)).execution.status,
    "succeeded",
  );
  await assert.rejects(
    start("query", { prompt: "hello" }),
    /Missing model configuration: default/,
  );
  await kernel.setGlobalSettings({ default: { id: "fixture/query" } });
  await assert.rejects(
    start("inspect"),
    /Missing model configuration: reasoning/,
  );
  assert.equal((await call("runs", { projectDir })).entries.length, 1);
  await kernel.setGlobalSettings({
    default: { id: "fixture/query" },
    reasoning: { id: "fixture/review" },
  });
  const reasoningEffort = { steps: { draft: { mode: "service_default" } } };
  for (const [entryId, purpose] of [
    ["compose", "default"],
    ["inspect", "reasoning"],
  ]) {
    const selected = await call("resolveLoom", {
      ...select,
      entryId,
      reasoningEffort,
    });
    assert.equal(selected.effortPlan[0].modelPurpose, purpose);
    assert.equal(selected.effortPlan[0].choice.source, "step");
  }
  await assert.rejects(
    call("resolveLoom", {
      ...select,
      entryId: "inspect",
      reasoningEffort: { steps: { review: { mode: "author" } } },
    }),
    /Unknown Agent Step/,
  );
  const { runId } = await start("save", { note: "hello" });
  await kernel.waitRun(runId);
  const { outcome } = await call("result", { runId });
  assert.deepEqual(outcome.value, ["save", "hello"], JSON.stringify(outcome));
  assert.equal(outcome.entryId, "save");
  assert.equal(outcome.entryKind, "code");
  assert.equal(outcome.buildId, loom.buildId);
  assert.equal(outcome.outputs.status, "ready");
  assert.equal(outcome.files[0].path, join(projectDir, "note.md"));
  const {
    snapshot: { state },
  } = await call("state", { runId });
  assert.equal(state.entryId, "save");
  assert.equal(state.entryName, "Save note");
  const [created] = (await call("history", { runId })).entries;
  assert.equal(created.entryId, "save");
  const {
    entry: { data },
  } = await call("historyDetail", { runId, historyId: created.historyId });
  assert.equal(data.entryId, "save");
  assert.equal(data.entryName, "Save note");
  await assertHistoryRebuild(kernel, runId);
  for (let i = 0; i < 2; i++) {
    const result = await kernel.waitRun((await start("read")).runId);
    assert.deepEqual(result.value, ["read", "hello", 1]);
    assert.equal(result.outputs.status, "none");
  }
  assert.deepEqual(calls, []);
  const first = await call("runs", { entryId: "read", limit: 1 });
  assert.ok(first.nextCursor);
  assert.equal(first.entries[0].entryId, "read");
  await assert.rejects(
    call("runs", { entryId: "save", cursor: first.nextCursor }),
    /cursor/i,
  );
  assert.equal(
    (await call("runs", { entryId: "save", text: "Save note" })).entries.length,
    1,
  );
  const query = await start("query", { prompt: "Hello" });
  await kernel.waitRun(query.runId);
  assert.deepEqual(calls, [["Selected query", "fixture/query"]]);
  const flow = await start("compose", { prompt: "Hello" });
  await kernel.waitRun(flow.runId);
  assert.deepEqual(calls.slice(1), [
    ["Selected compose", "fixture/query"],
    ["Review", "fixture/review"],
  ]);
});

test("defaultEntry selects a Run without narrowing a package preview or overriding a requested entry", async (t) => {
  const { root, open } = await npmFixture(t);
  const projectDir = join(root, "project");
  await mkdir(projectDir);
  const ids = ["save", "read", "query"];
  const directory = await toolbox(root, ids, { defaultEntry: "read" });
  const kernel = await open();
  await kernel.project({ action: "init", projectDir });
  await kernel.project({ action: "add", projectDir, directory });
  const select = { projectDir, name };
  const overview = decodeResult(
    "resolveLoom",
    await kernel.resolveLoom(select),
  );
  assert.equal(overview.defaultEntry, "read");
  assert.equal(overview.entryId, undefined);
  assert.equal(overview.input, undefined);
  assert.deepEqual(
    overview.entries.map((entry) => entry.entryId),
    ids,
  );
  assert.deepEqual(overview.missingPurposes, ["default"]);
  assert.throws(() =>
    decodeResult("resolveLoom", { ...overview, defaultEntry: "missing" }),
  );
  const { loom } = overview;
  await assert.rejects(
    kernel.startRun({ loom, input: {}, entryId: "missing" }),
    {
      details: { reason: "unknown-entry", entries: ids },
    },
  );
  const { runId } = await kernel.startRun({ loom, input: {} });
  const result = await kernel.waitRun(runId);
  assert.deepEqual(result.value, ["read", null, 1]);
  assert.equal((await kernel.getRunOutcome(runId)).outcome.entryId, "read");
  assert.equal((await kernel.historyPage(runId)).entries[0].entryId, "read");
  const explicit = await kernel.resolveLoom({ ...select, entryId: "save" });
  assert.equal(explicit.defaultEntry, "read");
  assert.equal(explicit.entryId, "save");
  const saved = await kernel.startRun({
    loom,
    input: { note: "hello" },
    entryId: "save",
  });
  assert.deepEqual((await kernel.waitRun(saved.runId)).value, [
    "save",
    "hello",
  ]);

  await toolbox(root, ids, { defaultEntry: "query" });
  const updated = await kernel.resolveLoom({
    ...select,
    reasoningEffort: { all: { mode: "service_default" } },
  });
  assert.equal(updated.entryId, "query");
  assert.notEqual(updated.loom.buildId, loom.buildId);
  await assert.rejects(
    kernel.startRun({ loom: updated.loom, input: { prompt: "Hello" } }),
    /Missing model configuration: default/,
  );
  assert.equal((await kernel.listRuns({ projectDir })).entries.length, 2);
});

test("a waiting Workflow validates and continues its original entry after restart and a same-version rebuild", async (t) => {
  const { root, open } = await npmFixture(t);
  const projectDir = join(root, "project");
  await mkdir(projectDir);
  const directory = await toolbox(root, ["read", "approve"], {
    defaultEntry: "approve",
  });
  const first = await open();
  await first.project({ action: "init", projectDir });
  const { loom } = await first.project({
    action: "add",
    projectDir,
    directory,
  });
  const { runId } = await first.startRun({
    loom,
    input: {},
  });
  const {
    data: { questionId },
  } = await interaction(first, runId);
  await first.stop();
  await toolbox(root, ["read"], { revision: 2 });
  const second = await open();
  const selected = await second.resolveLoom({ projectDir, name });
  assert.notEqual(selected.loom.buildId, loom.buildId);
  assert.equal(selected.entryId, "read");
  await assert.rejects(
    second.startRun({ loom, input: {}, entryId: "approve" }),
    /changed/,
  );
  const next = await second.startRun({ loom: selected.loom, input: {} });
  assert.deepEqual((await second.waitRun(next.runId)).value, ["read", null, 2]);
  await rm(directory, { recursive: true });
  const answer = (value) =>
    second.submitAnswer(questionId, { status: "answered", value });
  assert.equal((await answer("x")).status, "pending");
  assert.equal((await answer(" ada ")).status, "accepted");
  await second.waitRun(runId);
  const { outcome } = await second.getRunOutcome(runId);
  assert.deepEqual(outcome.value, ["approve", "ADA", 1]);
  assert.equal(outcome.buildId, loom.buildId);
  assert.equal(outcome.entryId, "approve");
  await assertHistoryRebuild(second, runId);
});
