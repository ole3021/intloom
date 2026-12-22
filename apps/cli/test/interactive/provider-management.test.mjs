import assert from "node:assert/strict";
import { test } from "node:test";
import { act, createElement } from "react";
import { testRender } from "@opentui/react/test-utils";
import { Settings } from "../../dist/interactive/settings.js";
import { t } from "../../dist/interactive/ui/messages.js";

const m = t.providerManagement;
const models = [
  {
    id: "alpha",
    limits: { contextWindowTokens: 32000 },
    parameters: { reasoningEffort: { choices: ["low", "high"] } },
  },
  { id: "beta" },
  { id: "gamma" },
];
const work = {
  type: "shared",
  instance: "work",
  config: {
    name: "Company",
    modelHints: {
      alpha: { name: "Custom alpha" },
      beta: { name: "Keep this" },
    },
  },
  baseUrl: "https://example.test/v1",
  authMethod: "api_key",
  status: "authorized",
  catalogSource: "shared",
  protocol: "responses",
  candidates: models,
  models,
};
const personal = { ...work, instance: "lab" };
const ref = (model) => ({ type: "shared", instance: "work", model });
const global = {
  default: ref("alpha"),
  reasoning: { ...ref("alpha"), instance: "lab" },
};
const saved = {
  reasoning: ref("beta"),
  coding: ref("gamma"),
  workDir: "/tmp/notes",
};
const loom = {
  directory: "/tmp/dist",
  source: "local-build",
  name: "@example/notes",
  version: "1.0.0",
};
async function open(context, providers = [personal, work], width = 106) {
  const updates = [];
  const removed = [];
  const auth = [];
  const api = {
    providerCatalog: async () => ({
      providers: {
        shared: {
          name: "Shared Catalog",
          fields: {},
          catalog: { source: "shared", allowManualIds: true },
        },
        manual: {
          name: "Gateway",
          fields: {},
          catalog: { source: "manual", allowManualIds: true },
        },
      },
    }),
    resolveLoom: async () => ({
      loom,
      name: "Notes",
      missingPurposes: [],
      requiredPurposes: ["default", "reasoning"],
      effectiveModels: {
        default: { source: "global", model: global.default },
        reasoning: { source: "loom", model: saved.reasoning },
      },
    }),
    listProviders: async () => providers,
    getSettings: async ({ scope }) => (scope === "global" ? global : saved),
    effectiveSettings: async () => ({}),
    saveProvider: async (input) => {
      updates.push(input);
      return { ...work, config: input.config };
    },
    removeProvider: async (input) => removed.push(input),
    authorizeProvider: async (...args) => auth.push(args),
  };
  let screen;
  await act(async () => {
    screen = await testRender(
      createElement(Settings, {
        nav: { api, back: () => assert.fail("Exited") },
        target: { loom },
      }),
      { width, height: 25, kittyKeyboard: true },
    );
  });
  context.after(() => act(async () => screen.dispose()));
  for (const method of ["suspend", "resume"])
    context.mock.method(screen.renderer, method, async () => {});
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
  await screen.flush();
  await press("TAB");
  return { press, updates, removed, auth };
}

test("provider management keeps matching connection and tab filters, reports direct and inherited references before removal", async (context) => {
  const { press, removed } = await open(context);
  assert.match(await press(), /Company/);
  const filtered = await press("/", ..."Company WORK", "RETURN", "TAB", "TAB");
  assert.match(filtered, /Company \/ work/);
  assert.doesNotMatch(filtered, /Company \/ lab/);
  const preview = await press("x");
  assert.ok(preview.includes(t.removeConfirm), preview);
  assert.ok(preview.includes(m.inherited), preview);
  assert.match(preview, /Notes/);
  assert.ok(
    preview.includes(
      `${t.applyModels.targets.global} · ${t.purposes.default} · alpha`,
    ),
    preview,
  );
  assert.ok(
    preview.includes(
      `${t.applyModels.targets.loom} · ${t.purposes.reasoning} · beta`,
    ),
    preview,
  );
  assert.ok(preview.includes(`${t.purposes.coding} · gamma`), preview);
  assert.ok(
    preview.includes(
      m.checked(
        [t.applyModels.targets.global, t.applyModels.targets.loom].join(
          t.applyModels.separator,
        ),
      ),
    ),
    preview,
  );
  assert.doesNotMatch(preview, /workDir|\/tmp\/notes/);
  await press("RETURN");
  assert.deepEqual(removed, []);
  assert.match(await press("ESCAPE"), /Company \/ lab/);
  await press("x", "y");
  assert.deepEqual(removed, [
    { type: "shared", instance: "work", previous: work.config },
  ]);
});

test("provider management preserves hidden selections and warns before dropping annotations and inherited bindings", async (context) => {
  const { press, updates } = await open(context);
  const details = await press(
    "ARROW_DOWN",
    "m",
    "/",
    "a",
    "l",
    "p",
    "RETURN",
    ".",
  );
  assert.match(details, /32000/);
  assert.match(details, /low \/ high/);
  assert.ok(details.includes(m.inherited), details);
  const preview = await press("ESCAPE", "RETURN", "s");
  assert.ok(preview.includes(m.subset), preview);
  assert.ok(preview.includes(m.discarded), preview);
  assert.ok(preview.includes(m.inherited), preview);
  assert.doesNotMatch(preview, /beta|gamma/);
  await press("RETURN");
  assert.deepEqual(updates, []);
  await press("s", "y");
  assert.deepEqual(updates, [
    {
      type: "shared",
      instance: "work",
      create: false,
      previous: work.config,
      config: {
        name: "Company",
        models: { beta: work.config.modelHints.beta, gamma: {} },
      },
    },
  ]);
});

test("provider management can find a disabled reference and enable it without editing model bindings", async (context) => {
  const selected = {
    ...work,
    config: { name: "Company", models: { beta: {}, gamma: {}, other: {} } },
    models: [...models.slice(1), { id: "other" }],
  };
  const { press, updates } = await open(context, [selected]);
  const frame = await press("m", "f");
  assert.match(frame, /other/);
  assert.doesNotMatch(frame, /alpha/);
  const refs = await press("f");
  assert.match(refs, /\[ \] alpha/);
  assert.doesNotMatch(refs, /other/);
  await press("RETURN", "s");
  assert.deepEqual(updates[0].config.models, {
    beta: {},
    gamma: {},
    other: {},
    alpha: {},
  });
});

test("provider management logout is explicit and preserves all connection data", async (context) => {
  const { press, auth, updates, removed } = await open(context, [work]);
  const preview = await press(
    "RETURN",
    "ARROW_DOWN",
    "ARROW_DOWN",
    "ARROW_DOWN",
    "RETURN",
  );
  assert.ok(preview.includes(t.logoutConfirm), preview);
  assert.ok(preview.includes(m.direct), preview);
  await press("y");
  assert.deepEqual(auth, [["shared", "work", "logout"]]);
  assert.deepEqual(updates, []);
  assert.deepEqual(removed, []);
});
