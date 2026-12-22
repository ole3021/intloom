import { code, agent, workflow } from "../../src/index.ts";
import { z } from "zod";

const batches = code({ fn: () => [1, 2, 3] });
const increment = code({ fn: (n: number) => n + 1 });
const prompt = code({ fn: (n: number) => String(n) });
const model = agent({
  instructions: "Check",
  resultSchema: z.object({ count: z.number() }),
  resultRetries: 1,
});
workflow()
  .step("prepare", batches)
  .forEach(
    "rows",
    (flow) =>
      flow
        .step("OCR", increment, { label: "Prepare" })
        .step("prompt", prompt)
        .step("extract", model, { modelOptions: { reasoningEffort: "medium" } })
        .step("read", {
          exec: increment,
          input: {
            transform: ({ data }, step) =>
              data.count +
              step.loop.index +
              step.loop.input +
              step.loop.total +
              (step.steps.prepare?.data.length ?? 0),
          },
        }),
    {
      map: (n) => ({ n }),
      initial: 0,
      reduce: (sum, result) => sum + result.n,
    },
  )
  .step("sum", increment)
  .build();
workflow(z.number())
  .repeat("passes", (flow) => flow.step("add", increment), {
    max: 3,
    until: (n) => n > 1,
  })
  .step("end", increment)
  .build();
// @ts-expect-error A group requires an array
workflow(z.number()).forEach("rows", (flow) => flow.step("add", increment));
workflow(z.array(z.string())).forEach("rows", (flow) =>
  // @ts-expect-error The first full Step receives a string item
  flow.step("add", { exec: increment }),
);
workflow()
  .step("load", batches)
  // @ts-expect-error No asynchronous mapping
  .forEach("rows", (flow) => flow.step("add", increment), {
    map: async (n) => n,
  });
workflow()
  .step("load", batches)
  // @ts-expect-error A reducer always needs its initial value
  .forEach("rows", (flow) => flow.step("add", increment), {
    reduce: (a: number, n: number) => a + n,
  });
// @ts-expect-error Output must be compatible with the next round's input
workflow(z.number()).repeat("passes", (flow) => flow.step("write", prompt), {
  max: 3,
  until: () => true,
});
// @ts-expect-error Explicit structured results are required for retries
agent({ instructions: "Check", resultRetries: 2 });
// @ts-expect-error Controls are reserved
workflow().step("[BREAK]", batches);
workflow(z.number())
  .repeat("first", (f) => f.step("add", increment), {
    max: 3,
    until: () => true,
  })
  // @ts-expect-error A Workflow has at most one group
  .repeat("last", (f) => f.step("inc", increment), {
    max: 1,
    until: () => true,
  });
