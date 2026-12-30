import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
  modelPurposeSchema,
  artifactIdentity,
  artifactSchema,
  compiledLoomSchema,
  compiledDefinitionSchema,
  describeDefinition,
  readDefinition,
  toJsonSchema,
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
  const shape = toJsonSchema(node);
  assert.equal(shape.description, "Tree");
  assert.equal(shape.properties.text.description, "Node text");
  assert.equal(shape.properties.text.minLength, 2);
  assert.equal(shape.properties.children.items.$ref, "#");
  assert.equal(calls, 0);
  assert.deepEqual(node.parse({}), { text: "default-1" });
  for (const schema of [z.json(), z.string().pipe(z.json())])
    assert.throws(() => toJsonSchema(schema), /Lazy/);
  for (const schema of [
    z.json(),
    z.lazy(() => z.object({ value: z.string().default(factory) })),
  ]) {
    const result = toJsonSchema(schema, "draft-07", {
      resolveLazy: true,
    });
    assert.doesNotMatch(JSON.stringify(result), /default-/);
  }
  assert.equal(calls, 1);
});

test("an untyped Workflow cannot override its terminal result", () => {
  const item = {
    kind: "entry",
    component: {
      kind: "workflow",
      inputSchema: z.strictObject({}),
      outputSchema: z.null(),
      steps: [{ name: "run", component: { kind: "code", fn() {} } }],
    },
    mapOutput() {},
  };
  const result = readDefinition({ item }, "item");
  assert.equal(result.ok, false);
  assert.deepEqual(result.issues[0].path, ["item", "mapOutput"]);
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
    modelPurpose: "reasoning",
    tools: [tool],
  };
  const entry = readDefinition(
    {
      main: {
        kind: "workflow",
        inputSchema: z.strictObject({ query: z.string() }),
        outputSchema: z.string(),
        steps: [
          {
            name: "draft",
            component: agent,
            route: {
              select: unexpected,
              cases: { accept: "save", revise: "review" },
            },
          },
          { name: "review", component: agent },
          {
            name: "revise",
            component: { kind: "agent", instructions: "Revise" },
          },
          { name: "save", component: { kind: "code", fn: unexpected } },
        ],
      },
    },
    "main",
  );
  assert.ok(entry.ok);
  const { definition, tools } = describeDefinition(entry);
  assert.equal(calls, 0);
  assert.equal(definition.input.kind, "custom");
  assert.equal(definition.input.schema.properties.query.type, "string");
  assert.deepEqual(definition.requiredPurposes, ["reasoning", "default"]);
  const steps = [
    {
      name: "draft",
      kind: "agent",
      route: { select: true, cases: { accept: "save", revise: "review" } },
    },
    { name: "review", kind: "agent" },
    { name: "revise", kind: "agent" },
    { name: "save", kind: "code" },
  ];
  assert.deepEqual(definition.steps, [
    { ...steps[0], agent: { modelPurpose: "reasoning" } },
    { ...steps[1], agent: { modelPurpose: "reasoning" } },
    { ...steps[2], agent: { modelPurpose: "default" } },
    steps[3],
  ]);
  assert.equal(tools.steps.review[0].name, "fetch");
  assert.deepEqual(tools.steps.review, tools.steps.draft);
  assert.equal(
    tools.steps.review[0].parameters.properties.count.type,
    "number",
  );
  assert.deepEqual(
    describeDefinition(readDefinition({ agent }, "agent"), z.custom(unexpected))
      .definition.input,
    { kind: "custom" },
  );
  assert.equal(calls, 0);
});

test("the document requires a versioned artifact and a canonical package inventory", () => {
  const sha256 = "a".repeat(64);
  const artifact = {
    formatVersion: 5,
    buildId: sha256,
    files: [
      { path: "main.js", sha256 },
      { path: "package.json", sha256 },
    ],
  };
  const manifest = {
    loomProtocol: "0.8",
    name: "Fixture",
    package: { name: "fixture", version: "1.0.0" },
    entries: {
      main: {
        entry: { module: "main.js", export: "default", kind: "code" },
        definition: { input: { kind: "default" }, requiredPurposes: [] },
      },
    },
  };
  assert.equal(compiledLoomSchema.safeParse(manifest).success, false);
  const parsed = compiledLoomSchema.parse({ ...manifest, artifact });
  assert.ok(!("defaultEntry" in parsed));
  const entries = { save: parsed.entries.main, query: parsed.entries.main };
  const withDefault = compiledLoomSchema.parse({
    ...parsed,
    entries,
    defaultEntry: "query",
  });
  assert.equal(
    artifactIdentity(withDefault),
    artifactIdentity({
      ...withDefault,
      entries: { query: entries.query, save: entries.save },
    }),
  );
  assert.notEqual(
    artifactIdentity(withDefault),
    artifactIdentity({ ...withDefault, defaultEntry: "save" }),
  );
  for (const defaultEntry of ["missing", "toString"]) {
    const invalid = compiledLoomSchema.safeParse({
      ...withDefault,
      defaultEntry,
    });
    assert.ok(!invalid.success);
    assert.deepEqual(invalid.error.issues[0].path, ["defaultEntry"]);
  }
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
    artifactSchema.safeParse({ ...artifact, formatVersion: 4 }).success,
    false,
  );
  for (const loomProtocol of ["0.6", "0.7", "0.8.0", undefined])
    assert.ok(
      !compiledLoomSchema.safeParse({ ...manifest, loomProtocol, artifact })
        .success,
    );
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
  assert.deepEqual(modelPurposeSchema.options, [
    "default",
    "reasoning",
    "coding",
  ]);
  for (const modelPurpose of modelPurposeSchema.options) {
    const selected = read({ modelPurpose });
    assert.equal(selected.ok, true);
    assert.deepEqual(describeDefinition(selected).definition.requiredPurposes, [
      modelPurpose,
    ]);
  }
  for (const extra of [
    { modelPurpose: "high" },
    { modelPurpose: "reasoning_high" },
    { thinking: "low" },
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
  const read = (options) =>
    readDefinition(
      {
        main: {
          kind: "workflow",
          inputSchema: z.string(),
          outputSchema: z.string(),
          steps: [
            { name: "review", component: reviewer },
            { name: "recheck", component: reviewer, ...options },
          ],
        },
      },
      "main",
    );
  const workflow = read({ modelOptions: { reasoningEffort: "high" } });
  assert.ok(workflow.ok);
  const { definition } = describeDefinition(workflow);
  assert.deepEqual(definition.requiredPurposes, ["reasoning"]);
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
    component: { kind: "code", fn() {} },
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
    { requiredPurposes: ["default"] },
    { steps: [definition.steps[0], { name: "recheck", kind: "agent" }] },
    { steps: [{ name: "save", kind: "code", agent }] },
    { entryAgent: agent },
  ])
    assert.equal(
      compiledDefinitionSchema.safeParse({ ...definition, ...invalid }).success,
      false,
    );
});
