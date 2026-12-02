import { z } from "zod";
import { code, agent, workflow, type CodeContext } from "../../src/index.ts";
import type {
  ExecInput,
  ExecOutput,
  CheckedEntry,
} from "../../src/framework.ts";
const reviewer = agent({
  instructions: async (context) => `${context.mode}: ${context.prompt}`,
  resultSchema: z.object({ passed: z.boolean(), text: z.string() }),
});
const writer = agent({ instructions: "Write a report." });
// @ts-expect-error A Workflow must have at least one Step.
workflow().build();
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
  instructions: "Optional fields.",
  resultSchema: z.object({ note: z.string().optional() }),
});

const flow = workflow()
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
    input: {
      transform: (_, { steps }) => {
        // @ts-expect-error Only earlier steps are visible.
        steps.save;
        // @ts-expect-error Branches can skip a previous step.
        steps.review.data;
        return steps.review?.data.text ?? "";
      },
    },
  })
  .step("save", {
    exec: writer,
    input: {
      transform: (_, { steps }) =>
        steps.revise?.data ?? steps.write?.data ?? "",
    },
  })
  .build();
workflow()
  .step("write", {
    exec: writer,
    // @ts-expect-error A Step input mapping must return a valid Agent input.
    input: { transform: () => 123 },
  })
  .build();
workflow(z.object({ values: z.array(z.string()) }))
  .step("start", {
    exec: code({ fn: (input: { values: string[] }) => input.values.length }),
  })
  .step("write", {
    exec: writer,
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
workflow()
  .step("ready", { exec: code({ fn: () => true }) })
  .build();
workflow()
  .step("date", {
    // @ts-expect-error Raw results must cross the JSON boundary before a Step transform.
    exec: rawDate,
  })
  .build();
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
void converted;
const checked: CheckedEntry<typeof extract, { source: string }> = extract;
void [entry, nonJsonEntry, invalidInput, checked];

export async function checkContext(context: CodeContext) {
  const runtime: CodeContext["runtime"] = context.runtime;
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

workflow()
  .step("measure", {
    exec: writer,
    output: { transform: async (value) => ({ data: value.length }) },
  })
  .step("report", {
    exec: writer,
    input: {
      transform: (_, { steps }) => steps.measure?.data.toFixed() ?? "",
    },
  })
  .build();
