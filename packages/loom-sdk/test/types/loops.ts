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
const numbers = { inputSchema: z.number(), outputSchema: z.number() };
workflow(numbers)
  .step("prepare", batches)
  .forEach(
    "rows",
    (flow) =>
      flow
        .step("OCR", increment, { label: "Prepare" })
        .step("prompt", prompt)
        .step("extract", model, { modelOptions: { reasoningEffort: "medium" } })
        .step("read", increment, {
          input: {
            transform: (data, step) =>
              data.count +
              step.loop.index +
              step.loop.input +
              step.loop.total +
              (step.steps.prepare?.length ?? 0),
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
workflow(numbers)
  .repeat("passes", (flow) => flow.step("add", increment), {
    max: 3,
    until: (n) => n > 1,
  })
  .step("end", increment)
  .build();
// @ts-expect-error A group requires an array
workflow(numbers).forEach("rows", (flow) => flow.step("add", increment));
workflow({ ...numbers, inputSchema: z.array(z.string()) }).forEach(
  "rows",
  (flow) =>
    // @ts-expect-error The first full Step receives a string item
    flow.step("add", increment),
);
workflow(numbers)
  .step("load", batches)
  // @ts-expect-error No asynchronous mapping
  .forEach("rows", (flow) => flow.step("add", increment), {
    map: async (n) => n,
  });
workflow(numbers)
  .step("load", batches)
  .forEach("rows", (flow) => flow.step("add", increment), {
    // @ts-expect-error A reducer always needs its initial value
    reduce: (a: number, n: number) => a + n,
  });
// @ts-expect-error Output must be compatible with the next round's input
workflow(numbers).repeat("passes", (flow) => flow.step("write", prompt), {
  max: 3,
  until: () => true,
});
// @ts-expect-error Explicit structured results are required for retries
agent({ instructions: "Check", resultRetries: 2 });
// @ts-expect-error Controls are reserved
workflow(numbers).step("[BREAK]", batches);
workflow(numbers)
  .repeat("first", (f) => f.step("add", increment), {
    max: 3,
    until: () => true,
  })
  .repeat("last", (f) => f.step("inc", increment), {
    max: 1,
    until: () => true,
  })
  .build();
workflow(numbers).repeat("rounds", (body) => body.step("advance", increment), {
  max: 1,
  until: () => false,
  // @ts-expect-error Only a named sibling can handle exhaustion.
  onLimit: "[END_WORKFLOW]",
});
workflow({
  inputSchema: z.array(z.number()),
  outputSchema: z.array(z.number()),
})
  .forEach("rows", (row) => row.step("rows", increment))
  .build();
workflow(numbers).repeat(
  "passes",
  (body) =>
    body.map("advance", (n, view) => {
      // @ts-expect-error The enclosing loop has no committed result yet.
      void view.steps.passes;
      return n + 1;
    }),
  { max: 3, until: (n) => n > 1 },
);

const matrix = z.array(z.array(z.number()));
workflow({ inputSchema: matrix, outputSchema: matrix })
  .forEach("pages", (page) =>
    page.forEach("rows", (row) =>
      row.repeat("passes", (pass) => pass.step("inc", increment), {
        max: 3,
        until: (n) => n >= 1,
      }),
    ),
  )
  .forEach("more", (page) =>
    page.forEach("rows", (row) => row.map("double", (n) => n * 2)),
  )
  .build();
workflow(numbers)
  .step("one", batches)
  .forEach("rows", (row) =>
    // @ts-expect-error Inner names cannot shadow visible ancestors.
    row.step("one", increment),
  );
workflow(numbers)
  .step("one", batches)
  // @ts-expect-error A visible outer result is not a sibling target.
  .forEach("rows", (row) => row.step("add", increment, { route: "one" }));
// @ts-expect-error The exhaustion route must go forward.
workflow(numbers)
  .step("before", increment)
  .repeat("rounds", (body) => body.step("advance", increment), {
    max: 1,
    until: () => false,
    onLimit: "before",
  })
  .build();
