# Implementing Rules with Code {#code}

Use Code for rules you can state precisely and test repeatedly. A function receives prepared input and an execution context and returns a business value directly. It can run on its own or as a Workflow step.

## Start with a Testable Rule {#rule}

Our hypothetical editorial review Loom needs to check survey percentages. Validate that the number who agreed doesn't exceed the sample size, then do the calculation in an ordinary function. Here's a complete `main.ts` for a separate Loom:

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const counts = z.strictObject({
  agreed: z.int().nonnegative(),
  total: z.int().positive(),
}).refine(({ agreed, total }) => agreed <= total, {
  error: "The count cannot exceed the sample size.",
  path: ["agreed"],
});

function percentage(agreed: number, total: number) {
  return (agreed / total) * 100;
}

const calculate = code({
  inputSchema: counts,
  outputSchema: z.number().min(0).max(100),
  fn({ agreed, total }) {
    return percentage(agreed, total);
  },
});

export default entry({ inputSchema: counts, component: calculate });
```

After building, run with `--input '{"agreed":8,"total":10}'` to get the number `80`. Try a total of `0` or an agreed count of `11` as well. The calculation establishes the ratio. Whether the sample represents all users is a separate judgment.

## Where Does Each Check Belong? {#boundaries}

`entry` selects `counts` as its public input. `calculate` also declares it for reuse as a step or tool. The entry call parses that input once. `fn` can use the counts directly and return the number without wrapping it in `{ data: 80 }`.

To read material or save results, make `fn` asynchronous and use the [Context](context.md) in its second parameter. Keep pure calculations in ordinary functions so you can test them independently.

## When Should an Agent Call It? {#tool}

If a reviewer needs to verify figures on demand, expose `calculate` as a [tool](../reference/tools.md) with a unique name and a clear description of when to use it. If every review must include the calculation, schedule a Code step explicitly.

See the [Code reference](../reference/code.md) for parameters, return values, and optional fields.
