import {
  agent,
  code,
  entry,
  workflow,
  type CodeContext,
  type CodeDefinition,
  type InputDescription,
  type WorkflowDefinition,
  type AgentDefinition,
} from "../../src/index.ts";
import { z } from "../../src/zod.ts";
import type { CheckedEntry } from "../../src/framework.ts";

const numeric = code({ fn: (value: number) => value + 1 });
const text = code({ fn: (value: string) => value.trim() });
const report = agent({ instructions: "Report." });
const maybe = Math.random() ? numeric : text;
// @ts-expect-error The adapter must work for either implementation.
entry({ exec: maybe, fromEntryInput: () => "12.30" });
// @ts-expect-error The mapper could send a string to the numeric implementation.
workflow().step("format", { exec: maybe, input: { transform: () => "12.30" } });
workflow().step("format", {
  exec: maybe,
  // @ts-expect-error The awaited mapper result must satisfy both receivers.
  input: { transform: async () => "12.30" },
});
workflow().step("either", {
  exec: code({ fn: (v: number | string) => String(v) }),
  input: { transform: () => 42 },
});
const mixed = {
  exec: Math.random() ? report : text,
  modelOptions: { reasoningEffort: "low" },
} as const;
// @ts-expect-error A Code candidate cannot consume model options.
workflow().step("mixed", mixed);
// @ts-expect-error Unknown boundary keys should point to the author declaration.
workflow().step("wrong", { exec: numeric, input: { tranform: () => 3 } });
// @ts-expect-error Misspelled schema.
code({ fn: () => 1, outputShema: z.number() });
// @ts-expect-error Misspelled adapter.
entry({ exec: report, fromEntryInputs: () => "hello" });
const start = workflow().step("first", { exec: code({ fn: () => 1 }) });
start.step("extra", {
  exec: code({ fn: () => 1 }),
  // @ts-expect-error Extra fields would fail at Step commit.
  output: { transform: (value) => ({ data: value, extra: true }) },
});
start.step("void", {
  exec: code({ fn: () => 1 }),
  // @ts-expect-error An explicit mapping cannot silently forget its result.
  output: { transform: async () => {} },
});
start.step("empty", {
  exec: code({ fn() {} }),
  output: { transform: () => undefined },
});
const optional = z.string().optional();
const maybeText = code({ fn: () => (Math.random() ? "ok" : undefined) });
workflow().step("optional", { exec: maybeText, output: { schema: optional } });
// @ts-expect-error Agent outputs must always be JSON values.
workflow().step("optional", { exec: report, output: { schema: optional } });
const wide: CodeDefinition<string, string> = text;
// @ts-expect-error The annotation hides the default schemas.
workflow().step("indeterminate", { exec: wide });
const hidden: WorkflowDefinition = workflow()
  .step("first", { exec: numeric })
  .build();
// @ts-expect-error The widened type has lost the first input boundary.
const invalid: CheckedEntry<typeof hidden> = hidden;
void invalid;
const schemaUnknown: WorkflowDefinition<number, number> = workflow(z.number())
  .step("count", { exec: numeric })
  .build();
entry({
  // @ts-expect-error An adapter cannot recover the erased schema.
  exec: schemaUnknown,
  inputSchema: z.number(),
  fromEntryInput: () => 1,
});
const needsNumber = workflow<number>().step("count", { exec: numeric }).build();
entry({
  // @ts-expect-error Step views require the parsed public number, even with a valid adapter.
  exec: needsNumber,
  inputSchema: z.string(),
  fromEntryInput: (text) => text.length,
});

const schema = z.object({
  prompt: z.string(),
  language: z.string().optional(),
  count: z.string().transform(Number),
  mode: z.enum(["brief", "full"]),
});
const inputDescription = {
  fields: {
    prompt: { control: "multiline" },
    count: { placeholder: "2" },
    mode: { enumLabels: { brief: "Summary" } },
  },
} satisfies InputDescription<typeof schema>;
const badHint = {
  // @ts-expect-error A parsed number is a string at the public input boundary.
  fields: { count: { control: "number" } },
} satisfies InputDescription<typeof schema>;
void badHint;
entry({
  exec: report,
  inputSchema: schema,
  inputDescription,
  fromEntryInput: ({ prompt }) => prompt,
  toEntryOutput: (value, input) => ({
    data: value.trim(),
    error: input.count.toFixed(),
    next: input.language ?? "",
  }),
});
entry({
  exec: code({ fn: () => 1, outputSchema: z.number().transform(String) }),
  toEntryOutput: async (value) => value.trim(),
});
// @ts-expect-error Extra Agent fields need an adapter.
entry({ exec: report, inputSchema: schema });
// @ts-expect-error An adapter cannot forward extra Agent fields either.
entry({ exec: report, inputSchema: schema, fromEntryInput: (input) => input });
workflow(schema).step("report", {
  // @ts-expect-error A Step must select just prompt and instructions.
  exec: report,
  input: { transform: (_, step) => step.input },
});
// @ts-expect-error A schema cannot supply extra Agent fields.
workflow(schema).step("report", { exec: report, input: { schema } });
const firstAgent = workflow(schema).step("report", { exec: report }).build();
// @ts-expect-error Public fields would reach the first Agent unchanged.
const badWorkflow: CheckedEntry<typeof firstAgent> = firstAgent;
void badWorkflow;
// @ts-expect-error The first Agent also receives the adapter's extra keys.
entry({ exec: firstAgent, fromEntryInput: (input) => input });
entry({ exec: firstAgent, fromEntryInput: ({ prompt }) => ({ prompt }) });
const settings = { exec: start.build(), toEntryOutput: () => 1 };
// @ts-expect-error A Workflow uses its terminal Step.
entry(settings);
// @ts-expect-error Public results must be JSON.
entry({ exec: report, toEntryOutput: () => new Date() });
const tool = code({ name: "read", description: "Read", fn: () => 42 });
agent({
  instructions: "Read.",
  tools: [tool],
}) satisfies AgentDefinition<string>;
// @ts-expect-error A single explicit generic prevents tool inference.
agent<string>({ instructions: "Read.", tools: [tool] });

declare const ctx: CodeContext;
interface Draft {
  title: string;
}
declare const draft: Draft;
await ctx.storage.set("draft", { contents: [draft] });
await ctx.storage.set("files", await ctx.fs.list({ path: ctx.workDir }));
// @ts-expect-error Dates require explicit serialization.
await ctx.storage.set("draft", { date: new Date() });
// @ts-expect-error A required undefined field cannot be persisted.
await ctx.storage.set("draft", { title: undefined });
const question = { mode: "text", question: "Text?" } as const;
await ctx.user.ask({
  ...question,
  schema: z.coerce.number().transform(String),
});
await ctx.user.ask({ ...question, schema: z.literal("OK") });
// @ts-expect-error A text answer has to reach the transform.
await ctx.user.ask({ ...question, schema: z.number().transform(String) });
const one = {
  mode: "single",
  question: "OK?",
  options: [{ value: "yes", label: "Yes" }],
} as const;
const option = z.object({ kind: z.literal("option"), value: z.literal("yes") });
await ctx.user.ask({ ...one, schema: option });
await ctx.user.ask({ ...one, mode: "multiple", schema: z.tuple([option]) });
// @ts-expect-error A selection never contains this required extra input.
await ctx.user.ask({
  ...one,
  schema: option
    .extend({ extra: z.string() })
    .transform(() => ({ kind: "option" as const, value: "yes" })),
});
// @ts-expect-error Each tuple item must accept a selection.
await ctx.user.ask({
  ...one,
  mode: "multiple",
  schema: z.tuple([option, z.string()]).transform(([item]) => [item]),
});
