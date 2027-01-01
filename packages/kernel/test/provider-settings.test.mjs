import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runtimeFixture } from "./fixtures/runtime.mjs";
import { npmFixture, writeProject, writeJson } from "./fixtures/npm.mjs";
import { createProviderStore } from "../dist/providers/store.js";
import { applicationOperations } from "../dist/operations.js";
import { loomDataKey, settingsFile } from "../dist/paths.js";
import { decodeResult } from "../dist/protocol/decode.js";
import {
  connectionFor,
  modelDirectory,
  providerCatalog,
} from "../dist/providers/catalog.js";
const id = { type: "openai_compatible", instance: "work" };
const local = { ...id, model: "team/review" };
const strong = { ...local, options: { reasoningEffort: "high" } };
const config = {
  baseUrl: "http://127.0.0.1:8080/v1",
  authMethod: "none",
  models: {
    "team/review": {
      parameters: { reasoningEffort: { choices: ["low", "high"] } },
    },
  },
};
const globalScope = { scope: "global" };
async function read(path) {
  return JSON.parse(await readFile(path, "utf8"));
}
async function app(t) {
  const { dataDir, kernel } = await runtimeFixture(t);
  return { dataDir, call: applicationOperations(kernel, () => {}).call };
}

test("provider connections, conflicts, template rules and hand edits use one file", async (t) => {
  const { dataDir, call } = await app(t);
  const file = join(dataDir, "providers.json");
  const catalog = decodeResult(
    "providerCatalog",
    await call("providerCatalog", {}),
  );
  assert.ok(catalog.providers.minimax_china_api_key);
  assert.ok(catalog.providers.opencode_zen_api_key);
  const created = await call("saveProvider", {
    type: id.type,
    create: true,
    config,
  });
  assert.equal(created.name, "默认");
  assert.match(created.instance, /^p_/);
  assert.equal(created.status, "none");
  const second = decodeResult(
    "saveProvider",
    await call("saveProvider", { ...id, create: true, config }),
  );
  assert.deepEqual(
    second.models.map((m) => m.id),
    [local.model],
  );
  await assert.rejects(
    call("saveProvider", { ...id, create: true, config }),
    /Connection already exists: openai_compatible\/work/,
  );
  await assert.rejects(
    call("saveProvider", { type: id.type, create: false, config }),
    /connection ID \(instance\)/,
  );
  for (const bad of [
    { ...config, apiKey: "not-a-credential" },
    { ...config, authRef: "no" },
    { ...config, modelHints: {} },
    { ...config, organizationId: "unexpected" },
    { ...config, baseUrl: "https://user@example.com/v1" },
    { ...config, baseUrl: "http://example.com", authMethod: "api_key" },
    {},
  ]) {
    await assert.rejects(
      call("saveProvider", { ...id, create: false, config: bad }),
    );
  }
  await assert.rejects(
    call("saveProvider", {
      type: "openai_api_key",
      create: true,
      config: { baseUrl: "https://example.com/v1" },
    }),
    /Invalid connection field: baseUrl/,
  );
  const saved = await read(file);
  assert.deepEqual(saved.providers[id.type][id.instance], config);
  saved.providers[id.type][id.instance].name = "公司";
  await writeJson(file, saved);
  assert.equal((await call("listProviders", id))[0].name, "公司");
  await assert.rejects(
    call("removeProvider", { ...id, previous: config }),
    /changed/,
  );
  await assert.rejects(
    call("saveProvider", { ...id, create: false, config, previous: config }),
    /changed/,
  );
  await call("saveProvider", {
    ...id,
    create: false,
    config: { ...config, models: {} },
  });
  assert.deepEqual((await call("listProviders", id))[0].models, []);
  await call("removeProvider", id);
  await assert.rejects(call("removeProvider", id), /Connection does not exist/);
  assert.equal((await call("listProviders", {})).length, 1);
  await writeFile(file, "{");
  await assert.rejects(
    call("saveProvider", { ...id, create: true, config }),
    /providers.json/,
  );
  assert.equal(await readFile(file, "utf8"), "{");
});
test("shared hints do not enable unknown IDs and account visibility is authoritative", () => {
  const ref = connectionFor("/tmp/test", "openai_api_key", "work", {});
  const hints = {
    modelHints: {
      "gpt-5.4": { name: "My model", capabilities: { json: false } },
      unknown: {},
    },
  };
  const directory = modelDirectory(ref, hints);
  const base =
    providerCatalog.providers.openai_api_key.catalog.modelsByProtocol.responses;
  assert.deepEqual(
    directory.models.map((m) => m.id),
    Object.keys(base),
  );
  const model = directory.models.find((m) => m.id === "gpt-5.4");
  assert.equal(model.name, "My model");
  assert.equal(model.capabilities.tools, true);
  assert.equal(model.capabilities.json, false);
  assert.equal(
    modelDirectory({ ...ref, protocol: "chat_completions" }, {}).models.find(
      (m) => m.id === "gpt-6.1-sol",
    ).capabilities.tools,
    false,
  );
  const account = connectionFor("/tmp/test", "openai_subscription", "me", {});
  assert.deepEqual(
    modelDirectory(account, { models: { hidden: {} } }, [{ id: "visible" }])
      .models,
    [],
  );
  assert.deepEqual(
    modelDirectory(account, {}, [{ id: "new", name: "Visible" }]).models,
    [{ id: "new", name: "Visible" }],
  );
});
test("per-purpose scope overrides replace the whole reference and never fall through a broken one", async (t) => {
  const { dataDir, kernel, workspace, loom } = await runtimeFixture(t);
  const { call } = applicationOperations(kernel, () => {});
  const project = {
    scope: "project",
    projectDir: await writeProject(workspace),
  };
  const standalone = { scope: "loom", loom };
  const file = join(workspace, "intloom.json");
  const original = await read(file);
  await call("saveProvider", { ...id, create: true, config });
  await call("setSettings", {
    ...globalScope,
    settings: { default: strong, reasoning: strong },
  });
  await call("setModel", { ...project, purpose: "default", model: local });
  await call("setModel", {
    ...standalone,
    purpose: "reasoning",
    model: local,
  });
  assert.deepEqual(await read(file), {
    ...original,
    models: { default: local },
  });
  assert.deepEqual(await read(settingsFile(dataDir, loomDataKey(loom))), {
    schemaVersion: 1,
    models: { reasoning: local },
  });
  assert.deepEqual(await call("effectiveSettings", project), {
    default: { source: "project", model: local },
    reasoning: { source: "global", model: strong },
  });
  assert.deepEqual(await call("effectiveSettings", standalone), {
    default: { source: "global", model: strong },
    reasoning: { source: "loom", model: local },
  });
  await call("setModel", { ...project, purpose: "default", model: null });
  assert.deepEqual(await read(file), original);
  assert.deepEqual((await call("effectiveSettings", project)).default, {
    source: "global",
    model: strong,
  });
  await assert.rejects(
    call("setModel", {
      ...project,
      purpose: "default",
      model: { ...local, options: { reasoningEffort: "max" } },
    }),
    /Unsupported reasoning effort/,
  );
  await writeJson(file, {
    ...original,
    models: { default: { ...local, instance: "absent" } },
  });
  const broken = (await call("effectiveSettings", project)).default;
  assert.match(broken.issue, /Connection not found: openai_compatible\/absent/);
  assert.equal(broken.source, "project");
  await writeFile(file, "malformed");
  await assert.rejects(
    call("setModel", { ...project, purpose: "default", model: null }),
    /intloom.json/,
  );
  assert.equal(await readFile(file, "utf8"), "malformed");
});
for (const purpose of ["reasoning", "coding"]) {
  test(`admission resolves the current connection for ${purpose} and records the chosen reference`, async (t) => {
    const requests = [];
    const server = createServer(async (req, res) => {
      let chunks = "";
      for await (const chunk of req) chunks += chunk;
      requests.push({
        url: req.url,
        body: JSON.parse(chunks),
        auth: req.headers.authorization,
      });
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          model: "deployed-v2",
          choices: [
            {
              finish_reason: "stop",
              message: { role: "assistant", content: "reviewed" },
            },
          ],
        }),
      );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const { kernel, dataDir, directory, start } = await runtimeFixture(t, {
      entryKind: "agent",
      source: `export default {kind:"agent", instructions:"Review", modelPurpose:"${purpose}"}`,
    });
    const { call } = applicationOperations(kernel, () => {});
    await call("saveProvider", {
      ...id,
      create: true,
      config: {
        ...config,
        baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
      },
    });
    await call("setModel", {
      ...globalScope,
      purpose,
      model: strong,
    });
    const preview = await kernel.resolveLoom({ directory });
    assert.deepEqual(preview.requiredPurposes, [purpose]);
    assert.deepEqual(preview.missingPurposes, []);
    assert.equal(requests.length, 0);
    const { runId } = await start({ prompt: "test" });
    const result = await kernel.waitRun(runId);
    assert.equal(result.execution.status, "succeeded", JSON.stringify(result));
    assert.deepEqual(result.value, { data: "reviewed" });
    assert.equal(requests[0].url, "/v1/chat/completions");
    assert.equal(requests[0].body.reasoning_effort, "high");
    assert.equal(requests[0].body.model, local.model);
    assert.equal(requests[0].auth, undefined);
    const receipt = (await kernel.listHistory(runId)).find(
      (e) => e.type === "agent-receipt",
    );
    const { model, modelPurpose, modelRef } = receipt;
    assert.deepEqual(
      { model, modelPurpose, modelRef },
      {
        model: "deployed-v2",
        modelRef: strong,
        modelPurpose: purpose,
      },
    );
    await writeJson(join(dataDir, "settings.json"), {
      schemaVersion: 1,
      models: {
        reasoning: strong,
        [purpose]: { ...local, instance: "removed" },
      },
    });
    assert.deepEqual(
      (await kernel.resolveLoom({ directory })).missingPurposes,
      [purpose],
    );
    await assert.rejects(start({ prompt: "test" }), /not found/);
    assert.equal((await kernel.listRuns()).entries.length, 1);
  });
}
test("a single admission pins the connection only for the current lookup", async (t) => {
  const { dataDir, call } = await app(t);
  await call("saveProvider", { ...id, config, create: true });
  const select = createProviderStore(dataDir).createModelResolver("execute");
  const initial = await select(local);
  await call("saveProvider", {
    ...id,
    config: { ...config, models: {} },
    create: false,
  });
  const next = await select(strong);
  assert.deepEqual(next.connection, initial.connection);
  assert.deepEqual(next.ref, strong);
  await assert.rejects(
    createProviderStore(dataDir).createModelResolver("execute")(local),
    /not enabled/,
  );
});

test("removed model purposes cannot silently change a project's settings", async (t) => {
  const { root, open } = await npmFixture(t);
  const kernel = await open();
  const projectDir = await writeProject(join(root, "old"));
  const file = join(projectDir, "intloom.json");
  const original = JSON.stringify({
    schemaVersion: "0.6",
    looms: {},
    models: { thinkingHigh: { id: "old" } },
  });
  await writeFile(file, original);
  await assert.rejects(kernel.listLooms({ projectDir }));
  assert.equal(await readFile(file, "utf8"), original);
});

test("subscription models only inherit verified capabilities from their own template", () => {
  const connection = connectionFor(
    "/tmp/test",
    "openai_subscription",
    "me",
    {},
  );
  const id = "gpt-6.1-sol";
  const capabilities = { tools: true, json: true, toolsWithJson: true };
  assert.deepEqual(modelDirectory(connection, {}, [{ id }]).models, [
    { id, name: "GPT-6.1 Sol", capabilities },
  ]);
  const synced = {
    id,
    name: "Account label",
    capabilities: { reasoning: true },
    limits: { contextWindowTokens: 500000 },
    parameters: {
      reasoningEffort: { choices: ["low", "ultra"], default: "low" },
    },
  };
  const hints = {
    [id]: {
      capabilities: { reasoning: false },
      limits: { contextWindowTokens: 1000 },
      parameters: { reasoningEffort: { choices: ["high"], default: "high" } },
    },
  };
  const account = (row) =>
    modelDirectory(connection, { modelHints: hints }, [row]).models[0];
  assert.deepEqual(account(synced), {
    ...synced,
    capabilities: { ...capabilities, reasoning: true },
  });
  assert.deepEqual(
    account({ id, parameters: { reasoningEffort: { choices: [] } } })
      .parameters,
    { reasoningEffort: { choices: [] } },
  );
});

test("account models take precedence per field and visibility without changing the catalog", () => {
  const connection = connectionFor(
    "/tmp/test",
    "openai_subscription",
    "team",
    {},
  );
  const initial = structuredClone(providerCatalog);
  const id = "gpt-6.1-sol";
  const edits = {
    modelHints: {
      [id]: {
        name: "Team",
        capabilities: { tools: true, json: true },
        limits: { maxOutputTokens: 8192, maxInputTokens: 32768 },
        parameters: { reasoningEffort: { choices: ["high"] } },
      },
      hidden: {},
    },
  };
  const latest = {
    id,
    capabilities: { tools: false, toolsWithJson: false },
    limits: { maxOutputTokens: 1024 },
    parameters: { reasoningEffort: { choices: ["low"] } },
  };
  const { candidates, models } = modelDirectory(connection, edits, [
    { id: "new" },
    latest,
  ]);
  assert.deepEqual(candidates, [
    { id: "new" },
    {
      ...latest,
      name: "GPT-6.1 Sol",
      capabilities: { tools: false, toolsWithJson: false, json: true },
    },
  ]);
  assert.deepEqual(models, [
    { id: "new" },
    {
      ...latest,
      name: "Team",
      capabilities: { tools: false, toolsWithJson: false, json: true },
      limits: { maxOutputTokens: 1024, maxInputTokens: 32768 },
    },
  ]);
  assert.deepEqual(modelDirectory(connection, edits, []), {
    models: [],
    candidates: [],
  });
  assert.deepEqual(providerCatalog, initial);
});

test("MiniMax China has fixed connection details and a complete built-in Responses directory", () => {
  const type = "minimax_china_api_key";
  const connection = connectionFor("/fixture", type, "cn", {});
  assert.equal(connection.protocol, "responses");
  assert.equal(connection.authMethod, "api_key");
  assert.equal(connection.baseUrl, "https://api.minimax.cn/v1");
  assert.throws(
    () =>
      connectionFor("/fixture", type, "cn", {
        baseUrl: "https://example.test",
      }),
    /Invalid connection field/,
  );
  const { models, candidates } = modelDirectory(connection, {});
  assert.deepEqual(models, candidates);
  assert.deepEqual(models.map(({ id }) => id).sort(), [
    "DeepSeek-Flash",
    "MiniMax-Internal-Model",
    "MiniMax-M3",
    "MiniMax-M3.1-Flash",
    "MiniMax-M4",
    "MiniMax-M4-Highspeed",
  ]);
  const m4 = models.find((m) => m.id === "MiniMax-M4");
  assert.equal(m4.capabilities.json, true);
  assert.equal(m4.capabilities.tools, true);
  assert.equal(m4.capabilities.toolsWithJson, undefined);
  const m3 = models.find((m) => m.id === "MiniMax-M3");
  assert.equal(m3.capabilities.json, false);
  assert.deepEqual(m3.parameters.reasoningEffort.choices, []);
  assert.deepEqual(modelDirectory(connection, { models: {} }).models, []);
});

test("Zen sync follows the key, preserves explicit model choices and never persists the account catalog", async (t) => {
  const { dataDir } = await runtimeFixture(t);
  const id = { type: "opencode_zen_api_key", instance: "work" };
  let login = "one";
  let reads = 0;
  const providers = createProviderStore(dataDir, {
    providerSession: async () => ({ status: "authorized", accountKey: login }),
    async accountModels() {
      reads++;
      return [{ id: login }, { id: "another" }];
    },
  });
  const first = await providers.saveProvider({
    ...id,
    create: true,
    config: {},
  });
  assert.equal(first.catalogStatus, "not_loaded");
  const [synced] = await providers.listProviders({ ...id, refresh: true });
  assert.equal(synced.catalogStatus, "synced");
  assert.deepEqual(
    synced.models.map((m) => m.id),
    ["one", "another"],
  );
  assert.deepEqual(
    (await read(join(dataDir, "providers.json"))).providers[id.type].work,
    {},
  );
  login = "two";
  const [changed] = await providers.listProviders(id);
  assert.equal(changed.catalogStatus, "not_loaded");
  assert.deepEqual(changed.models, []);
  const resolve = providers.createModelResolver("execute");
  await resolve({ ...id, model: "two" });
  await resolve({ ...id, model: "another" });
  await assert.rejects(resolve({ ...id, model: "one" }), /not available/);
  assert.equal(reads, 2);
  const updated = await providers.saveProvider({
    ...id,
    create: false,
    config: { models: { two: {} } },
  });
  assert.deepEqual(
    updated.models.map((m) => m.id),
    ["two"],
  );
});

test("a Zen project key uses its own directory for one admission without replacing the global one", async (t) => {
  const { dataDir, root } = await runtimeFixture(t);
  const id = { type: "opencode_zen_api_key", instance: "team" };
  const project = await writeProject(join(root, "workspace"));
  const file = join(project, "intloom.json");
  await writeJson(file, {
    ...(await read(file)),
    providers: { [id.type]: { team: { apiKeyEnv: "ZEN_KEY" } } },
  });
  const lookups = [];
  const providers = createProviderStore(dataDir, {
    providerSession: async () => ({
      status: "authorized",
      accountKey: "global",
    }),
    async accountModels({ projectKey }) {
      lookups.push(projectKey);
      return [{ id: projectKey ? "local" : "global" }];
    },
  });
  await providers.saveProvider({ ...id, create: true, config: {} });
  await providers.listProviders({ ...id, refresh: true });
  const ref = { ...id, model: "local" };
  await providers.createModelResolver("list", project)(ref);
  const resolve = providers.createModelResolver("execute", project);
  await resolve(ref);
  await assert.rejects(resolve({ ...id, model: "global" }), /not available/);
  assert.deepEqual(lookups, [
    undefined,
    { directory: project, variable: "ZEN_KEY" },
  ]);
  const [global] = await providers.listProviders(id);
  assert.deepEqual(global.models, [{ id: "global" }]);
});

test("account directories follow the connection and login, retain stale data only for display and respect empty success", async (t) => {
  const { dataDir } = await runtimeFixture(t);
  let login = "first";
  let available = [
    { id: "first-only", parameters: { reasoningEffort: { choices: ["low"] } } },
    { id: "new" },
  ];
  let requests = 0;
  const providers = createProviderStore(dataDir, {
    async providerSession({ instance }) {
      if (!login) return { status: "required" };
      return { status: "authorized", accountKey: login + instance };
    },
    async accountModels({ instance }) {
      requests++;
      if (instance === "other") return [{ id: "other-only" }];
      if (!available) throw new Error("private transport details");
      return available;
    },
  });
  const me = { type: "openai_subscription", instance: "me" };
  const other = { ...me, instance: "other" };
  const list = async (args = me, refresh = false) =>
    decodeResult(
      "listProviders",
      await providers.listProviders({ ...args, refresh }),
    )[0];
  await providers.saveProvider({ ...me, config: {}, create: true });
  await providers.saveProvider({ ...other, config: {}, create: true });
  const saved = await readFile(join(dataDir, "providers.json"), "utf8");
  assert.equal((await list()).catalogStatus, "not_loaded");
  assert.equal(requests, 0);
  const info = await list(me, true);
  assert.equal(info.catalogSource, "account");
  assert.equal(info.catalogStatus, "synced");
  assert.deepEqual(info.models, available);
  assert.equal(Object.hasOwn(info, "accountKey"), false);
  assert.equal((await list(other, true)).models[0].id, "other-only");
  assert.deepEqual((await list()).models, available);
  const ref = { ...me, model: "first-only" };
  const preview = providers.createModelResolver();
  await assert.rejects(preview({ ...ref, model: "hidden" }), /not available/);
  await assert.rejects(
    preview({ ...ref, options: { reasoningEffort: "high" } }),
    /Unsupported reasoning effort/,
  );
  assert.equal(requests, 2);
  const admission = providers.createModelResolver("execute");
  await admission(ref);
  await admission({ ...ref, model: "new" });
  assert.equal(requests, 3);
  assert.equal(await readFile(join(dataDir, "providers.json"), "utf8"), saved);
  available = undefined;
  const stale = await list(me, true);
  assert.equal(stale.catalogStatus, "stale");
  assert.deepEqual(stale.models, info.models);
  assert.doesNotMatch(stale.catalogError, /private/);
  await assert.rejects(
    providers.createModelResolver("execute")(ref),
    /Unable to read account models/,
  );
  available = [];
  const empty = await list(me, true);
  assert.equal(empty.catalogStatus, "synced");
  assert.deepEqual(empty.models, []);
  await assert.rejects(providers.createModelResolver()(ref), /not available/);
  assert.equal((await list(other)).models[0].id, "other-only");
  available = [{ id: "first-only" }];
  await providers.createModelResolver("execute")(ref);
  assert.deepEqual((await list()).models, available);
  const edited = await providers.saveProvider({
    ...me,
    config: { name: "Personal", models: { "first-only": {}, hidden: {} } },
    create: false,
  });
  assert.deepEqual(edited.models, available);
  login = "second";
  assert.deepEqual((await list()).models, []);
  available = undefined;
  assert.equal((await list(me, true)).catalogStatus, "error");
  available = [{ id: "replacement" }];
  await list(me, true);
  assert.deepEqual((await list()).models, []);
  assert.deepEqual((await list()).candidates, available);
  login = "";
  assert.equal((await list()).catalogStatus, "not_loaded");
  await assert.rejects(
    providers.createModelResolver("execute")(ref),
    /Authorize connection openai_subscription\/me/,
  );
  const beforeCheck = requests;
  await assert.rejects(
    providers.createModelResolver("check")(ref),
    /Authorize connection openai_subscription\/me/,
  );
  login = "second";
  await providers.createModelResolver("check")(ref);
  assert.equal(requests, beforeCheck);
  assert.deepEqual((await list()).candidates, []);
});
