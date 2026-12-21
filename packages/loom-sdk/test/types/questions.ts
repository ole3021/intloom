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
workflow().step("both", {
  // @ts-expect-error A Step has exactly one action.
  ask: { mode: "confirm", question: "OK?" },
  exec: code({ fn: () => true }),
});
workflow().step("closure", {
  // @ts-expect-error Dynamic questions must have serializable validation.
  ask: () => ({ mode: "text", question: "Name?", schema: z.string() }),
});
workflow().step("invalid", {
  // @ts-expect-error A text question cannot take a Boolean validator.
  ask: { mode: "text", question: "Name?", schema: z.boolean() },
});
