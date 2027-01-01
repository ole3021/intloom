import assert from "node:assert/strict";
import { test } from "node:test";
import { LoomError } from "@intloom/kernel/protocol";
import { act, createElement } from "react";
import { testRender } from "@opentui/react/test-utils";
import { Connect } from "../../dist/interactive/settings/connect.js";
import { OpenPalette } from "../../dist/interactive/ui/chrome.js";
import { t } from "../../dist/interactive/ui/messages.js";

const baseUrl = "https://example.test/v1";
const fixed = (value) => ({ type: "string", fixed: value });
const catalog = {
  providers: {
    account: {
      name: "Subscription",
      fields: {
        baseUrl: fixed(baseUrl),
        authMethod: fixed("chatgpt_oauth"),
        protocol: fixed("responses"),
      },
      catalog: { source: "account", allowManualIds: false },
    },
    key: {
      name: "API",
      fields: {
        baseUrl: fixed(baseUrl),
        authMethod: fixed("api_key"),
        protocol: fixed("responses"),
      },
      catalog: { source: "shared", allowManualIds: true },
    },
    manual: {
      name: "Local",
      fields: {
        baseUrl: { type: "url", required: true },
        authMethod: {
          type: "string",
          choices: ["api_key", "none"],
          default: "api_key",
        },
        protocol: fixed("responses"),
      },
      catalog: { source: "manual", allowManualIds: true },
    },
  },
};
const account = {
  type: "account",
  instance: "p_generated",
  config: {},
  baseUrl,
  protocol: "responses",
  authMethod: "chatgpt_oauth",
  status: "required",
  catalogSource: "account",
  catalogStatus: "not_loaded",
  candidates: [],
  models: [],
};
const model = { id: "example/model" };
const synced = {
  ...account,
  status: "authorized",
  catalogStatus: "synced",
  candidates: [model],
  models: [model],
};

async function render(
  context,
  api,
  initial,
  back = () => assert.fail("Unexpected exit"),
) {
  const completed = [];
  const terminal = [];
  let screen;
  await act(async () => {
    screen = await testRender(
      createElement(
        OpenPalette,
        { value: () => assert.fail("Unexpected palette") },
        createElement(Connect, {
          api,
          initial,
          data: { catalog, providers: [] },
          back,
          done: (info) => completed.push(info),
        }),
      ),
      { width: 50, height: 18, kittyKeyboard: true },
    );
  });
  context.after(() => act(async () => screen.dispose()));
  for (const method of ["suspend", "resume"])
    context.mock.method(screen.renderer, method, async () =>
      terminal.push(method),
    );
  const frame = () => screen.captureCharFrame();
  async function press(...keys) {
    for (const key of keys) {
      await act(async () => {
        if (typeof key === "object")
          await screen.mockInput.pasteBracketedText(key.paste);
        else screen.mockInput.pressKey(key);
        await screen.flush();
      });
      await screen.flush();
    }
    return frame();
  }
  await screen.flush();
  return { frame, press, terminal, completed };
}

test("the first preset asks only for authorization and follows every model by default", async (context) => {
  const writes = [];
  const target = {
    ...account,
    type: "key",
    authMethod: "api_key",
    catalogSource: "shared",
    models: [model, { id: "second" }],
  };
  const { press, completed, frame } = await render(context, {
    async saveProvider(input) {
      writes.push(input);
      return target;
    },
    async authorizeProvider(...args) {
      assert.deepEqual(args, ["key", target.instance, "login"]);
    },
    async listProviders() {
      return [{ ...target, status: "authorized" }];
    },
  });
  await press("ARROW_DOWN", "RETURN");
  assert.ok(frame().includes(baseUrl), frame());
  assert.ok(!frame().includes(t.fields.instance), frame());
  assert.ok(!frame().includes(t.fields.name), frame());
  assert.ok(!frame().includes(t.fieldChoices.responses), frame());
  await press("y");
  assert.deepEqual(writes, [{ type: "key", create: true, config: {} }]);
  assert.deepEqual(completed[0].models, target.models);
});

test("cancelled sign-in resumes the saved instance and account sync retries never repeat login", async (context) => {
  const writes = [];
  const logins = [];
  const queries = [];
  const results = [
    { ...synced, catalogStatus: "stale", catalogError: "Offline" },
    { ...synced, candidates: [], models: [] },
    synced,
  ];
  const { press, frame, terminal, completed } = await render(context, {
    async saveProvider(input) {
      writes.push(input);
      return account;
    },
    async authorizeProvider(...args) {
      logins.push(args);
      if (logins.length === 1) throw new Error("User cancelled");
    },
    async listProviders(query) {
      queries.push(query);
      return [results.shift()];
    },
  });
  await press("RETURN", "s");
  assert.deepEqual(writes, []);
  assert.ok(frame().includes(t.connect.authorize), frame());
  assert.match(await press("y"), /User cancelled/);
  assert.deepEqual(terminal, ["suspend", "resume"]);
  assert.deepEqual(queries, []);
  assert.ok((await press("y")).includes(t.connect.retrySync), frame());
  assert.match(frame(), /Offline/);
  assert.ok((await press("RETURN")).includes(t.emptyCatalog), frame());
  assert.deepEqual(completed, []);
  await press("RETURN");
  assert.deepEqual(writes, [{ type: "account", config: {}, create: true }]);
  assert.deepEqual(terminal, ["suspend", "resume", "suspend", "resume"]);
  assert.deepEqual(logins, Array(2).fill(["account", "p_generated", "login"]));
  assert.deepEqual(
    queries,
    Array(3).fill({ type: "account", instance: "p_generated", refresh: true }),
  );
  assert.deepEqual(completed, [synced]);
});

test("validation permits editing but a lost save response requires reloading before creating again", async (context) => {
  const writes = [];
  const exits = [];
  const { press, frame, terminal } = await render(
    context,
    {
      async saveProvider(input) {
        writes.push(input);
        if (writes.length === 1)
          throw new LoomError("validation", "Invalid name");
        throw new TypeError("Connection lost");
      },
    },
    undefined,
    (refresh) => exits.push(refresh),
  );
  assert.match(await press("RETURN", "y"), /Invalid name/);
  await press("RETURN", "ARROW_DOWN", "RETURN", ..."My y key", "RETURN", "y");
  assert.ok(frame().includes(t.connect.retryCheck), frame());
  await press("y", "ESCAPE");
  assert.deepEqual(
    writes.map(({ config }) => config),
    [{}, { name: "My y key" }],
  );
  assert.deepEqual(terminal, []);
  assert.deepEqual(exits, [true]);
});

test("a missing named connection keeps its ID and retries a failed status read without prompting again", async (context) => {
  const key = { type: "key", instance: "work" };
  const info = {
    ...synced,
    ...key,
    authMethod: "api_key",
    catalogSource: "shared",
  };
  const writes = [];
  const queries = [];
  const { press, terminal, completed, frame } = await render(
    context,
    {
      async saveProvider(input) {
        writes.push(input);
        return { ...info, status: "required" };
      },
      async authorizeProvider(type, instance, action) {
        assert.deepEqual([type, instance, action], ["key", "work", "login"]);
      },
      async listProviders(query) {
        queries.push(query);
        if (queries.length === 1) throw new Error("Disconnected");
        return [info];
      },
    },
    key,
  );
  assert.match(frame(), /work/);
  assert.match(await press("y"), /Disconnected/);
  await press("RETURN");
  assert.deepEqual(writes, [{ ...key, create: true, config: {} }]);
  assert.deepEqual(terminal, ["suspend", "resume"]);
  assert.deepEqual(queries, [key, key]);
  assert.deepEqual(completed, [info]);
});

test("an unloaded account syncs once and requires an explicit selection when everything is disabled", async (context) => {
  const info = { ...account, status: "authorized", config: { models: {} } };
  const writes = [];
  const queries = [];
  const { press, frame, completed } = await render(
    context,
    {
      async listProviders(query) {
        queries.push(query);
        return [{ ...synced, config: info.config, models: [] }];
      },
      async saveProvider(input) {
        writes.push(input);
        return { ...synced, config: input.config };
      },
    },
    { type: info.type, instance: info.instance, info },
  );
  assert.ok(frame().includes(t.connect.enable), frame());
  await press("s");
  assert.deepEqual(writes, []);
  assert.deepEqual(completed, []);
  await press("ARROW_DOWN", "RETURN", "s");
  assert.deepEqual(queries, [
    { type: "account", instance: info.instance, refresh: true },
  ]);
  assert.deepEqual(writes, [
    {
      type: "account",
      instance: info.instance,
      create: false,
      previous: info.config,
      config: { models: { [model.id]: {} } },
    },
  ]);
  assert.deepEqual(completed[0]?.models, [model]);
});

test("manual setup collects the first model ID before saving and skips authorization only on explicit opt out", async (context) => {
  const writes = [];
  const { press, frame, terminal, completed } = await render(context, {
    async saveProvider(input) {
      writes.push(input);
      return {
        ...synced,
        type: "manual",
        catalogSource: "manual",
        authMethod: "none",
        status: "none",
        config: input.config,
      };
    },
  });
  await press("END", "RETURN", "RETURN", { paste: baseUrl }, "RETURN", "y");
  assert.ok(frame().includes(t.modelId), frame());
  assert.deepEqual(writes, []);
  await press(
    "ARROW_DOWN",
    "RETURN",
    "y",
    "/",
    "s",
    "RETURN",
    "ARROW_DOWN",
    "RETURN",
    "ARROW_DOWN",
    "RETURN",
  );
  assert.deepEqual(writes, [], frame());
  assert.ok(frame().includes(t.connect.save), frame());
  await press("y");
  assert.deepEqual(
    writes,
    [
      {
        type: "manual",
        create: true,
        config: { baseUrl, authMethod: "none", models: { "y/s": {} } },
      },
    ],
    frame(),
  );
  assert.deepEqual(terminal, []);
  assert.equal(completed.length, 1, frame());
});
