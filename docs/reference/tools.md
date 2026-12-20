# Code Tools for Agents {#tools}

An Agent's `tools` array contains Code definitions from the same Loom. The model sees each tool's name, description, and parameter schema. Kernel runs the selected function in the Agent's [CodeContext](context.md).

## Declare a Tool {#declare}

The survey reviewer can use this calculator when checking a percentage in a draft:

```ts
import { agent, code } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const percentage = code({
  name: "percentage",
  description: "Compute the percentage of surveyed people who agreed.",
  inputSchema: z.strictObject({
    agreed: z.int().nonnegative(),
    total: z.int().positive(),
  }).refine(({ agreed, total }) => agreed <= total),
  outputSchema: z.number().min(0).max(100),
  fn: ({ agreed, total }) => (agreed / total) * 100,
});

export default agent({
  instructions: "Check reported percentages. Keep the sample size in your answer.",
  tools: [percentage],
});
```

`name` must match `^[A-Za-z_][A-Za-z0-9_-]*$` and be unique within the Agent. `description` must contain non-whitespace text. Use the definition itself in the array. A string, a map keyed by tool name, or an inferred export name won't work.

## Parameter and Result Handling {#arguments}

| Stage | Behavior |
| --- | --- |
| Build | `inputSchema` must project to an object JSON Schema. Omission produces an empty object schema with no additional properties |
| Call | Arguments must be an object. Kernel applies the original schema, including refinements. A tool without a schema accepts only `{}` |
| Rejected arguments | `fn` doesn't run. The adapter can report invalid arguments to the model |
| Success | The model gets the validated JSON value. For `void` the adapter acknowledges completion with `{"ok":true}` |
| Execution failure | A thrown error, cancellation, or failed output validation interrupts the Agent call |

## Execution Limits {#limits}

Kernel serializes tool calls and allows up to eight per Agent invocation. The built-in adapter allows up to five model steps with tools, including the final reply. Several tool calls can occur in one model step. Reaching the limit without a final reply fails the invocation.

Tool records contain identifiers, names, times, and status. Full arguments and results aren't stored in those records. Returned material can reach the model. Restrict the operations and data in the function itself. For mandatory calculations, use a [Workflow step](../develop/execution.md#workflow).
