# workflow() and WorkflowBuilder {#workflow}

`workflow()` creates a builder. `.step(name, options)` returns a new builder with one more named position. `.build()` produces a `WorkflowDefinition` with `kind: "workflow"` and an ordered `steps` array. At least one step is required.

## Public Input {#input}

| Form | Public input |
| --- | --- |
| `workflow()` | Defaults to [LoomInput](loom-input.md) |
| `workflow(schema)` | Parses the supplied schema and infers `step.input` from its output |
| `workflow<Input>()` | Provides a TypeScript type only. Supply the matching runtime contract at the [entry](entry.md) |

Choose one owner for the public schema. `workflow(schema)` keeps the runtime declaration and the inferred type together. Wrap the built definition in `entry({ exec, inputDescription })` to add form hints.

## Add Steps {#builder}

```ts
import { code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const text = z.string().trim().min(1);
const prepare = workflow(text).step("lines", {
  exec: code({ fn: (notes: string) => notes.split(/\r?\n/) }),
});

export default prepare
  .step("count", {
    input: { transform: ({ data }) => data },
    exec: code({ fn: (lines: readonly string[]) => lines.length }),
  })
  .build();
```

For `"Planning\nReview"`, `lines` commits `{ data: ["Planning", "Review"] }`. `count` takes the array and returns `2`. The public result is the number `2`.

Names must be unique and nonempty. They can't start or end with whitespace or `_`. Reuse a component under different names for different positions. You can also export a partially built sequence and append steps in another module.

## Supported Targets {#targets}

Each [Step](step.md) has one `exec`: a Code or Agent definition in the same package. All positions share the Run. Only an actual component invocation creates an EXE. Nested Workflows, cross-Loom calls, and loop constructs are unavailable.

The builder tracks reachable result types. Compiler checks the first connection against the selected public schema and adapter. Kernel checks actual values and [routes](routing.md) at runtime. For a review and delivery branch, see [Arranging Steps and Branches](../develop/workflow.md).
