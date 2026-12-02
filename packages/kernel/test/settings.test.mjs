import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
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
  thinkingMedium: { id: "global/medium" },
};
const localModels = {
  default: { id: "local/default" },
  thinkingMedium: { id: "local/medium" },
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
  assert.deepEqual(result.value, { data: model });
  return server.getRun(runId);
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
  const { loom: local } = await server.loadLoom({ directory });
  const { loom: npm } = await server.loadLoom({ name });
  await server.setGlobalSettings(globalModels);
  await server.setLoomSettings(local, { ...localModels, workDir: saved });
  await open({ thinkingMedium: { id: "once/medium" } });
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
  assert.equal((await runAgent(server, local, "local/default")).workDir, saved);
  const independent = await runAgent(server, npm, "global/default");
  assert.ok(independent.workDir.endsWith(`/runs/${independent.runId}`));

  await server.setLoomSettings(npm, { default: { id: "npm/default" } });
  await npmLoom(globalModulesDir, { ...agentPackage, name, version: "2.0.0" });
  const { loom: upgraded } = await server.loadLoom({ name });
  assert.equal(
    (await runAgent(server, upgraded, "npm/default")).loom.version,
    "2.0.0",
  );
  assert.equal((await server.getRun(independent.runId)).loom.version, "1.2.3");
  await open({ default: { id: "once/default" } });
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

test("two projects using the same npm installation select their own thinking tier across upgrades", async (t) => {
  let server;
  t.after(() => server?.stop());
  const { root, dataDir, globalModulesDir } = await npmFixture(t);
  const options = {
    ...agentPackage,
    usage: "project",
    source: `export default {kind:"agent",thinking:"medium",instructions:"test"};`,
  };
  await npmLoom(globalModulesDir, options);
  const a = await writeProject(join(root, "project-a"));
  const b = await writeProject(join(root, "project-b"));
  server = await openRuntime({ dataDir, globalModulesDir }, reply);
  await server.setGlobalSettings(globalModels);
  await server.setProjectSettings(a, localModels);
  await server.setProjectSettings(a, {
    thinkingMedium: localModels.thinkingMedium,
  });
  await server.stop();
  server = await openRuntime({ dataDir, globalModulesDir }, reply);
  assert.deepEqual(await server.getProjectSettings(a), {
    thinkingMedium: localModels.thinkingMedium,
  });
  assert.deepEqual(await server.getProjectSettings(b), {});
  for (const version of ["1.2.3", "1.4.0"]) {
    await npmLoom(globalModulesDir, { ...options, version });
    for (const [projectDir, model] of [
      [a, "local/medium"],
      [b, "global/medium"],
    ]) {
      const { loom } = await server.loadLoom({ name: projectLoom, projectDir });
      const run = await runAgent(server, loom, model);
      assert.equal(run.workDir, projectDir);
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

test("Agent compatibility warnings preserve the chosen model, tool round, final JSON and unknown usage", async (t) => {
  const model = { id: "fixture/high", capabilities: { toolsWithJson: false } };
  const { kernel, start } = await runtimeFixture(t, {
    runtime: { modelOverrides: { thinkingHigh: model } },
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
    source: `export default {kind:"agent",thinking:"high",instructions:"test",resultSchema:z.number(),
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
  const [exe] = (await kernel.listExes({ runId })).entries;
  assert.equal(exe.toolCalls[0].status, "succeeded");
  assert.deepEqual((await kernel.getRunState(runId)).state.usage, {});
  const warnings = (await kernel.listHistory(runId)).filter(
    (entry) => entry.type === "model-warning",
  );
  assert.equal(warnings.length, 1);
  assert.deepEqual((await kernel.getHistoryEntry(warnings[0].historyId)).data, {
    exeId: exe.exeId,
    model: model.id,
    capability: "toolsWithJson",
  });
});
