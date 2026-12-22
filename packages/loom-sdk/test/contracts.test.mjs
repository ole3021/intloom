import {
  agent,
  code,
  entry,
  outcome,
  readLoomOutcome,
  workflow,
} from "../dist/index.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";
import {
  askInputSchema,
  askRequestSchema,
  createAnswerSchema,
  decodeUtf8,
  describeQuestion,
  encodeUtf8,
  unsealedLoomSchema,
  readDefinition,
  readEntryTransform,
  readSchema,
  loomInputSchema,
  loomManifestSchema,
  skillMetadataSchema,
  workflowStepResultSchema,
  TextEncodingError,
} from "../dist/framework.js";
import { agentDefinitionSchema } from "../dist/exec/agent.js";
import { workflowDefinitionSchema } from "../dist/exec/workflow/definition.js";

const manifest = {
  loomProtocol: "0.8",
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

test("questions keep answer validation separate from the displayed fields", () => {
  const schema = z
    .string()
    .trim()
    .min(1)
    .refine((answer) => answer !== "forbidden", "Choose a different name");
  const question = {
    question: "Your name?",
    context: "A plain explanation",
    mode: "text",
  };
  const request = askRequestSchema.parse({ ...question, schema });
  assert.equal(request.schema, schema);
  const answer = createAnswerSchema(request);
  assert.equal(answer.safeParse(" forbidden ").success, false);
  assert.equal(answer.parse(" Ada "), "Ada");
  assert.deepEqual(describeQuestion(request), question);

  const input = askInputSchema.parse({
    ...question,
    schema: { type: "string", minLength: 2 },
  });
  assert.deepEqual(describeQuestion(input), question);
  assert.equal(createAnswerSchema(input).safeParse("x").success, false);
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

test("questions reject incompatible inputs before display and leave dynamic checks to the answer", () => {
  const text = { mode: "text", question: "Name?" };
  const unexpected = () => assert.fail("Unexpected answer callback");
  for (const schema of [
    z.number().transform(unexpected),
    z.number().optional(),
    z.union([z.number(), z.boolean()]),
    { type: "integer" },
  ]) {
    const parsed = askRequestSchema.safeParse({ ...text, schema });
    assert.equal(parsed.success, false);
    assert.match(
      parsed.error.issues[0].message,
      /text.*string.*(number|integer)/,
    );
  }
  for (const schema of [
    z.coerce.number().transform(String),
    z.union([z.boolean(), z.string()]),
    z.literal("yes"),
    z.string().default(unexpected),
    z.string().refine(unexpected),
    z.lazy(unexpected),
  ]) {
    assert.ok(askRequestSchema.safeParse({ ...text, schema }).success);
  }
});

test("describing a question never evaluates or converts its answer schema", async () => {
  const question = {
    mode: "text",
    question: "Your name?",
    allowSkip: false,
    allowDefer: true,
  };
  const unexpected = () => assert.fail("Unexpected answer callback");
  for (const schema of [
    z.string().default(unexpected),
    z.string().prefault(unexpected),
    z.string().catch(unexpected),
    z.custom((value) => value === "Ada"),
  ]) {
    const request = askRequestSchema.parse({ ...question, schema });
    const answer = createAnswerSchema(request);
    assert.deepEqual(describeQuestion(request), question);
    assert.equal(await answer.parseAsync("Ada"), "Ada");
  }
  let calls = 0;
  const request = askRequestSchema.parse({
    ...question,
    schema: z.lazy(() => {
      calls++;
      return z.string().trim();
    }),
  });
  const answer = createAnswerSchema(request);
  assert.deepEqual(describeQuestion(request), question);
  assert.equal(calls, 0);
  assert.equal(await answer.parseAsync(" Ada "), "Ada");
  assert.ok(calls > 0);
});

test("source references select local TypeScript implementations", () => {
  for (const entry of ["./main.ts", "./src/main.mts#run"]) {
    assert.equal(loomManifestSchema.parse({ ...manifest, entry }).entry, entry);
  }
  for (const field of ["entry", "agent", "fromEntryInput"]) {
    for (const reference of [
      "main.ts",
      "src/main.ts#run",
      "https://example.invalid/main.ts",
      "file:///tmp/main.ts",
      "./../main.ts",
      "./main.js",
      "./main.mjs#run",
      "./main.d.ts",
      "./main.d.mts#run",
      "./main.cts",
    ]) {
      const result = loomManifestSchema.safeParse({
        ...manifest,
        [field]: reference,
      });
      assert.equal(result.success, false, `${field} = ${reference}`);
    }
  }
});

test("named entries require a nonempty 0.8 map and own their adapters and outputs", () => {
  const base = { name: "Notes", loomProtocol: "0.8" };
  const entries = {
    add: "./main.ts#add",
    inspect: { name: "Inspect notes", entry: "./inspect.ts" },
  };
  const parsed = loomManifestSchema.parse({ ...base, entries });
  assert.equal(parsed.entries.add, entries.add);
  assert.deepEqual(parsed.entries.inspect.output, {});
  for (const fields of [
    {},
    { entries: {} },
    { entries, loomProtocol: "0.7" },
    { entries, entry: "./main.ts" },
    { entries, fromEntryInput: "./transform.ts" },
    { entries, output: { file: { type: "file", path: "test.txt" } } },
    { entries: { "bad-name": "./main.ts" } },
    { entries: { default: "./main.ts" } },
    { entries: { bad: { entry: "./main.ts", name: " " } } },
  ])
    assert.equal(
      loomManifestSchema.safeParse({ ...base, ...fields }).success,
      false,
      JSON.stringify(fields),
    );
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
  const compiled = unsealedLoomSchema.parse({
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
      next: { accept: "finish", stop: "[END_WORKFLOW]" },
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
    workflowStepResultSchema.parse({ data: null, next: "[END_WORKFLOW]" }),
    { data: null, next: "[END_WORKFLOW]" },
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

test("an entry selects its own schema, adapter and component without executing them", () => {
  const inputSchema = z.string().transform(() => assert.fail("parsed"));
  const fromEntryInput = () => assert.fail("adapted");
  const target = code({ fn: () => assert.fail("executed") });
  for (const wrapped of [
    entry({ inputSchema, fromEntryInput, exec: target }),
    entry({
      fromEntryInput,
      exec: workflow(inputSchema).step("hello", { exec: target }).build(),
    }),
  ]) {
    const namespace = { default: wrapped };
    const definition = readDefinition(namespace, "default");
    assert.equal(definition.value, wrapped.exec);
    assert.equal(definition.entry.inputSchema, inputSchema);
    assert.equal(readSchema(namespace, "default").value, inputSchema);
    assert.equal(
      readEntryTransform(namespace, "default").value,
      fromEntryInput,
    );
  }
  for (const invalid of [
    entry({ exec: target, fromEntryInput: false }),
    entry({ exec: target, inputSchema: false }),
    entry({
      inputSchema,
      exec: workflow(inputSchema).step("hello", { exec: target }).build(),
    }),
    agent({ instructions: "Report", model: "unmanaged" }),
  ])
    assert.equal(readDefinition({ invalid }, "invalid").ok, false);
});

test("undefined control fields are omitted without changing business data", () => {
  const question = {
    mode: "single",
    question: "Select",
    options: [{ label: "A", value: "a" }],
  };
  assert.deepEqual(
    describeQuestion(
      askRequestSchema.parse({
        ...question,
        context: undefined,
        allowSkip: undefined,
        allowDefer: undefined,
        allowCustom: undefined,
        schema: undefined,
      }),
    ),
    question,
  );
  assert.deepEqual(
    workflowStepResultSchema.parse({ data: null, next: undefined }),
    { data: null },
  );
  for (const invalid of [
    { data: undefined },
    { error: undefined },
    { data: { value: undefined } },
    { next: null },
  ])
    assert.equal(workflowStepResultSchema.safeParse(invalid).success, false);
});
