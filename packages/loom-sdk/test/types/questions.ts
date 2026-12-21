import { agent, code, workflow } from "../../src/index.ts";
import { z } from "zod";

workflow()
  .step("name", {
    ask: { mode: "text", question: "Name?", schema: z.string().trim() },
  })
  .step("sign", {
    ask: (step) => ({
      mode: "confirm",
      question: `Use ${step.steps.name?.data.value.toUpperCase()}?`,
    }),
    output: { transform: (answer) => ({ data: !answer.value }) },
  })
  .step("done", { exec: code({ fn: ({ data }: { data: boolean }) => data }) })
  .build();
workflow().step("review", {
  ask: { mode: "text", question: "Review?", allowSkip: true },
  output: {
    transform: (answer) => ({
      data: answer.status === "skipped" ? "" : answer.value.toLowerCase(),
    }),
  },
});
agent({ instructions: "Ask for missing information.", ask: true });
// @ts-expect-error A Step has exactly one action.
workflow().step("both", {
  ask: { mode: "confirm", question: "OK?" },
  exec: code({ fn: () => true }),
});
// @ts-expect-error Dynamic questions must have serializable validation.
workflow().step("closure", {
  ask: () => ({ mode: "text", question: "Name?", schema: z.string() }),
});
// @ts-expect-error A text question cannot take a Boolean validator.
workflow().step("invalid", {
  ask: { mode: "text", question: "Name?", schema: z.boolean() },
});
