import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  EffectiveModels,
  LoomSettings,
  SettingsScope,
} from "@intloom/kernel/protocol";
import {
  applyModel,
  changeModel,
  assignments,
} from "../../src/interactive/settings/assignment.ts";

const local: SettingsScope = {
  scope: "loom",
  loom: {
    name: "@test/meeting-notes",
    version: "1.0.0",
    schemaVersion: "0.6",
    source: "local-build",
    directory: "/test/notes",
  },
};
const global: SettingsScope = { scope: "global" };
const model = {
  type: "openai_compatible",
  instance: "local",
  model: "team/v1",
};
const personal = {
  ...model,
  instance: "personal",
  options: { reasoningEffort: "high" },
};
const both = ["default", "reasoning"] as const;

test("guided choices fill missing Loom purposes, preserve saved effort and respect the entry point", () => {
  const general = [...both, "coding"] as const;
  const checked = (rows: ReturnType<typeof assignments>) =>
    rows.filter((row) => row.checked).map((row) => row.purpose);
  assert.deepEqual(checked(assignments(both, {}, local, model)), both);
  assert.deepEqual(checked(assignments(general, {}, global, model)), [
    "default",
  ]);
  assert.deepEqual(checked(assignments(general, {}, global, model, "coding")), [
    "coding",
  ]);
  const inherited: EffectiveModels = {
    default: { source: "global", model: personal },
  };
  const rows = assignments(both, inherited, local, {
    ...model,
    instance: personal.instance,
  });
  assert.deepEqual(checked(rows), ["reasoning"]);
  assert.equal(rows[0]?.same, true);
  assert.equal(rows[0]?.current?.model, personal);
  const lost: EffectiveModels = {
    default: { source: "loom", model: personal, issue: "Disabled" },
  };
  const repair = assignments(both, lost, local, model);
  assert.deepEqual(checked(repair), ["reasoning"]);
  assert.equal(repair[0]?.same, false);
  assert.equal(repair[0]?.blocked, false);
  assert.equal(assignments(both, lost, global, model)[0]?.blocked, true);
  assert.equal(
    assignments(
      both,
      { reasoning: { source: "host", model } },
      local,
      personal,
      "reasoning",
    )[1]?.blocked,
    true,
  );
});

test("one settings write merges both purposes with the latest local fields and leaves inherited values alone", async () => {
  const saved: LoomSettings = { workDir: "/new-dir", thinkingMedium: personal };
  const effective: EffectiveModels = {
    coding: { source: "global", model: personal },
  };
  const writes: unknown[] = [];
  const result = await applyModel(
    {
      async getSettings(scope) {
        assert.deepEqual(scope, local);
        return saved;
      },
      async effectiveSettings(scope) {
        assert.deepEqual(scope, local);
        return effective;
      },
      async setSettings(request) {
        writes.push(request);
        return { status: "saved" };
      },
    },
    local,
    local,
    effective,
    both,
    model,
  );
  assert.equal(result.status, "saved");
  assert.deepEqual(writes, [
    { ...local, settings: { ...saved, default: model, reasoning: model } },
  ]);
  assert.equal(saved.default, undefined);
});

test("replacement resets only the selected reference, tolerating a change in preview warnings", async () => {
  const preview: EffectiveModels = {
    default: { source: "global", model: personal },
  };
  const saved = { default: personal, reasoning: personal };
  const writes: unknown[] = [];
  const result = await applyModel(
    {
      async getSettings(scope) {
        assert.deepEqual(scope, global);
        return saved;
      },
      async effectiveSettings(scope) {
        assert.deepEqual(scope, local);
        return {
          default: {
            source: "global",
            model: personal,
            issue: "Unsupported effort",
          },
        };
      },
      async setSettings(request) {
        writes.push(request);
        return { status: "saved" };
      },
    },
    local,
    global,
    preview,
    ["default"],
    model,
  );
  assert.equal(result.status, "saved");
  assert.deepEqual(writes, [
    { ...global, settings: { default: model, reasoning: personal } },
  ]);
});

test("external edits to a selected reference or a new overriding layer require a fresh choice", async () => {
  const before: EffectiveModels = {
    default: { source: "global", model: personal },
  };
  const edits: EffectiveModels[] = [
    {
      default: {
        source: "global",
        model: { ...personal, options: { reasoningEffort: null } },
      },
    },
    { default: { source: "loom", model: personal } },
  ];
  for (const latest of edits) {
    const result = await applyModel(
      {
        async getSettings() {
          return { default: personal };
        },
        async effectiveSettings() {
          return latest;
        },
        async setSettings() {
          assert.fail("unexpected write");
        },
      },
      local,
      global,
      before,
      both,
      model,
    );
    assert.deepEqual(result, { status: "changed", effective: latest });
  }
});

test("lost replies only trigger read-back, with every selected purpose checked against the target layer", async () => {
  for (const committed of [true, false]) {
    const error = new TypeError("response lost");
    const project: SettingsScope = { scope: "project", projectDir: "/team" };
    let writes = 0;
    const result = await applyModel(
      {
        async getSettings() {
          return writes && committed
            ? { default: model, reasoning: model }
            : {};
        },
        async effectiveSettings() {
          if (!writes) return {};
          const source = committed ? "project" : "global";
          return { default: { source, model }, reasoning: { source, model } };
        },
        async setSettings() {
          writes++;
          throw error;
        },
      },
      project,
      project,
      {},
      both,
      model,
    );
    assert.equal(writes, 1);
    assert.equal(result.status, committed ? "saved" : "failed");
    if (result.status === "failed") assert.equal(result.error, error);
  }
});

test("a batch with a lost reply and a failed read-back stays unconfirmed and is never replayed", async () => {
  let writes = 0;
  const result = await applyModel(
    {
      async getSettings() {
        if (writes) throw new Error("offline");
        return {};
      },
      async effectiveSettings() {
        return {};
      },
      async setSettings() {
        writes++;
        throw new Error("reply lost");
      },
    },
    local,
    local,
    {},
    both,
    model,
  );
  assert.equal(writes, 1);
  assert.equal(result.status, "unknown");
});

test("restoring rechecks the global fallback and reads the local layer after a lost reply even for identical values", async () => {
  const sameLocal: EffectiveModels = { default: { source: "loom", model } };
  const sameGlobal: EffectiveModels = { default: { source: "global", model } };
  let saved: LoomSettings = { default: model };
  let writes = 0;
  let fallback: EffectiveModels = {
    default: { source: "global", model: personal },
  };
  const api = {
    async effectiveSettings(s: SettingsScope) {
      return s.scope === "global" ? fallback : sameLocal;
    },
    async getSettings() {
      return saved;
    },
    async setModel() {
      writes++;
      saved = {};
      throw new Error("reply lost");
    },
  };
  const clear = () =>
    changeModel(api, local, "default", null, sameLocal, {
      scope: global,
      effective: sameGlobal,
    });
  assert.equal(await clear(), "changed");
  assert.equal(writes, 0);
  fallback = sameGlobal;
  assert.equal(await clear(), "saved");
  assert.equal(writes, 1);
  assert.deepEqual(saved, {});
});

test("global edits verify the original local override separately, never replaying a write whose outcome is unknown", async () => {
  const preview: EffectiveModels = { default: { source: "global", model } };
  const original: EffectiveModels = {
    default: { source: "loom", model: personal },
  };
  let source = preview;
  let writes = 0;
  const api = {
    async getSettings() {
      if (writes) throw new Error("unavailable");
      return { default: model };
    },
    async effectiveSettings(s: SettingsScope) {
      return s.scope === "global" ? preview : source;
    },
    async setModel() {
      writes++;
      throw new Error("reply lost");
    },
    async setSettings() {
      throw new Error("unexpected batch");
    },
  };
  const context = { scope: local, effective: original };
  const write = () =>
    changeModel(api, global, "default", personal, preview, context);
  assert.equal(await write(), "changed");
  assert.equal(
    (
      await applyModel(
        api,
        global,
        global,
        preview,
        ["default"],
        personal,
        context,
      )
    ).status,
    "changed",
  );
  source = original;
  assert.equal(await write(), "unknown");
  assert.equal(writes, 1);
});
