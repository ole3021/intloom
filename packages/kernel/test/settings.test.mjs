import { seal } from "./fixtures/seal.mjs";
import assert from "node:assert/strict";
import { chmod, mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { openRuntime } from "../dist/runtime.js";
import {
  npmFixture,
  npmLoom,
  projectLoom,
  writeProject,
} from "./fixtures/npm.mjs";
import { runtimeFixture } from "./fixtures/runtime.mjs";

const globalModels = {
  default: { id: "global/default" },
  coding: { id: "global/medium" },
};
const localModels = {
  default: { id: "local/default" },
  coding: { id: "local/medium" },
};
const agentPackage = {
  entryKind: "agent",
  source: `export default {kind:"agent", instructions:"Report the chosen model"};`,
};
const reply = async ({ model }) => ({ text: model, facts: { model } });

async function runAgent(server, loom, model, workDir) {
  const { runId } = await server.startRun({
    loom,
    input: { prompt: "test" },
    ...(workDir && { workDir }),
  });
  const result = await server.waitRun(runId);
  assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
  const run = await server.getRun(runId);
  assert.deepEqual(
    result.value,
    run.entryKind === "workflow" ? model : { data: model },
  );
  return run;
}

test("standalone settings persist by installation, replace omitted keys, and yield to per-service model and per-Run directory choices", async (t) => {
  let server;
  t.after(() => server?.stop());
  const { root, dataDir, globalModulesDir } = await npmFixture(t);
  const name = "@fixture/standalone";
  const directory = await npmLoom(join(root, "builds"), {
    ...agentPackage,
    name,
  });
  await npmLoom(globalModulesDir, { ...agentPackage, name });
  const saved = join(root, "saved");
  const once = join(root, "once");
  await Promise.all([mkdir(saved), mkdir(once)]);
  const open = async (modelOverrides) => {
    await server?.stop();
    server = await openRuntime(
      { dataDir, globalModulesDir, ...(modelOverrides && { modelOverrides }) },
      reply,
    );
  };
  await open();
  const { loom: local } = await server.resolveLoom({ directory });
  const { loom: npm } = await server.resolveLoom({ name });
  await server.setGlobalSettings(globalModels);
  await server.setLoomSettings(local, { ...localModels, workDir: saved });
  await open({ coding: { id: "once/medium" } });
  assert.deepEqual(await server.getGlobalSettings(), globalModels);
  assert.deepEqual(await server.getLoomSettings(local), {
    ...localModels,
    workDir: saved,
  });
  assert.deepEqual(await server.getLoomSettings(npm), {});
  assert.equal(
    (await runAgent(server, local, "local/default", once)).workDir,
    once,
  );
  const configured = await runAgent(server, local, "local/default");
  assert.equal(configured.workDir, saved);
  assert.equal(configured.workDirSource, "loom");
  const independent = await runAgent(server, npm, "global/default");
  assert.ok(independent.workDir.endsWith(`/runs/${independent.runId}`));

  await server.setLoomSettings(npm, { default: { id: "npm/default" } });
  await npmLoom(globalModulesDir, { ...agentPackage, name, version: "2.0.0" });
  const { loom: upgraded } = await server.resolveLoom({ name });
  assert.equal(
    (await runAgent(server, upgraded, "npm/default")).loom.version,
    "2.0.0",
  );
  assert.equal((await server.getRun(independent.runId)).loom.version, "1.2.3");
  await open({ default: { id: "once/default" } });
  const preview = await server.resolveLoom({ directory, workDir: once });
  assert.deepEqual(preview.effectiveModels.default, {
    model: { id: "once/default" },
    source: "host",
  });
  assert.deepEqual(preview.effectiveModels.coding, {
    model: localModels.coding,
    source: "loom",
  });
  assert.deepEqual(preview.workDir, { source: "request", path: once });
  await runAgent(server, local, "once/default");
  assert.deepEqual(await server.getLoomSettings(local), {
    ...localModels,
    workDir: saved,
  });
  await server.setLoomSettings(local, {});
  await open();
  assert.deepEqual(await server.getLoomSettings(local), {});
  assert.deepEqual(await server.getLoomSettings(upgraded), {
    default: { id: "npm/default" },
  });
  const reset = await runAgent(server, local, "global/default");
  assert.ok(reset.workDir.endsWith(`/runs/${reset.runId}`));
});

test("a missing saved workDir can be inspected and overridden but never silently replaced", async (t) => {
  const { kernel, directory, loom, workspace, root, start } =
    await runtimeFixture(t);
  await kernel.setLoomSettings(loom, { workDir: workspace });
  const moved = join(root, "moved");
  await rename(workspace, moved);
  assert.deepEqual((await kernel.resolveLoom({ directory })).workDir, {
    source: "loom",
    path: workspace,
  });
  await assert.rejects(start(), /Invalid workDir/);
  assert.deepEqual((await kernel.listRuns()).entries, []);
  const { runId } = await start({}, { workDir: moved });
  assert.equal((await kernel.waitRun(runId)).execution.status, "succeeded");
  assert.equal((await kernel.getRun(runId)).workDir, moved);
  assert.deepEqual(await kernel.getLoomSettings(loom), { workDir: workspace });
});

test("two projects using the same npm installation select their own model purpose across upgrades", async (t) => {
  let server;
  t.after(() => server?.stop());
  const { root, dataDir, globalModulesDir } = await npmFixture(t);
  const options = {
    ...agentPackage,
    usage: "project",
    source: `export default {kind:"agent",modelPurpose:"coding",instructions:"test"};`,
  };
  await npmLoom(globalModulesDir, options);
  const a = await writeProject(join(root, "project-a"));
  const b = await writeProject(join(root, "project-b"));
  server = await openRuntime({ dataDir, globalModulesDir }, reply);
  await server.setGlobalSettings(globalModels);
  await server.setProjectSettings(a, localModels);
  await server.setProjectSettings(a, {
    coding: localModels.coding,
  });
  await server.stop();
  server = await openRuntime({ dataDir, globalModulesDir }, reply);
  assert.deepEqual(await server.getProjectSettings(a), {
    coding: localModels.coding,
  });
  assert.deepEqual(await server.getProjectSettings(b), {});
  for (const version of ["1.2.3", "1.4.0"]) {
    await npmLoom(globalModulesDir, { ...options, version });
    for (const [projectDir, model] of [
      [a, "local/medium"],
      [b, "global/medium"],
    ]) {
      const { loom } = await server.resolveLoom({
        name: projectLoom,
        projectDir,
      });
      const run = await runAgent(server, loom, model);
      assert.equal(run.workDir, projectDir);
      assert.equal(run.workDirSource, "project");
      assert.equal(run.loom.version, version);
      await assert.rejects(server.getLoomSettings(loom), /project settings/);
      await assert.rejects(
        server.setLoomSettings(loom, {}),
        /project settings/,
      );
    }
  }
  await server.setProjectSettings(a, {});
  assert.deepEqual(await server.getProjectSettings(a), {});
});

test("starting checks every Workflow branch against the current project's effective models", async (t) => {
  let server;
  t.after(() => server?.stop());
  const { root, dataDir, globalModulesDir } = await npmFixture(t);
  await npmLoom(globalModulesDir, {
    usage: "project",
    entryKind: "workflow",
    source: `const review = {component: {kind: "agent", modelPurpose:"reasoning", instructions: "Review"}};
    export default {kind: "workflow",inputSchema:z.strictObject({prompt:z.string()}),outputSchema:z.string(), steps: [
      {name: "draft", component: {kind: "agent", instructions: "Draft"},
       route: {select: (_, step) => step.input.prompt === "skip review" ? "skip":"review",
         cases:{skip:"[END_WORKFLOW]",review:"review"}}},
      {name: "review", ...review}, {name: "recheck", ...review}
    ]};`,
  });
  const a = await writeProject(join(root, "project-a"));
  const b = await writeProject(join(root, "project-b"));
  const calls = [];
  server = await openRuntime({ dataDir, globalModulesDir }, (request) => {
    calls.push(request.model);
    return reply(request);
  });
  const select = (projectDir) =>
    server.resolveLoom({ name: projectLoom, projectDir });
  const submit = (loom, prompt) => server.startRun({ loom, input: { prompt } });
  const original = await select(a);
  const purposes = ["default", "reasoning"];
  assert.deepEqual(original.requiredPurposes, purposes);
  assert.deepEqual(original.missingPurposes, purposes);
  await assert.rejects(submit(original.loom, "skip review"), {
    type: "validation",
    details: { missingPurposes: purposes },
  });

  const global = { default: { id: "global/default" } };
  const high = { reasoning: { id: "a/high" } };
  await server.setGlobalSettings(global);
  await server.setProjectSettings(a, high);
  const ready = await select(a);
  const other = await select(b);
  assert.deepEqual(ready.effectiveModels, {
    default: { model: global.default, source: "global" },
    reasoning: { model: high.reasoning, source: "project" },
  });
  assert.deepEqual(other.effectiveModels, {
    default: { model: global.default, source: "global" },
  });
  assert.deepEqual(ready.workDir, { source: "project", path: a });
  assert.deepEqual(ready.missingPurposes, []);
  assert.deepEqual(other.missingPurposes, ["reasoning"]);
  const missingHigh = {
    type: "validation",
    details: { missingPurposes: ["reasoning"] },
  };
  await assert.rejects(submit(other.loom, "skip review"), missingHigh);
  await server.setProjectSettings(a, {});
  await assert.rejects(submit(ready.loom, "skip review"), missingHigh);
  assert.deepEqual((await server.listRuns()).entries, []);
  assert.deepEqual((await server.listExecutions()).entries, []);
  assert.deepEqual(calls, []);

  await server.setProjectSettings(a, high);
  await runAgent(server, original.loom, "a/high");
  assert.deepEqual(calls, ["global/default", "a/high", "a/high"]);
  assert.deepEqual(await server.getGlobalSettings(), global);
  await server.setGlobalSettings({
    ...global,
    reasoning: { id: "global/high" },
  });
  await server.setProjectSettings(a, { default: { id: "a/default" } });
  await runAgent(server, original.loom, "global/high");
  assert.deepEqual(calls.slice(3), ["a/default", "global/high", "global/high"]);

  const shared = { id: "a/shared" };
  await server.setProjectSettings(a, { default: shared, reasoning: shared });
  const sameModel = await select(a);
  assert.deepEqual(sameModel.requiredPurposes, purposes);
  assert.deepEqual(sameModel.missingPurposes, []);
  await runAgent(server, sameModel.loom, shared.id);
  assert.deepEqual(calls.slice(6), [shared.id, shared.id, shared.id]);
});

test("a same-version local rebuild replaces the model requirement on direct submission", async (t) => {
  const { kernel, directory, loom, start } = await runtimeFixture(t, {
    ...agentPackage,
    agent: reply,
    runtime: { modelOverrides: {} },
  });
  await kernel.setGlobalSettings(globalModels);
  const preview = await kernel.resolveLoom({ directory });
  assert.deepEqual(preview.requiredPurposes, ["default"]);
  assert.deepEqual(preview.missingPurposes, []);
  await writeFile(
    join(directory, "main.js"),
    `export default {kind:"agent",modelPurpose:"reasoning",instructions:"Review"};`,
  );
  await seal(directory);
  await assert.rejects(start({ prompt: "review" }), { type: "load" });
  const current = await kernel.resolveLoom({ directory });
  await assert.rejects(
    kernel.startRun({ loom: current.loom, input: { prompt: "review" } }),
    {
      type: "validation",
      details: { missingPurposes: ["reasoning"] },
    },
  );
  assert.deepEqual((await kernel.listRuns()).entries, []);
  await kernel.setGlobalSettings({});
  await kernel.setLoomSettings(loom, { reasoning: { id: "local/high" } });
  await runAgent(kernel, current.loom, "local/high");
});

test("resume checks even the models of committed Steps before reopening a failed Run", async (t) => {
  const { kernel, loom, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    agent: reply,
    runtime: { modelOverrides: {} },
    source: `export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.string(), steps:[
      {name:"review", component:{kind:"agent", modelPurpose:"reasoning", instructions:"Review"}},
      {name:"save", component:{kind:"code", async fn(_, ctx) {
        if (!await ctx.storage.get("attempted",{scope:"loom"})) {
          await ctx.storage.set("attempted", true,{scope:"loom"});
          throw new Error("Retry save");
        }
        return "saved";
      }}}
    ]};`,
  });
  const configured = { reasoning: { id: "local/high" } };
  await kernel.setLoomSettings(loom, configured);
  const { runId } = await start({ prompt: "review" });
  assert.equal((await kernel.waitRun(runId)).execution.status, "failed");
  const before = await kernel.getRunState(runId);
  const outcome = await kernel.getRunOutcome(runId);
  const history = await kernel.listHistory(runId);
  await kernel.setLoomSettings(loom, {});
  await assert.rejects(kernel.resumeRun(runId), {
    type: "validation",
    details: { missingPurposes: ["reasoning"] },
  });
  assert.deepEqual(await kernel.getRunState(runId), before);
  assert.deepEqual(await kernel.getRunOutcome(runId), outcome);
  assert.deepEqual(await kernel.listHistory(runId), history);
  await kernel.setLoomSettings(loom, configured);
  await kernel.resumeRun(runId);
  assert.equal((await kernel.waitRun(runId)).value, "saved");
});

test("a failure after the terminal Step has no Step to resume, even with missing models", {
  skip: process.getuid?.() === 0,
}, async (t) => {
  const { kernel, loom, start } = await runtimeFixture(t, {
    entryKind: "workflow",
    source: `import {chmod} from "node:fs/promises";
      export default {kind:"workflow",inputSchema:sdk.loomInputSchema,outputSchema:z.null(),steps:[
        {name:"finish",component:{kind:"code",async fn(_,ctx) {
          await ctx.fs.mkdtemp({directory:ctx.tempDir});
          await chmod(ctx.tempDir, 0o500);
          return null;
        }},route:"[END_WORKFLOW]"},
        {name:"review",component:{kind:"agent",instructions:"Review"}}
      ]};`,
  });
  await kernel.setLoomSettings(loom, { default: { id: "fixture/review" } });
  const { runId } = await start();
  const { tempDir } = await kernel.getRun(runId);
  try {
    const { execution } = await kernel.waitRun(runId);
    assert.equal(execution.error.message, "Run finalization failed");
    await kernel.setLoomSettings(loom, {});
    await assert.rejects(kernel.resumeRun(runId), /no failed Workflow Step/);
  } finally {
    await chmod(tempDir, 0o700);
  }
});

test("Agent compatibility warnings preserve the chosen model, tool round, final JSON and unknown usage", async (t) => {
  const model = { id: "fixture/high", capabilities: { toolsWithJson: false } };
  const { kernel, start } = await runtimeFixture(t, {
    runtime: { modelOverrides: { reasoning: model } },
    entryKind: "agent",
    tools: {
      entry: [
        {
          name: "value",
          parameters: {
            type: "object",
            properties: {},
            additionalProperties: false,
          },
        },
      ],
    },
    source: `export default {kind:"agent",modelPurpose:"reasoning",instructions:"test",resultSchema:z.number(),
      tools:[{kind:"code",name:"value",description:"Read the value",fn:()=>4}]};`,
    async agent(request, _signal, invokeTool) {
      assert.equal(request.model, model.id);
      const tool = await invokeTool("value", {});
      return {
        text: JSON.stringify(tool.value),
        facts: { model: request.model },
      };
    },
  });
  const { runId } = await start({ prompt: "test" });
  assert.deepEqual((await kernel.waitRun(runId)).value, { data: 4 });
  const [execution] = (await kernel.listExecutions({ runId })).entries;
  assert.equal(execution.toolCalls[0].status, "succeeded");
  assert.deepEqual((await kernel.getRunState(runId)).state.usage, {});
  const warnings = (await kernel.listHistory(runId)).filter(
    (entry) => entry.type === "model-warning",
  );
  assert.equal(warnings.length, 1);
  assert.deepEqual((await kernel.getHistoryEntry(warnings[0].historyId)).data, {
    executionId: execution.executionId,
    model: model.id,
    capability: "toolsWithJson",
  });
});
