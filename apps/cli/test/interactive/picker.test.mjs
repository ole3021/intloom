import assert from "node:assert/strict";
import { test } from "node:test";
import { act, createElement } from "react";
import { testRender } from "@opentui/react/test-utils";
import { Picker } from "../../dist/interactive/settings/picker.js";
import { OpenPalette } from "../../dist/interactive/ui/chrome.js";
import { t } from "../../dist/interactive/ui/messages.js";

const sol = { id: "gpt-6.1-sol", name: "Sol" };
const subscription = {
  type: "subscription",
  instance: "home",
  config: { name: "Personal" },
  catalogSource: "account",
  catalogStatus: "synced",
  status: "authorized",
  models: [{ id: "other" }, sol],
  candidates: [{ id: "other" }, sol],
};
const key = {
  type: "api",
  instance: "work",
  config: { name: "Company" },
  catalogSource: "shared",
  status: "authorized",
  models: [{ id: "writer" }, sol],
  candidates: [sol],
};
const gateway = {
  type: "gateway",
  instance: "local",
  config: { name: "Company" },
  catalogSource: "manual",
  status: "none",
  models: [{ id: "team/chat" }],
  candidates: [],
};
const current = {
  type: subscription.type,
  instance: subscription.instance,
  model: sol.id,
};
const catalog = {
  providers: {
    subscription: { name: "My subscription" },
    api: { name: "API Key" },
    gateway: { name: "Gateway" },
  },
};

async function render(context, providers, view = {}, width = 92, height = 24) {
  const actions = [];
  const picker = createElement(Picker, {
    data: { providers, catalog },
    current,
    view,
    pick: ({ provider, model }) =>
      actions.push([provider.type, provider.instance, model.id]),
    connect: (info) => actions.push(["connect", info?.instance]),
    batch: () => actions.push("batch"),
    repair: () => actions.push("repair"),
    back: () => actions.push("back"),
  });
  let screen;
  await act(async () => {
    screen = await testRender(
      createElement(
        OpenPalette,
        { value: () => actions.push("palette") },
        picker,
      ),
      { width, height, kittyKeyboard: true },
    );
  });
  context.after(() => act(async () => screen.dispose()));
  await screen.flush();
  async function press(...keys) {
    for (const key of keys) {
      await act(async () => {
        screen.mockInput.pressKey(key);
        await screen.flush();
      });
      await screen.flush();
    }
    return screen.captureCharFrame();
  }
  return { actions, press };
}

test("model details keep missing capabilities distinct from unsupported combinations", async (context) => {
  const { press } = await render(context, [
    {
      ...subscription,
      models: [
        {
          ...sol,
          capabilities: { tools: true, json: true, toolsWithJson: false },
        },
      ],
    },
  ]);
  assert.ok(!(await press()).includes(t.picker.capabilities.toolsWithJson));
  const details = await press(".");
  for (const [key, status] of [
    ["tools", "supported"],
    ["json", "supported"],
    ["toolsWithJson", "unsupported"],
    ["reasoning", "unknown"],
  ])
    assert.ok(
      details.includes(`${t.picker.capabilities[key]}  ${t.picker[status]}`),
      details,
    );
});

test("the current binding, same IDs, same connection and remaining connections have stable precedence", async (context) => {
  const { actions, press } = await render(context, [
    gateway,
    key,
    subscription,
  ]);
  const first = await press();
  assert.ok(first.includes(t.picker.current), first);
  assert.ok(first.includes(t.picker.same), first);
  assert.match(first, /Company \/ local/);
  assert.match(first, /Company \/ work/);
  await press(
    "RETURN",
    "ARROW_DOWN",
    "RETURN",
    "ARROW_DOWN",
    "RETURN",
    "ARROW_DOWN",
    "RETURN",
    "ARROW_DOWN",
    "RETURN",
  );
  assert.deepEqual(actions, [
    ["subscription", "home", sol.id],
    ["api", "work", sol.id],
    ["subscription", "home", "other"],
    ["gateway", "local", "team/chat"],
    ["api", "work", "writer"],
  ]);
});

test("search combines fields live and isolates typing, including the space and slash keys", async (context) => {
  const { actions, press } = await render(context, [
    gateway,
    key,
    subscription,
  ]);
  const live = await press("/", ..."CoMpAny   API KEY sOL");
  assert.match(live, /Company \/ work/);
  assert.doesNotMatch(live, /writer|team\/chat|Personal/);
  await press("RETURN");
  assert.deepEqual(actions, []);
  await press("RETURN", "ESCAPE", "/", ..."team/chat g n c /m");
  assert.deepEqual(actions, [["api", "work", sol.id]]);
  const restored = await press("ESCAPE");
  assert.ok(restored.includes(t.picker.current), restored);
  await press("/", ..."Local team/chat", "RETURN", "RETURN");
  assert.deepEqual(actions.at(-1), ["gateway", "local", "team/chat"]);
});

test("a restricted connection and search unwind independently and preserve the exact model cursor", async (context) => {
  const view = {};
  const { actions, press } = await render(
    context,
    [gateway, key, subscription],
    view,
    46,
    15,
  );
  const filtered = await press("c", "ARROW_DOWN", "ARROW_DOWN", "RETURN");
  assert.match(filtered, /work/);
  assert.doesNotMatch(filtered, /Personal|team\/chat/);
  await press("/", ..."work", "RETURN", "ARROW_DOWN", "RETURN");
  assert.deepEqual(actions, [["api", "work", "writer"]]);
  assert.equal(view.query, "work");
  assert.equal(view.filter.instance, "work");
  assert.equal(view.focus, JSON.stringify(["api", "work", "writer"]));
});
test("returning from a preview restores the cursor across reordered connections", async (context) => {
  const view = {
    query: "work",
    filter: { type: "api", instance: "work" },
    focus: JSON.stringify(["api", "work", "writer"]),
  };
  const again = await render(context, [key, subscription, gateway], view);
  await again.press("RETURN", "ESCAPE", "ESCAPE", "ESCAPE");
  assert.deepEqual(again.actions, [["api", "work", "writer"], "back"]);
});

test("stale, unauthorized and disabled connections offer repair without shadowing another account's choices", async (context) => {
  const stale = { ...subscription, catalogStatus: "stale" };
  const { actions, press } = await render(context, [
    stale,
    { ...key, status: "required" },
    { ...gateway, models: [] },
    { ...key, instance: "fresh" },
  ]);
  const first = await press();
  assert.ok(first.includes(t.picker.repair), first);
  assert.doesNotMatch(first, /team\/chat|other/);
  await press("RETURN", "ARROW_DOWN", "RETURN");
  assert.deepEqual(actions, ["repair", ["api", "fresh", sol.id]]);
  await press("c", "ARROW_DOWN", "ARROW_DOWN", "RETURN");
  assert.deepEqual(actions.at(-1), ["connect", "work"]);
});

test("duplicate model names are disambiguated by their IDs", async (context) => {
  const { actions, press } = await render(context, [
    {
      ...gateway,
      models: [
        { id: "one", name: "Shared" },
        { id: "two", name: "Shared" },
      ],
    },
  ]);
  const first = await press();
  assert.match(first, /Shared.*one/);
  assert.match(first, /Shared.*two/);
  await press("END", "RETURN");
  assert.deepEqual(actions, [["gateway", "local", "two"]]);
});

test("the narrow picker exposes full details and closes back on the same connection", async (context) => {
  const { actions, press } = await render(
    context,
    [key, subscription],
    {},
    44,
    15,
  );
  const details = await press("ARROW_DOWN", ".");
  assert.ok(details.includes(t.picker.filter), details);
  assert.match(details, /api · work · gpt-6\.1-sol/);
  await press("ESCAPE", "RETURN");
  assert.deepEqual(actions, [["api", "work", sol.id]]);
});

test("a failed refresh and unavailable credentials expose recovery actions but no stale models", async (context) => {
  const { actions, press } = await render(context, [
    {
      ...subscription,
      catalogStatus: "stale",
      models: [{ id: "cached-secret-name" }],
    },
    { ...key, status: "unavailable", models: [{ id: "blocked-entry" }] },
  ]);
  const frame = await press();
  assert.ok(frame.includes(t.picker.repair), frame);
  assert.ok(frame.includes(t.authState.unavailable), frame);
  assert.doesNotMatch(frame, /cached-secret-name|blocked-entry/);
  await press("ARROW_DOWN", "RETURN", "END", "RETURN");
  assert.deepEqual(actions, [
    ["connect", "work"],
    ["connect", undefined],
  ]);
});
