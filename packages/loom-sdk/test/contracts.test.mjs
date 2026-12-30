import {
  agent,
  code,
  entry,
  outcome,
  outcomeSchema,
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
  loomDeclarationSchema,
  skillMetadataSchema,
  formatStepPath,
  walkWorkflow,
  workflowNodeAt,
  TextEncodingError,
} from "../dist/framework.js";
import { agentDefinitionSchema } from "../dist/exec/agent.js";
import { workflowDefinitionSchema } from "../dist/exec/workflow/definition.js";

const declaration = {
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
    assert.equal(
      loomDeclarationSchema.parse({ ...declaration, entry }).entry,
      entry,
    );
  }
  for (const field of ["entry", "agent", "mapInput"]) {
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
      const result = loomDeclarationSchema.safeParse({
        ...declaration,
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
  const parsed = loomDeclarationSchema.parse({ ...base, entries });
  assert.ok(!("defaultEntry" in parsed));
  assert.equal(
    loomDeclarationSchema.parse({ ...base, entries, defaultEntry: "inspect" })
      .defaultEntry,
    "inspect",
  );
  assert.equal(parsed.entries.add, entries.add);
  assert.deepEqual(parsed.entries.inspect.output, {});
  for (const fields of [
    {},
    { entries: {} },
    { entries, loomProtocol: "0.7" },
    { entries, entry: "./main.ts" },
    { entry: "./main.ts", defaultEntry: "main" },
    { entries, defaultEntry: "missing" },
    { entries, defaultEntry: "toString" },
    { entries, defaultEntry: null },
    { entries, mapInput: "./transform.ts" },
    { entries, output: { file: { type: "file", path: "test.txt" } } },
    { entries: { "bad-name": "./main.ts" } },
    { entries: { default: "./main.ts" } },
    { entries: { bad: { entry: "./main.ts", name: " " } } },
    { entries: { bad: { entry: "./main.ts", fromEntryInput: "./adapt.ts" } } },
  ])
    assert.equal(
      loomDeclarationSchema.safeParse({ ...base, ...fields }).success,
      false,
      JSON.stringify(fields),
    );
});

test("author declarations normalize defaults while preserving missing and empty inputs", () => {
  assert.deepEqual(loomDeclarationSchema.parse(declaration).output, {});
  assert.equal(loomDeclarationSchema.parse(declaration).usage, "standalone");
  assert.equal(
    loomDeclarationSchema.parse({ ...declaration, usage: "project" }).usage,
    "project",
  );
  assert.deepEqual(loomInputSchema.parse({}), {});
  assert.deepEqual(loomInputSchema.parse({ files: [] }), { files: [] });
  const compiled = unsealedLoomSchema.parse({
    ...declaration,
    package: { name: "report", version: "1.0.0" },
    entry: { module: "./src/main.js", export: "default", kind: "code" },
  });
  assert.equal(compiled.requireWorkDir, false);
  assert.equal(compiled.usage, "standalone");
  assert.deepEqual(compiled.resources, []);
  assert.deepEqual(compiled.skills, []);
  assert.equal(Object.hasOwn(compiled, "inputSchema"), false);
  assert.equal(
    loomDeclarationSchema.safeParse({ ...declaration, schemaVersion: "0.5" })
      .success,
    false,
  );
  assert.equal(
    loomDeclarationSchema.safeParse({ ...declaration, input: {} }).success,
    false,
  );
  assert.equal(
    loomDeclarationSchema.safeParse({
      ...declaration,
      fromEntryInput: "./adapt.ts",
    }).success,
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
      loomDeclarationSchema.safeParse({
        ...declaration,
        output: { report: { type: "file", path } },
      }).success,
      false,
      path,
    );
  }
  assert.equal(
    loomDeclarationSchema.safeParse({
      ...declaration,
      output: { summary: { type: "file", path: "a.txt" } },
    }).success,
    false,
  );
  assert.equal(
    loomDeclarationSchema.safeParse({ ...declaration, schemaVersion: 0.5 })
      .success,
    false,
  );
  assert.equal(
    loomDeclarationSchema.safeParse({
      ...declaration,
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
  const component = code({
    fn: async () => {
      throw new Error("Must not execute");
    },
  });
  const transform = () => {
    throw new Error("Must not map");
  };
  const input = { transform };
  const first = { name: "first", component, input };
  const start = workflow({
    inputSchema: loomInputSchema,
    outputSchema: z.null(),
  });
  const flow = start
    .step(first.name, component, { input: transform })
    .step("branch", component, {
      input,
      route: {
        select: transform,
        cases: { accept: "finish", stop: "[END_WORKFLOW]" },
      },
    })
    .step("finish", component, { input, output: transform })
    .build();
  assert.equal(flow.steps[0].input.transform, transform);
  assert.equal(flow.steps[2].output.transform, transform);
  assert.equal(workflowDefinitionSchema.safeParse(flow).success, true);
  for (const step of [
    first,
    { name: "retry", component, route: "first" },
    {
      name: "missing",
      component,
      route: { by: "status", cases: { go: "absent" } },
    },
    { name: "empty", component, route: { select: transform, cases: {} } },
    { name: "control", component, route: "[BREAK]" },
    { name: "fallback", component, next: null },
    { name: "legacy", component, when: () => true },
    { name: "_reserved_", component },
    { name: "async", component, input: async () => "x" },
  ])
    assert.equal(
      workflowDefinitionSchema.safeParse({ ...flow, steps: [first, step] })
        .success,
      false,
    );
  for (const name of ["X.y", "a/b", "a_b", "a-b", "a[b]", "17a", "a b", "审核"])
    assert.equal(
      workflowDefinitionSchema.safeParse(start.step(name, component).build())
        .success,
      false,
      name,
    );
});

test("Workflow schemas describe JSON without implicit changes or executable checks", () => {
  const unexpected = () => assert.fail("must not call author logic");
  let fieldReads = 0;
  const build = (inputSchema, outputSchema) =>
    workflow({ inputSchema, outputSchema }).map("echo", unexpected).build();
  for (const schema of [
    loomInputSchema,
    z.null(),
    z.literal("approved"),
    z.int().min(0),
    z.boolean(),
    z.string().min(1).max(20),
    z.array(z.string().length(2)).min(1),
    z.record(z.string(), z.array(z.number())),
    z.tuple([z.enum(["a", "b"]), z.string().regex(/\S/)]),
    z.union([
      z.strictObject({ foo: z.string().nullable().optional() }),
      z.null(),
    ]),
    outcomeSchema(),
    outcomeSchema(z.strictObject({ saved: z.boolean() })),
  ])
    assert.ok(
      readDefinition({ main: build(schema, schema) }, "main").ok,
      schema.type,
    );
  for (const schema of [
    undefined,
    z.void(),
    z.undefined(),
    z.any(),
    z.unknown(),
    z.json(),
    z.object({}),
    z.string().optional(),
    z.array(z.string().optional()),
    z.literal(undefined),
    z.coerce.number(),
    z.string().default(unexpected),
    z.string().catch(unexpected),
    z.string().pipe(z.string()),
    z.preprocess(unexpected, z.string()),
    z.lazy(unexpected),
    z.string().trim(),
    z.string().toUpperCase(),
    z.string().regex(/a/i),
    z.string().min(1, { when: unexpected }),
    z.number().max(5, { when: unexpected }),
    z.strictObject({
      get name() {
        fieldReads++;
        return z.string();
      },
    }),
    z.number().superRefine(unexpected),
    z.array(z.string().refine(unexpected)),
    z.strictObject({ n: z.string().transform(unexpected) }),
    z.string().meta({ type: "number" }),
  ]) {
    for (const field of ["inputSchema", "outputSchema"]) {
      const main = { ...build(z.string(), z.string()), [field]: schema };
      const result = readDefinition({ main }, "main");
      assert.equal(result.ok, false, schema?.type);
      assert.deepEqual(result.issues[0].path, ["main", field]);
    }
  }
  assert.equal(fieldReads, 0);
  const minimal = outcome({ summary: "Saved" });
  assert.ok(outcomeSchema().safeParse(minimal).success);
  assert.ok(!outcomeSchema(z.null()).safeParse(minimal).success);
  assert.ok(!outcomeSchema().safeParse({ ...minimal, data: null }).success);
  assert.ok(
    outcomeSchema(z.null()).safeParse({ ...minimal, data: null }).success,
  );
});

test("nested Workflow traversal preserves call sites, loop scopes and forward-only control", () => {
  const schema = z.number();
  const root = workflow({ inputSchema: schema, outputSchema: schema });
  const component = code({ fn: (n) => n });
  const child = root
    .step("check", component, {
      route: { by: "reason", cases: { review_failed: "[END_WORKFLOW]" } },
    })
    .build();
  const main = root
    .step("single", child)
    .forEach("docs", (f) => f.step("audit", child))
    .repeat("again", (f) => f.step("audit", child), {
      max: 1,
      until: () => true,
    })
    .build();
  assert.ok(readDefinition({ main }, "main").ok);
  const nodes = [...walkWorkflow(main.steps)];
  assert.deepEqual(
    nodes.map(({ path }) => formatStepPath(path)),
    [
      "single",
      "single.check",
      "docs",
      "docs.audit",
      "docs.audit.check",
      "again",
      "again.audit",
      "again.audit.check",
    ],
  );
  for (const { path, node } of nodes)
    assert.equal(workflowNodeAt(main.steps, path), node);
  const path = [{ ...nodes[4].path[0], index: 3 }, ...nodes[4].path.slice(1)];
  assert.equal(formatStepPath(path), "docs[3].audit.check");
  assert.equal(formatStepPath(path, "static"), "docs.audit.check");
  assert.equal(workflowNodeAt(main.steps, path), child.steps[0]);
  const cycle = root.step("self", child).build();
  cycle.steps[0].component = cycle;
  assert.match(
    readDefinition({ cycle }, "cycle").issues[0].message,
    /Recursive/,
  );
  const local = root.forEach("rows", (b) => b.step("rows", component)).build();
  assert.ok(readDefinition({ local }, "local").ok);
  for (const invalid of [
    root
      .step("a", component)
      .forEach("docs", (b) => b.step("a", component))
      .build(),
    root
      .forEach("docs", (b) => b.step("a", component, { route: "done" }))
      .step("done", component)
      .build(),
    root
      .step("a", component, { route: "inner" })
      .forEach("docs", (b) => b.step("inner", component))
      .build(),
    root
      .forEach("docs", (b) =>
        b.step(
          "child",
          root.step("first", component, { route: "[CONTINUE]" }).build(),
        ),
      )
      .build(),
    root.map("bad", async (n) => n).build(),
  ])
    assert.equal(readDefinition({ invalid }, "invalid").ok, false);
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
  const mapInput = () => assert.fail("adapted");
  const target = code({ fn: () => assert.fail("executed") });
  for (const wrapped of [entry({ inputSchema, mapInput, component: target })]) {
    const namespace = { default: wrapped };
    const definition = readDefinition(namespace, "default");
    assert.equal(definition.value, wrapped.component);
    assert.equal(definition.entry.inputSchema, inputSchema);
    assert.equal(readSchema(namespace, "default").value, inputSchema);
    assert.equal(readEntryTransform(namespace, "default").value, mapInput);
  }
  const flow = workflow({
    inputSchema: loomInputSchema,
    outputSchema: z.null(),
  })
    .step("hello", target)
    .build();
  const main = entry({ component: flow });
  assert.equal(readSchema({ main }, "main").value, loomInputSchema);
  for (const invalid of [
    entry({ exec: target }),
    entry({ component: target, inputDescription: {} }),
    entry({ component: target, fromEntryInput: mapInput }),
    entry({ component: target, toEntryOutput: mapInput }),
    entry({ component: target, mapInput: false }),
    entry({ component: target, inputSchema: false }),
    entry({ inputSchema: loomInputSchema, component: flow }),
    entry({ mapInput, component: flow }),
    entry({ mapOutput: mapInput, component: flow }),
    agent({ instructions: "Report", model: "unmanaged" }),
  ])
    assert.equal(readDefinition({ invalid }, "invalid").ok, false);
});

test("undefined question options are omitted", () => {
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
});
