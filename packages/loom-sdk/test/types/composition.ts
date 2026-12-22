import {
  agent,
  code,
  entry,
  workflow,
  type CodeContext,
  type CodeDefinition,
  type InputHints,
  type AgentDefinition,
} from "../../src/index.ts";
import { z } from "../../src/zod.ts";

const numeric = code({ fn: (value: number) => value + 1 });
const text = code({ fn: (value: string) => value.trim() });
const report = agent({ instructions: "Report." });
const maybe = Math.random() ? numeric : text;
const numericFlow = workflow({
  inputSchema: z.number(),
  outputSchema: z.number(),
});
// @ts-expect-error The adapter must work for either implementation.
entry({ component: maybe, mapInput: () => "12.30" });
// @ts-expect-error The mapper could send a string to the numeric implementation.
numericFlow.step("format", maybe, { input: { transform: () => "12.30" } });
numericFlow.step("format", maybe, {
  // @ts-expect-error The awaited mapper result must satisfy both receivers.
  input: { transform: async () => "12.30" },
});
numericFlow.step("either", code({ fn: (v: number | string) => String(v) }), {
  input: { transform: () => 42 },
});
const mixed = {
  component: Math.random() ? report : text,
  modelOptions: { reasoningEffort: "low" },
} as const;
const mixedOptions = {
  input: (value: number) => String(value),
  modelOptions: mixed.modelOptions,
};
// @ts-expect-error A Code candidate cannot consume model options.
numericFlow.step("mixed", mixed.component, mixedOptions);
// @ts-expect-error Unknown boundary keys should point to the author declaration.
numericFlow.step("wrong", numeric, { input: { tranform: () => 3 } });
// @ts-expect-error Misspelled schema.
code({ fn: () => 1, outputShema: z.number() });
// @ts-expect-error Misspelled adapter.
entry({ component: report, mapInputs: () => "hello" });
// @ts-expect-error Earlier 0.8 drafts used exec for the entry component.
entry({ exec: report });
const start = numericFlow.step("first", code({ fn: () => 1 }));
start.step("extra", numeric, {
  output: (value) => ({ data: value, error: true, next: "plain data" }),
});
start.step("void", numeric, {
  // @ts-expect-error An explicit mapping cannot silently forget its result.
  output: { transform: async () => {} },
});
// @ts-expect-error A component cannot return void inside a Workflow.
start.step("empty", code({ fn() {} }));
// @ts-expect-error The output callback must return a value.
start.step("empty", numeric, { output: () => undefined });
const optional = z.string().optional();
const maybeText = code({ fn: () => (Math.random() ? "ok" : undefined) });
// @ts-expect-error All success paths must return JSON.
numericFlow.step("optional", maybeText, { output: { schema: optional } });
// @ts-expect-error Agent outputs must always be JSON values.
numericFlow.step("optional", report, {
  input: String,
  output: { schema: optional },
});
const wide: CodeDefinition<string, string> = text;
// @ts-expect-error The annotation hides the default schemas.
numericFlow.step("indeterminate", wide, { input: String });
const needsNumber = numericFlow.step("count", numeric).build();
// @ts-expect-error Workflow contracts cannot be overridden.
entry({ component: needsNumber, inputSchema: z.string(), mapInput: () => 1 });

const schema = z.object({
  prompt: z.string(),
  language: z.string().optional(),
  count: z.string().transform(Number),
  mode: z.enum(["brief", "full"]),
});
const inputHints = {
  fields: {
    prompt: { control: "multiline" },
    count: { placeholder: "2" },
    mode: { enumLabels: { brief: "Summary" } },
  },
} satisfies InputHints<typeof schema>;
const badHint = {
  // @ts-expect-error A parsed number is a string at the public input boundary.
  fields: { count: { control: "number" } },
} satisfies InputHints<typeof schema>;
void badHint;
entry({
  component: report,
  inputSchema: schema,
  inputHints,
  mapInput: ({ prompt }) => prompt,
  mapOutput: (value, input) => ({
    data: value.trim(),
    error: input.count.toFixed(),
    next: input.language ?? "",
  }),
});
entry({
  component: code({ fn: () => 1, outputSchema: z.number().transform(String) }),
  mapOutput: async (value) => value.trim(),
});
// @ts-expect-error Extra Agent fields need an adapter.
entry({ component: report, inputSchema: schema });
// @ts-expect-error An adapter cannot forward extra Agent fields either.
entry({ component: report, inputSchema: schema, mapInput: (input) => input });
const request = workflow({
  inputSchema: z.strictObject({ prompt: z.string(), extra: z.string() }),
  outputSchema: z.string(),
});
// @ts-expect-error A Step must select just prompt and instructions.
request.step("report", report, {
  input: { transform: (_, step) => step.input },
});
// @ts-expect-error A schema cannot supply extra Agent fields.
request.step("report", report, { input: { schema } });
// @ts-expect-error Public fields would reach the first Agent unchanged.
request.step("report", report);
const firstAgent = request
  .step("report", report, { input: ({ prompt }) => ({ prompt }) })
  .build();
entry({
  component: firstAgent,
  inputHints: { fields: { prompt: { control: "multiline" } } },
});
// @ts-expect-error A Workflow already owns its input boundary.
entry({ component: firstAgent, mapInput: () => "ignored" });
const settings = { component: start.build(), mapOutput: () => 1 };
// @ts-expect-error A Workflow uses its terminal Step.
entry(settings);
// @ts-expect-error Public results must be JSON.
entry({ component: report, mapOutput: () => new Date() });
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
