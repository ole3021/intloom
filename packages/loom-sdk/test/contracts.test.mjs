import {
  agent,
  code,
  outcome,
  readLoomOutcome,
  workflow,
} from "../dist/index.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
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
  workflowStepResultSchema,
  TextEncodingError,
} from "../dist/framework.js";
import { agentDefinitionSchema } from "../dist/exec/agent.js";
import { workflowDefinitionSchema } from "../dist/exec/workflow.js";

const manifest = {
  schemaVersion: "0.6",
  name: "Report",
  entry: "./src/main.ts",
};

test("LoomOutcome v1 recognizes only valid root results and preserves JSON values and item order", () => {
  const minimal = outcome({ summary: "No matches." });
  assert.deepEqual(minimal, {
    format: "intloom.loom-outcome/v1",
    summary: "No matches.",
  });
  const items = [
    { label: "Minutes", text: "Markdown", path: "minutes.md" },
    { label: "Exports", text: "Directory", path: "/shared/exports" },
    { label: "Mail", text: "Not sent" },
  ];
  for (const data of [false, 0, null, "", [], { status: "failed" }]) {
    const value = outcome({ summary: "Result", items, data });
    assert.deepEqual(readLoomOutcome({ ...value, future: true }), value);
  }
  for (const value of [
    undefined,
    null,
    "raw",
    { data: minimal },
    { error: minimal },
    { ...minimal, format: "intloom.loom-outcome/v2" },
    { ...minimal, summary: " \t" },
    { ...minimal, items: [{ label: "Report", text: "PDF", path: 0 }] },
  ]) {
    assert.equal(readLoomOutcome(value), undefined);
  }
});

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
    kind: "code",
    fn: () => {
      throw new Error("must not invoke");
    },
    outputSchema: schema,
  };
  assert.equal(readDefinition({ helper: { fn: code.fn } }, "helper").ok, false);
  const namespace = { default: code, input: schema, helper: code.fn };
  assert.equal(readDefinition(namespace, "default", "code").value, code);
  assert.equal(readSchema(namespace, "input").value, schema);
  assert.equal(readDefinition(namespace, "default", "agent").ok, false);
  assert.equal(
    readDefinition(namespace, "missing").issues[0].code,
    "MISSING_EXPORT",
  );
  assert.equal(readDefinition(namespace, "helper").ok, false);
  assert.equal(readSchema(namespace, "default").ok, false);
  const invalid = readDefinition(
    { invalid: { kind: "code", fn: 1 } },
    "invalid",
  );
  assert.equal(invalid.ok, false);
  assert.deepEqual(invalid.issues[0].path, ["invalid", "fn"]);
  assert.deepEqual(Object.keys(invalid.issues[0]).sort(), [
    "code",
    "message",
    "path",
  ]);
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
  const code = {
    kind: "code",
    name: "code",
    fn: (input) => input,
    description: "Code",
  };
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
  const exec = code({
    fn: async () => {
      throw new Error("Must not execute");
    },
  });
  const transform = () => {
    throw new Error("Must not map");
  };
  const input = { transform };
  const first = { name: "first", exec, input };
  const flow = workflow()
    .step(first.name, first)
    .step("branch", {
      exec,
      input,
      next: { accept: "finish", stop: "_completed_" },
    })
    .step("finish", { exec, input, output: { transform } })
    .build();
  assert.equal(flow.steps[0].input.transform, transform);
  assert.equal(flow.steps[2].output.transform, transform);
  assert.equal(workflowDefinitionSchema.safeParse(flow).success, true);
  for (const step of [
    first,
    { name: "first", exec, next: { retry: "first" } },
    { name: "missing", exec, next: { go: "absent" } },
    { name: "fallback", exec, next: null },
    { name: "legacy", exec, when: () => true },
    { name: "_reserved_", exec },
    { name: "async", exec, input: async () => "x" },
  ])
    assert.equal(
      workflowDefinitionSchema.safeParse(
        workflow().step(first.name, first).step(step.name, step).build(),
      ).success,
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
