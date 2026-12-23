import {
  agent,
  ask,
  code,
  workflow,
  loomInputSchema,
} from "../../src/index.ts";
import { z } from "../../src/zod.ts";

const start = workflow({
  inputSchema: loomInputSchema,
  outputSchema: z.boolean(),
});
start.step(
  "list",
  code({ fn: (_, context) => context.fs.list({ path: context.workDir }) }),
);
start
  .step(
    "name",
    ask({ mode: "text", question: "Name?", schema: z.string().trim() }),
  )
  .step(
    "sign",
    ask((step) => ({
      mode: "confirm",
      question: `Use ${step.steps.name?.value.toUpperCase()}?`,
    })),
    { output: (answer) => !answer.value },
  )
  .step("done", code({ fn: (result: boolean) => result }))
  .build();
start.step(
  "review",
  ask({ mode: "text", question: "Review?", allowSkip: true }),
  {
    output: (answer) =>
      answer.status === "skipped" ? "" : answer.value.toLowerCase(),
  },
);
agent({ instructions: "Ask for missing information.", ask: true });
const question = ask({ mode: "confirm", question: "OK?" });
// @ts-expect-error A Step has exactly one action.
start.step("both", { ask: question, component: code({ fn: () => true }) });
// @ts-expect-error A question has no component input.
start.step("ask", question, { input: () => 1 });
// @ts-expect-error A question uses its own answer schema.
start.step("ask", question, {
  output: { schema: z.boolean(), transform: () => ({}) },
});
// @ts-expect-error Dynamic questions must have serializable validation.
ask(() => ({ mode: "text", question: "Name?", schema: z.string() }));
// @ts-expect-error A text question cannot take a Boolean validator.
ask({ mode: "text", question: "Name?", schema: z.boolean() });
