import { z } from "zod";
import { code, agent, workflow, type CodeContext } from "../../src/index.ts";
import {
  type AskInput,
  type CheckedEntry,
  type ExecInput,
  type ExecOutput,
  describeQuestion,
} from "../../src/framework.ts";

const question = describeQuestion({
  mode: "single",
  question: "Choose a name",
  options: [{ label: "Ada", value: "ada" }],
  schema: { type: "object" },
}) satisfies AskInput;
if (question.mode === "single") {
  const label: string | undefined = question.options[0]?.label;
  void label;
}
// @ts-expect-error New question descriptions exclude the answer validator.
question.schema;

const reviewSchema = z.strictObject({ passed: z.boolean(), text: z.string() });
const reviewer = agent({
  modelPurpose: "reasoning",
  modelOptions: { reasoningEffort: "medium" },
  instructions: async (context) => `${context.mode}: ${context.prompt}`,
  resultSchema: reviewSchema,
});
const writer = agent({ instructions: "Write a report." });
const text = { inputSchema: z.string(), outputSchema: z.string() };
workflow({ ...text, outputSchema: reviewSchema })
  .step("draft", writer)
  .step("review", reviewer, {
    modelOptions: { reasoningEffort: "high" },
    input: { transform: (data) => data },
  })
  .build();
// @ts-expect-error Code cannot suggest reasoning effort.
code({ fn: () => "report", modelOptions: { reasoningEffort: "high" } });
const save = code({ fn: () => "report" });
const modelOptions = { reasoningEffort: "high" } as const;
// @ts-expect-error Code Steps cannot suggest reasoning effort.
workflow(text).step("save", save, { modelOptions });
workflow(text).step("review", reviewer, {
  // @ts-expect-error A Step has the same portable levels as an Agent.
  modelOptions: { reasoningEffort: "none" },
});
agent({
  instructions: "Write.",
  // @ts-expect-error The user chooses provider-specific effort levels.
  modelOptions: { reasoningEffort: "xhigh" },
});
agent({
  instructions({ prompt }) {
    // @ts-expect-error Kernel does not bind the Agent as the receiver.
    return new WeakMap<object, string>().get(this) ?? prompt;
  },
});
agent({
  // @ts-expect-error A callback requiring its own receiver must be bound by its author.
  instructions(this: { rule: string }) {
    return this.rule;
  },
});
const textWriter = agent<string>({ instructions: "Write arbitrary text." });
const textResult: ExecOutput<typeof textWriter> = "Any final text";
void textResult;
// @ts-expect-error A structured result type requires a result schema.
agent<{ count: number }>({ instructions: "Count." });
// @ts-expect-error Without a result schema, the final text is not a fixed literal.
agent<"ready">({ instructions: "Say ready." });
agent<{ count: number }>({
  instructions: "Count.",
  resultSchema: z.object({ count: z.number() }),
});
// @ts-expect-error A Workflow must have at least one Step.
workflow(text).build();
const extract = code({
  name: "extract",
  fn: (input: { source: string }) => ({ text: input.source }),
  inputSchema: z.object({ source: z.string() }),
  description: "Extract text.",
});

agent({
  instructions: "Delegate work.",
  tools: [
    extract,
    code({ name: "ready", description: "Check readiness.", fn: () => true }),
  ],
});
agent({
  instructions: "Review.",
  tools: [
    // @ts-expect-error A Loom Agent cannot delegate to another Agent tool.
    reviewer,
  ],
});
agent({
  instructions: "Read.",
  tools: [
    // @ts-expect-error Agent tools are Code objects, not string references.
    "fs.read",
  ],
});
agent({
  instructions: "Check.",
  tools: [
    // @ts-expect-error A Code exposed as a tool needs a description.
    code({ name: "no_description", fn: () => true }),
  ],
});
agent({
  instructions: "Check.",
  tools: [
    // @ts-expect-error A schema-less tool must accept the empty object.
    code({
      name: "missing_schema",
      description: "Required input.",
      fn: (input: { text: string }) => input.text,
    }),
  ],
});
// @ts-expect-error Structured Agent results must be JSON data.
agent({ instructions: "Date.", resultSchema: z.date() });
agent({
  instructions: "A JSON branch cannot make a native Date valid.",
  // @ts-expect-error Every structured-result union member must be JSON data.
  resultSchema: z.union([z.string(), z.date()]),
});
agent({
  instructions: "Structured results cannot be absent.",
  // @ts-expect-error A top-level undefined result is not JSON data.
  resultSchema: z.string().optional(),
});
const voidResultSchema = z.string().transform(() => {});
// @ts-expect-error A result schema cannot transform a JSON reply to void.
agent({ instructions: "Void.", resultSchema: voidResultSchema });
agent({
  instructions: "Optional fields.",
  resultSchema: z.object({ note: z.string().optional() }),
});
const branched = agent({
  instructions: "Return a JSON branch.",
  resultSchema: z.discriminatedUnion("status", [
    z.object({ status: z.literal("ready"), value: z.string().nullable() }),
    z.object({ status: z.literal("pending"), reason: z.string().optional() }),
  ]),
});
const branch: ExecOutput<typeof branched> = { status: "ready", value: null };
const defaulted = agent({
  instructions: "Use a default field value.",
  resultSchema: z.object({ count: z.number().default(0) }),
});
const counted: ExecOutput<typeof defaulted> = { count: 1 };
const transformed = agent({
  instructions: "Return a numeric string.",
  resultSchema: z.string().transform(Number),
});
const number: ExecOutput<typeof transformed> = 42;
void [branch, counted, number];

const flow = workflow(text)
  .step("write", writer)
  .step("review", reviewer, {
    input: { transform: (_, { steps }) => steps.write ?? "" },
    route: {
      by: "passed",
      cases: { true: "save", false: "revise" },
    },
  })
  .step("revise", writer, {
    input: {
      transform: (_, { steps }) => {
        // @ts-expect-error Only earlier steps are visible.
        steps.save;
        // @ts-expect-error Branches can skip a previous step.
        steps.review.text;
        return steps.review?.text ?? "";
      },
    },
  })
  .step("save", writer, {
    input: (_, { steps }) => steps.revise ?? steps.write ?? "",
  })
  .build();
workflow(text).step("write", writer, {
  // @ts-expect-error A Step input mapping must return a valid Agent input.
  input: { transform: () => 123 },
});
workflow({
  ...text,
  inputSchema: z.strictObject({ values: z.array(z.string()) }),
})
  .step(
    "start",
    code({ fn: (input: { values: string[] }) => input.values.length }),
  )
  .step("write", writer, {
    input: {
      transform: (_, { input }) => {
        // @ts-expect-error Workflow views are deeply readonly.
        input.values.push("mutation");
        return input.values.join(",");
      },
    },
  })
  .build();
export const main = code({
  fn: async (input, context) => {
    await context.fs.write({
      path: "summary.md",
      content: input.prompt ?? "Hello",
    });
    return context.kernel.version;
  },
  outputSchema: z.string(),
});

const entry: CheckedEntry<typeof main> = main;
const rawDate = code({ fn: () => new Date() });
workflow({ ...text, outputSchema: z.boolean() })
  .step("ready", code({ fn: () => true }))
  .build();
// @ts-expect-error Raw results must cross the JSON boundary before a Step transform.
workflow(text).step("date", rawDate);
// @ts-expect-error No native Date can leave Exec, even before output validation.
const nonJsonEntry: CheckedEntry<typeof rawDate> = rawDate;
// @ts-expect-error The public schema's parsed input must be accepted by fn.
const invalidInput: CheckedEntry<typeof extract, { source: number }> = extract;
// @ts-expect-error The output schema has to accept the raw result.
code({ fn: () => 123, outputSchema: z.string() });
const converted = code({
  inputSchema: z.string().transform(Number),
  outputSchema: z.string().transform(Number),
  fn: (value) => value.toFixed(2),
});
workflow(text).step("format", converted, {
  input: { schema: z.string().transform(Number), transform: () => "42" },
});
// @ts-expect-error The Step's parsed input must be accepted by the Code function.
workflow(text).step("format", converted, {
  input: { schema: z.string() },
});
const numeric = { ...text, inputSchema: z.number() };
workflow(numeric).step("write", writer, {
  input: { schema: z.number().transform(String) },
});
// @ts-expect-error Both possible targets must accept the parsed input.
workflow(numeric).step("choose", Math.random() < 0.5 ? converted : writer, {
  input: { schema: z.number() },
});
const checked: CheckedEntry<typeof extract, { source: string }> = extract;
void [entry, nonJsonEntry, invalidInput, checked];

export async function checkContext(context: CodeContext) {
  const runtime: CodeContext["runtime"] = context.runtime;
  const search = await context.web.search({
    query: "city museum",
    domains: ["example.org"] as const,
  });
  if (search.status === "ok" && search.results[0]) {
    const read = await context.web.read({
      url: search.results[0].url,
      maxChars: 1000,
    });
    if (read.status === "ok") {
      const text: string = read.text;
      void text;
    }
  }
  // @ts-expect-error The host owns credentials.
  await context.web.search({ query: "city museum", apiKey: "key" });
  // @ts-expect-error An unsuccessful lookup has no page content.
  (await context.web.read({ url: "https://example.org" })).text;
  await context.fs.write({
    path: "draft.md",
    content: "",
    deliver: true,
    overwrite: undefined,
  });
  // @ts-expect-error Delivery is an option on write.
  await context.fs.save({ path: "draft.md", content: "" });
  // @ts-expect-error Describe a file in the business outcome.
  await context.fs.write({ path: "draft.md", content: "", description: "" });
  await context.fs.stat({ path: "draft.md", followSymlinks: undefined });
  await context.fs.remove({ path: "draft.md", recursive: undefined });
  await context.fs.mkdtemp({ directory: ".", prefix: undefined });
  await context.process.run({
    command: "node",
    args: [],
    cwd: ".",
    timeoutMs: undefined,
  });
  // @ts-expect-error Runtime information fields are readonly.
  context.runtime.locale = "en-US";
  // @ts-expect-error The runtime information reference is readonly.
  context.runtime = runtime;
  // @ts-expect-error Plain Code does not schedule another execution.
  context.exec;
  // @ts-expect-error Authors throw ordinary errors.
  context.reject;
  // @ts-expect-error Source binding is not conveyed by a scope flag.
  context.scope;
  const answer = await context.user.ask({
    question: "Name?",
    mode: "text",
    schema: z.string().trim().min(1),
  });
  const name: string = answer.value;
  const skip = await context.user.ask({
    question: "Name?",
    mode: "text",
    allowSkip: true,
  });
  if (skip.status === "answered") {
    const value: string = skip.value;
    void value;
  }
  // @ts-expect-error Skip feedback has no answer value until narrowed.
  skip.value;
  const optional = await context.user.ask({
    question: "Agree?",
    mode: "confirm",
    allowSkip: Boolean(name),
  });
  if (optional.status === "answered") {
    const value: boolean = optional.value;
    void value;
  }
  // @ts-expect-error A text answer schema must preserve a text result.
  await context.user.ask({
    question: "Name?",
    mode: "text",
    schema: z.string().transform(Number),
  });
  // @ts-expect-error Selection options belong to choice modes.
  await context.user.ask({ question: "Agree?", mode: "confirm", options: [] });
  // @ts-expect-error Question content is required plain text.
  await context.user.ask({ mode: "text", content: "Markdown" });
  const mode: "run" = context.mode;
  const path: string = context.workDir;
  const attempt: string = context.executionId;
  const step: string | undefined = context.stepName;
  void [mode, path, attempt, step];
  // @ts-expect-error A Run only carries its own execution identity.
  context.patchId;
  return `${runtime.nodeVersion}: ${context.loom.version}`;
}

const input: ExecInput<typeof extract> = { source: "text" };
const output: ExecOutput<typeof reviewer> = {
  passed: true,
  text: input.source,
};
void [output, flow];

workflow(text)
  .step("measure", writer, {
    output: { transform: async (value) => value.length },
  })
  .step("report", writer, {
    input: {
      transform: (_, { steps }) => steps.measure?.toFixed() ?? "",
    },
  })
  .build();
