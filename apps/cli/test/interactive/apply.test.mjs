import assert from "node:assert/strict";
import { test } from "node:test";
import { act, createElement } from "react";
import { testRender } from "@opentui/react/test-utils";
import { Apply } from "../../dist/interactive/settings/apply.js";
import { OpenPalette } from "../../dist/interactive/ui/chrome.js";
import { t } from "../../dist/interactive/ui/messages.js";

const scope = { scope: "project", projectDir: "/team" };
const ref = { type: "openai_compatible", instance: "local", model: "team/v1" };
const previous = {
  ...ref,
  instance: "personal",
  options: { reasoningEffort: "high" },
};
const choice = {
  provider: { ...ref, config: {}, status: "none", models: [{ id: ref.model }] },
  model: { id: ref.model, name: "Team v1" },
};

async function render(context, source, width) {
  const effective = { default: { source, model: previous } };
  const data = {
    scope,
    effective,
    providers: [],
    catalog: { providers: {} },
    required: new Set(["default", "reasoning"]),
    loaded: {
      effortPlan: [
        { step: "draft", modelPurpose: "default" },
        { step: "analyze", modelPurpose: "reasoning" },
      ],
    },
  };
  const writes = [];
  const notices = [];
  const api = {
    listProviders: async () => [choice.provider],
    effectiveSettings: async () => effective,
    getSettings: async ({ scope }) =>
      scope === source ? { default: previous } : {},
    async setSettings(input) {
      writes.push(input);
    },
  };
  const apply = createElement(Apply, {
    api,
    data,
    choice,
    done: (message) => notices.push(message),
    back: () => assert.fail("unexpected navigation"),
  });
  let screen;
  await act(async () => {
    screen = await testRender(
      createElement(OpenPalette, { value: () => {} }, apply),
      { width, height: width < 54 ? 14 : 24, kittyKeyboard: true },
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
  return { press, writes, notices };
}

test("a project change shows the file and connection, and protects inherited effort until explicit confirmation", async (context) => {
  const { press, writes, notices } = await render(context, "global", 92);
  const first = await press();
  assert.ok(first.includes(`› [✓]  ${t.purposes.reasoning}`), first);
  assert.ok(first.includes("analyze"), first);
  assert.ok(!first.includes(t.purposes.coding), first);
  const confirmation = await press("ARROW_UP", "RETURN", "s");
  for (const detail of [
    "intloom.json",
    "openai_compatible / local / team/v1",
    "personal",
    "high",
    t.automatic,
    t.applyModels.confirm,
  ]) {
    assert.ok(confirmation.includes(detail), confirmation);
  }
  await press("ESCAPE", "s", "RETURN");
  assert.deepEqual(writes, []);
  await press("s", "y");
  assert.deepEqual(writes, [
    { ...scope, settings: { default: ref, reasoning: ref } },
  ]);
  assert.equal(notices.length, 1);
});

test("a narrow screen keeps a local override read-only when moving the remaining purpose to global", async (context) => {
  const { press, writes } = await render(context, "project", 48);
  const first = await press();
  assert.ok(first.includes(t.applyModels.short(1)), first);
  assert.ok(first.includes(t.toggleModel), first);
  const after = await press(
    "ARROW_DOWN",
    "RETURN",
    "ARROW_UP",
    "ARROW_UP",
    "RETURN",
  );
  assert.ok(after.includes(t.applyModels.targets.global), after);
  assert.ok(after.includes(t.applyModels.blocked.slice(0, 8)), after);
  assert.ok(after.includes("high"), after);
  await press("s");
  assert.deepEqual(writes, [{ scope: "global", settings: { reasoning: ref } }]);
});
