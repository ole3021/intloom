import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
  purposeSchema,
  artifactIdentity,
  artifactSchema,
  compiledLoomSchema,
  describeBoundDefinition,
  describeDefinition,
  readDefinition,
  projectInputSchema,
} from "../dist/framework.js";

test("input projection preserves recursive fields and descriptions without evaluating defaults", () => {
  let calls = 0;
  const factory = () => `default-${++calls}`;
  const node = z
    .object({
      text: z.string().min(2).default(factory).describe("Node text"),
      get children() {
        return z.array(node).optional();
      },
    })
    .describe("Tree");
  const shape = projectInputSchema(node);
  assert.equal(shape.description, "Tree");
  assert.equal(shape.properties.text.description, "Node text");
  assert.equal(shape.properties.text.minLength, 2);
  assert.equal(shape.properties.children.items.$ref, "#");
  assert.equal(calls, 0);
  assert.deepEqual(node.parse({}), { text: "default-1" });
  for (const schema of [z.json(), z.string().pipe(z.json())])
    assert.throws(() => projectInputSchema(schema), /Lazy/);
  for (const schema of [
    z.json(),
    z.lazy(() => z.object({ value: z.string().default(factory) })),
  ]) {
    const result = projectInputSchema(schema, "draft-07", {
      resolveLazy: true,
    });
    assert.doesNotMatch(JSON.stringify(result), /default-/);
  }
  assert.equal(calls, 1);
});

test("an untyped Workflow cannot override its terminal result", () => {
  const item = {
    kind: "entry",
    exec: {
      kind: "workflow",
      steps: [{ name: "run", exec: { kind: "code", fn() {} } }],
    },
    toEntryOutput() {},
  };
  const result = readDefinition({ item }, "item");
  assert.equal(result.ok, false);
  assert.deepEqual(result.issues[0].path, ["item", "toEntryOutput"]);
});

test("static projection covers all branches without running author logic", () => {
  let calls = 0;
  const unexpected = () => {
    calls++;
    throw new Error("Unexpected invocation");
  };
  const schema = z
    .object({
      query: z.string().default(unexpected),
      count: z.number().catch(unexpected),
      optional: z.string().prefault(unexpected),
    })
    .transform(unexpected);
  const tool = {
    name: "fetch",
    description: "Retrieve a document",
    kind: "code",
    inputSchema: schema,
    fn: unexpected,
  };
  const agent = {
    kind: "agent",
    instructions: unexpected,
    thinking: "high",
    tools: [tool],
  };
  const entry = readDefinition(
    {
      main: {
        kind: "workflow",
        steps: [
          { name: "draft", exec: agent, next: { accept: "save" } },
          { name: "review", exec: agent },
          { name: "revise", exec: { kind: "agent", instructions: "Revise" } },
          { name: "save", exec: { kind: "code", fn: unexpected } },
        ],
      },
    },
    "main",
  );
  assert.ok(entry.ok);
  const { definition, tools } = describeDefinition(entry, schema);
  assert.equal(calls, 0);
  assert.equal(definition.input.kind, "custom");
  assert.equal(definition.input.schema.properties.query.type, "string");
  assert.deepEqual(definition.requiredModels, ["thinkingHigh", "default"]);
  const legacySteps = [
    { name: "draft", kind: "agent", next: { accept: "save" } },
    { name: "review", kind: "agent" },
    { name: "revise", kind: "agent" },
    { name: "save", kind: "code" },
  ];
  assert.deepEqual(definition.steps, [
    { ...legacySteps[0], agent: { modelPurpose: "thinkingHigh" } },
    { ...legacySteps[1], agent: { modelPurpose: "thinkingHigh" } },
    { ...legacySteps[2], agent: { modelPurpose: "default" } },
    legacySteps[3],
  ]);
  const legacy = { ...definition, steps: legacySteps };
  assert.deepEqual(describeBoundDefinition(entry, schema, legacy), {
    definition: legacy,
    tools,
  });
  assert.deepEqual(describeBoundDefinition(entry, schema, definition), {
    definition,
    tools,
  });
  assert.equal(tools.steps.review[0].name, "fetch");
  assert.deepEqual(tools.steps.review, tools.steps.draft);
  assert.equal(
    tools.steps.review[0].parameters.properties.count.type,
    "number",
  );
  assert.deepEqual(
    describeDefinition(entry, z.custom(unexpected)).definition.input,
    { kind: "custom" },
  );
  assert.equal(calls, 0);
});

test("the document requires a versioned artifact and a canonical package inventory", () => {
  const sha256 = "a".repeat(64);
  const artifact = {
    formatVersion: 1,
    buildId: sha256,
    files: [
      { path: "main.js", sha256 },
      { path: "package.json", sha256 },
    ],
    definition: { input: { kind: "default" }, requiredModels: [] },
  };
  const manifest = {
    schemaVersion: "0.6",
    name: "Fixture",
    package: { name: "fixture", version: "1.0.0" },
    entry: { module: "main.js", export: "default", kind: "code" },
  };
  assert.equal(compiledLoomSchema.safeParse(manifest).success, false);
  const parsed = compiledLoomSchema.parse({ ...manifest, artifact });
  assert.equal(
    artifactIdentity(parsed),
    artifactIdentity({
      ...parsed,
      package: { version: "1.0.0", name: "fixture" },
      artifact: { ...artifact, buildId: "c".repeat(64) },
    }),
  );
  assert.notEqual(
    artifactIdentity(parsed),
    artifactIdentity({ ...parsed, requireWorkDir: true }),
  );
  assert.equal(
    artifactSchema.safeParse({ ...artifact, formatVersion: 3 }).success,
    false,
  );
  for (const [schemaVersion, formatVersion] of [
    ["0.6", 1],
    ["0.7", 2],
  ]) {
    assert.ok(
      compiledLoomSchema.safeParse({
        ...manifest,
        schemaVersion,
        artifact: { ...artifact, formatVersion },
      }).success,
    );
    assert.ok(
      !compiledLoomSchema.safeParse({
        ...manifest,
        schemaVersion,
        artifact: { ...artifact, formatVersion: 3 - formatVersion },
      }).success,
    );
  }
  for (const path of [
    "../x",
    "./main.js",
    "a//b",
    "main/./js",
    "node_modules/x",
    "loom.json",
    "package.json",
  ]) {
    assert.equal(
      artifactSchema.safeParse({
        ...artifact,
        files: [{ path, sha256 }, artifact.files[1]],
      }).success,
      false,
      path,
    );
  }
});

test("an Agent selects a purpose independently of the provider and effort", () => {
  const read = (extra) =>
    readDefinition(
      { main: { kind: "agent", instructions: "Review", ...extra } },
      "main",
    );
  assert.deepEqual(purposeSchema.options, ["default", "reasoning", "coding"]);
  for (const modelPurpose of [
    "default",
    "reasoning",
    "coding",
    "reasoning_low",
    "reasoning_medium",
    "reasoning_high",
  ]) {
    const selected = read({ modelPurpose });
    assert.equal(selected.ok, true);
    assert.deepEqual(describeDefinition(selected).definition.requiredModels, [
      modelPurpose,
    ]);
  }
  for (const extra of [
    { modelPurpose: "high" },
    { modelPurpose: "reasoning_high", thinking: "low" },
    { modelPurpose: "default", model: "my-model" },
    { modelOptions: { reasoningEffort: "none" } },
    { modelOptions: { reasoningEffort: null } },
    { modelOptions: { reasoningEffort: () => "low" } },
    { modelOptions: { reasoningEffort: "high", model: "my-model" } },
  ]) {
    assert.equal(read(extra).ok, false);
  }
});

test("a Step overrides the suggestion for one use of a shared Agent", () => {
  const reviewer = {
    kind: "agent",
    instructions: "Compare sources.",
    modelPurpose: "reasoning",
    modelOptions: { reasoningEffort: "medium" },
  };
  const entry = readDefinition({ main: reviewer }, "main");
  const agent = {
    modelPurpose: "reasoning",
    suggestion: { source: "agent", value: "medium" },
  };
  const projection = describeDefinition(entry);
  assert.deepEqual(projection.definition.entryAgent, agent);
  const { entryAgent: _, ...old } = projection.definition;
  assert.notDeepEqual(
    describeBoundDefinition(entry, undefined, old).definition,
    old,
  );
  const read = (options) =>
    readDefinition(
      {
        main: {
          kind: "workflow",
          steps: [
            { name: "review", exec: reviewer },
            { name: "recheck", exec: reviewer, ...options },
          ],
        },
      },
      "main",
    );
  const workflow = read({ modelOptions: { reasoningEffort: "high" } });
  assert.ok(workflow.ok);
  const { definition } = describeDefinition(workflow);
  assert.deepEqual(definition.requiredModels, ["reasoning"]);
  assert.deepEqual(definition.steps, [
    { name: "review", kind: "agent", agent },
    {
      name: "recheck",
      kind: "agent",
      agent: {
        modelPurpose: "reasoning",
        suggestion: { source: "step", value: "high" },
      },
    },
  ]);
  assert.deepEqual(reviewer.modelOptions, { reasoningEffort: "medium" });
  const code = read({
    exec: { kind: "code", fn() {} },
    modelOptions: { reasoningEffort: "low" },
  });
  assert.deepEqual(code.issues[0].path, ["main", "steps", 1, "modelOptions"]);
  const bad = read({ modelOptions: { reasoningEffort: "xhigh" } });
  assert.deepEqual(bad.issues[0].path, [
    "main",
    "steps",
    1,
    "modelOptions",
    "reasoningEffort",
  ]);
  for (const invalid of [
    { requiredModels: ["default"] },
    { steps: [definition.steps[0], { name: "recheck", kind: "agent" }] },
    { steps: [{ name: "save", kind: "code", agent }] },
    { entryAgent: agent },
  ])
    assert.equal(
      artifactSchema.shape.definition.safeParse({ ...definition, ...invalid })
        .success,
      false,
    );
});
