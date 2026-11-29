import { z } from "zod";
import {
  agent,
  type CodeContext,
  type ExecInput,
  type ExecOutput,
  type CodeDefinition,
  type CheckedEntry,
  workflow,
} from "../../src/index.ts";

const reviewer = agent({
  instructions: async (context) => `${context.mode}: ${context.prompt}`,
  resultSchema: z.object({ passed: z.boolean(), text: z.string() }),
});
const writer = agent({ instructions: "Write a report." });
const adaptedAgent = agent({
  instructions: "Plan a visit.",
  inputTrans: (input: { readonly city: string }) => ({ prompt: input.city }),
});
const checkedAgent: CheckedEntry<typeof adaptedAgent, { city: string }> =
  adaptedAgent;
// @ts-expect-error The public schema has to supply the Agent adapter's input.
const invalidAgent: CheckedEntry<typeof adaptedAgent, { city: number }> =
  adaptedAgent;
void [checkedAgent, invalidAgent];
const extract = {
  name: "extract",
  fn: (input: { source: string }) => ({ text: input.source }),
  inputSchema: z.object({ source: z.string() }),
  description: "Extract text.",
};

agent({
  instructions: "Delegate work.",
  tools: [
    extract,
    { name: "ready", description: "Check readiness.", fn: () => true },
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
    { name: "no_description", fn: () => true },
  ],
});
agent({
  instructions: "Check.",
  tools: [
    // @ts-expect-error A schema-less tool must accept the empty object.
    {
      name: "missing_schema",
      description: "Required input.",
      fn: (input: { text: string }) => input.text,
    },
  ],
});
// @ts-expect-error Structured Agent results must be JSON data.
agent({ instructions: "Date.", resultSchema: z.date() });
agent({
  instructions: "Optional fields.",
  resultSchema: z.object({ note: z.string().optional() }),
});

const flow = workflow<string>()
  .step("write", { exec: writer })
  .step("review", {
    exec: reviewer,
    input: { transform: (_, { steps }) => steps.write?.data ?? "" },
    output: {
      transform: (result) => ({
        data: result,
        ...(result.passed ? { next: "save" } : {}),
      }),
    },
    next: { save: "save" },
  })
  .step("revise", {
    exec: writer,
    input: { transform: (_, { steps }) => steps.review?.data.text ?? "" },
  })
  .step("save", {
    exec: writer,
    input: {
      transform: (_, { steps }) =>
        steps.revise?.data ?? steps.write?.data ?? "",
    },
  })
  .build();

workflow<string>()
  .step("optional", {
    exec: writer,
    output: { transform: (value) => ({ data: value, next: "skip" }) },
    next: { skip: "end" },
  })
  .step("next", {
    exec: writer,
    // @ts-expect-error An unavailable Step result cannot be assumed to provide a prompt.
    input: { transform: (_, { steps }) => steps.optional?.data },
  });

workflow<string>().step("write", {
  exec: writer,
  // @ts-expect-error A Step input mapping must return the execution input.
  input: { transform: () => 123 },
});

workflow<{ values: string[] }>().step("write", {
  exec: writer,
  input: {
    transform: (_, { input }) => {
      // @ts-expect-error Workflow views are deeply readonly.
      input.values.push("mutation");
      return input.values.join(",");
    },
  },
});

export const main = {
  fn: async (input, context) => {
    await context.fs.write({
      path: "summary.md",
      content: input.prompt ?? "Hello",
    });
    return context.kernel.version;
  },
  outputSchema: z.string(),
} satisfies CodeDefinition<import("../../src/index.ts").LoomInput, string>;

const entry: CheckedEntry<typeof main> = main;
const rawDate = { fn: () => new Date() };
// @ts-expect-error No native Date can leave Exec, even before output validation.
const nonJsonEntry: CheckedEntry<typeof rawDate> = rawDate;
// @ts-expect-error The public schema's parsed input must be accepted by fn.
const invalidInput: CheckedEntry<typeof extract, { source: number }> = extract;
const badResult = { fn: () => 123, outputSchema: z.string() };
// @ts-expect-error The output schema has to accept the raw result.
const invalidOutput: CheckedEntry<typeof badResult> = badResult;
const checked: CheckedEntry<typeof extract, { source: string }> = extract;
void [entry, nonJsonEntry, invalidInput, invalidOutput, checked];

export async function checkContext(context: CodeContext) {
  const runtime: import("../../src/index.ts").ExecutionRuntimeInfo =
    context.runtime;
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
  if (context.mode === "chat") {
    // @ts-expect-error Chat does not have Run directories.
    context.workDir;
  } else {
    const path: string = context.workDir;
    if (context.mode === "patch") {
      const patch: `PCH-${string}` = context.patchId;
      void patch;
    }
    void path;
  }
  return `${runtime.nodeVersion}: ${context.loom.version}`;
}

const input: ExecInput<typeof extract> = { source: "text" };
const output: ExecOutput<typeof reviewer> = {
  passed: true,
  text: input.source,
};
void [output, flow];
