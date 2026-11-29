import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
  agent,
  agentDefinitionSchema,
  askRequestSchema,
  createAnswerSchema,
  decodeUtf8,
  describeQuestion,
  encodeUtf8,
  compiledLoomSchema,
  readDefinition,
  readSchema,
  loomInputSchema,
  loomManifestSchema,
  skillMetadataSchema,
  workflow,
  workflowDefinitionSchema,
  workflowStepResultSchema,
  TextEncodingError,
} from "../dist/index.js";

const manifest = {
  schemaVersion: "0.6",
  name: "Report",
  entry: "./src/main.ts",
};

test("UTF-8 helpers reject invalid input while preserving BOM, Unicode and line endings", () => {
  const content = "\ufeff陈🌍\r\n\n";
  assert.equal(decodeUtf8(encodeUtf8(content)), content);
  assert.throws(() => decodeUtf8(new Uint8Array([0xff])), TextEncodingError);
  assert.throws(() => encodeUtf8("\udfff"), TextEncodingError);
});

test("shared readers select real definitions and schemas without running callbacks", () => {
  const schema = z.string().refine(async () => {
    throw new Error("must not parse");
  });
  const code = {
    fn: () => {
      throw new Error("must not invoke");
    },
    outputSchema: schema,
  };
  const namespace = { default: code, input: schema, helper: code.fn };
  assert.equal(readDefinition(namespace, "default", "code").value, code);
  assert.equal(readSchema(namespace, "input").value, schema);
  assert.equal(readDefinition(namespace, "default", "agent").ok, false);
  assert.equal(
    readDefinition(namespace, "missing").diagnostics[0].code,
    "MISSING_EXPORT",
  );
  assert.equal(readDefinition(namespace, "helper").ok, false);
  assert.equal(readSchema(namespace, "default").ok, false);
  assert.equal(readDefinition({ invalid: { fn: 1 } }, "invalid").ok, false);
});

test("questions preserve executable validators and expose only serializable descriptions", () => {
  const schema = z
    .string()
    .trim()
    .min(1)
    .refine((answer) => answer !== "forbidden", "Choose a different name");
  const request = askRequestSchema.parse({
    question: "Your name?",
    context: "A plain explanation",
    mode: "text",
    schema,
  });
  assert.equal(request.schema, schema);
  const answer = createAnswerSchema(request);
  assert.equal(answer.safeParse(" forbidden ").success, false);
  assert.equal(answer.parse(" Ada "), "Ada");
  assert.equal(describeQuestion(request).schema.type, "string");
  assert.equal(
    JSON.parse(JSON.stringify(describeQuestion(request))).question,
    "Your name?",
  );
  for (const input of [
    { question: "?", mode: "text", multiline: true },
    { mode: "text", content: "Markdown" },
    {
      question: "?",
      mode: "single",
      options: [
        { value: "x", label: "one" },
        { value: "x", label: "two" },
      ],
    },
  ])
    assert.equal(askRequestSchema.safeParse(input).success, false);
});

test("author declarations normalize defaults while preserving missing and empty inputs", () => {
  assert.deepEqual(loomManifestSchema.parse(manifest).output, {});
  assert.equal(loomManifestSchema.parse(manifest).usage, "standalone");
  assert.equal(
    loomManifestSchema.parse({ ...manifest, usage: "project" }).usage,
    "project",
  );
  assert.deepEqual(loomInputSchema.parse({}), {});
  assert.deepEqual(loomInputSchema.parse({ files: [] }), { files: [] });
  const compiled = compiledLoomSchema.parse({
    ...manifest,
    package: { name: "report", version: "1.0.0" },
    entry: { module: "./src/main.js", export: "default", kind: "code" },
  });
  assert.equal(compiled.requireWorkDir, false);
  assert.equal(compiled.usage, "standalone");
  assert.deepEqual(compiled.resources, []);
  assert.deepEqual(compiled.skills, []);
  assert.equal(Object.hasOwn(compiled, "inputSchema"), false);
  assert.equal(
    loomManifestSchema.safeParse({ ...manifest, schemaVersion: "0.5" }).success,
    false,
  );
  assert.equal(
    loomManifestSchema.safeParse({ ...manifest, input: {} }).success,
    false,
  );
  assert.equal(
    loomInputSchema.safeParse({ files: ["relative.txt"] }).success,
    false,
  );
  assert.equal(
    loomInputSchema.safeParse({ files: ["C:\\materials\\source.md"] }).success,
    true,
  );
  for (const path of [
    "../secret",
    "/absolute",
    "C:\\absolute",
    "reports/*.md",
    "reports/{a,b}.md",
    ".",
  ]) {
    assert.equal(
      loomManifestSchema.safeParse({
        ...manifest,
        output: { report: { type: "file", path } },
      }).success,
      false,
      path,
    );
  }
  assert.equal(
    loomManifestSchema.safeParse({
      ...manifest,
      output: { summary: { type: "file", path: "a.txt" } },
    }).success,
    false,
  );
  assert.equal(
    loomManifestSchema.safeParse({ ...manifest, schemaVersion: 0.5 }).success,
    false,
  );
  assert.equal(
    loomManifestSchema.safeParse({
      ...manifest,
      output: { data: { type: "stream" } },
    }).success,
    false,
  );
});

test("Agent definitions retain callbacks and schemas without invoking them", () => {
  const instructions = async () => {
    throw new Error("Must not execute");
  };
  const resultSchema = z.object({ passed: z.boolean() });
  const reviewer = agent({ instructions, resultSchema });
  assert.equal(reviewer.instructions, instructions);
  assert.equal(reviewer.resultSchema, resultSchema);
  assert.equal(agentDefinitionSchema.safeParse(reviewer).success, true);
  assert.equal(
    agentDefinitionSchema.safeParse(
      agent({ instructions: "Go", tools: ["fs.read"] }),
    ).success,
    false,
  );
  const code = { name: "code", fn: (input) => input, description: "Code" };
  assert.equal(
    agentDefinitionSchema.safeParse(
      agent({ instructions: "Go", tools: [code] }),
    ).success,
    true,
  );
  assert.equal(
    agentDefinitionSchema.safeParse(
      agent({
        instructions: "Go",
        tools: { code },
      }),
    ).success,
    false,
  );
  assert.equal(
    agentDefinitionSchema.safeParse(
      agent({
        instructions: "Go",
        tools: [reviewer],
      }),
    ).success,
    false,
  );
  const duplicated = agentDefinitionSchema.safeParse(
    agent({ instructions: "Go", tools: [code, code] }),
  );
  assert.equal(duplicated.success, false);
  assert.match(duplicated.error.issues[0].message, /Duplicate Agent tool name/);
});

test("Workflow declarations preserve functions and validate control graphs without executing", () => {
  const exec = {
    fn: async () => {
      throw new Error("Must not execute");
    },
  };
  const transform = () => {
    throw new Error("Must not map");
  };
  const input = { transform };
  const base = workflow().step("first", { exec, input });
  const branch = base.step("branch", {
    exec,
    input,
    next: { accept: "finish", stop: "_completed_" },
  });
  const flow = branch
    .step("finish", {
      exec,
      input,
      output: { transform },
    })
    .build();
  assert.equal(base.build().steps.length, 1);
  assert.equal(workflowDefinitionSchema.safeParse(base).success, false);
  assert.equal(flow.steps[0].input.transform, transform);
  assert.equal(flow.steps[2].output.transform, transform);
  assert.equal(workflowDefinitionSchema.safeParse(flow).success, true);
  const invalid = [
    base.step("first", { exec, input }),
    base.step("back", { exec, input, next: { retry: "first" } }),
    base.step("missing", { exec, input, next: { go: "absent" } }),
    base.step("fallback", { exec, input, next: null }),
    base.step("legacy", { exec, input, when: () => true }),
    base.step("_reserved_", { exec, input }),
    base.step("async", { exec, input: async () => "x" }),
  ];
  for (const value of invalid)
    assert.equal(
      workflowDefinitionSchema.safeParse(value.build()).success,
      false,
    );
  assert.equal(
    workflowStepResultSchema.safeParse({ data: 0, error: false }).success,
    false,
  );
  assert.deepEqual(
    workflowStepResultSchema.parse({ data: null, next: "_completed_" }),
    { data: null, next: "_completed_" },
  );
});

test("Skills use standard frontmatter metadata limits", () => {
  assert.equal(
    skillMetadataSchema.safeParse({
      name: "research",
      description: "Research a topic",
      metadata: { version: "1" },
    }).success,
    true,
  );
  for (const name of [
    "Research",
    "bad--name",
    "-bad",
    "bad_",
    "x".repeat(65),
  ]) {
    assert.equal(
      skillMetadataSchema.safeParse({ name, description: "Research" }).success,
      false,
    );
  }
});
