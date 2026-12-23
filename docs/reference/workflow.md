# Workflow Definitions and Composition {#workflow}

`workflow({ inputSchema, outputSchema })` starts a sequence. Add nodes and call `.build()` to get a reusable definition. A Loom can expose this definition as an entry and call it from other Workflows in the same package.

## Input and Output {#input}

Both Zod schemas are required. The first node receives the parsed input. Every normal exit, including an early return from a loop, must satisfy `outputSchema`. `WorkflowInput<typeof flow>` is the caller's input type. `WorkflowOutput<typeof flow>` is the validated return type. The built type depends on those schemas alone.

Use `loomInputSchema` for standard [LoomInput](loom-input.md) paths and permissions. For a public entry, export the definition directly or use [entry](entry.md) with `component` and optional `inputHints`. The Workflow owns both contracts. Put adaptations inside the sequence; entry schemas and entry adapters, including YAML adapters, are rejected.

Use JSON primitives, literals, enums, arrays, tuples, `z.strictObject()`, string-keyed records, unions and nullable or readonly values. Optional fields belong in objects. Length and numeric bounds, simple regular expressions (no flags or `u`), titles and descriptions can be projected. For a readable result use `outcomeSchema()` or `outcomeSchema(dataSchema)`.

The compiler rejects schemas that strip fields, coerce, default, refine, transform or depend on lazy evaluation. Use a Map or Code to normalize values. This restriction applies to Workflow input and output, including child Workflows. Internal Code, Agent and question schemas retain their own rules. Kernel still runs the original Zod validators.

## Add Steps and Maps {#builder}

```ts
import { code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export const count = workflow({
  inputSchema: z.string(),
  outputSchema: z.int().nonnegative(),
})
  .map("lines", text => text.split(/\r?\n/).filter(line => line.trim()))
  .step("measure", code({ fn: (lines: readonly string[]) => lines.length }))
  .build();

export default workflow({
  inputSchema: z.array(z.string()),
  outputSchema: z.number(),
})
  .forEach("documents", body => body.step("count", count), {
    initial: 0,
    reduce: (sum, n) => sum + n,
  })
  .build();
```

For `["Planning\nReview", "Follow up"]`, the two calls return `2` and `1`. The outer Workflow returns `3`. A child receives its own input and starts with empty results. The parent sees the returned number under `count`. Both share one Run, build, working directory, Store, model settings and file receipts. Recursion and cross-Loom calls are unsupported.

Use [`.step(name, component, options?)`](step.md) for Code, Agent, `ask(...)` or a built Workflow. `.map(name, transform)` performs a synchronous, pure conversion with the same readonly view. It has its own history and commit, with no Execution. Every data node must return JSON. Use `null` explicitly when there is no business payload.

Names match `^[A-Za-z][A-Za-z0-9]*$`. Siblings need distinct names. A loop body cannot hide a visible outer name. Reuse a component at different positions and use `label` for display text.

## Sequential Loops {#targets}

Multiple `forEach` and `repeat` groups can follow one another or nest. Return the nonempty body builder from the callback. Each round sees earlier outer results and its own committed results. `step.loop` describes the innermost round: original `input`, zero-based `index` and `total` or `max`. Outside the group, read its result by the group's name.

| Group | Result and controls |
| --- | --- |
| `forEach(name, body, options?)` | Takes an array. Collects each final value in order, including `null`. `[CONTINUE]` skips collection; `[BREAK]` collects then exits. Optional `map` runs before collection. Supply `initial` and `reduce` together to fold values. Empty input yields `[]` or `initial`. |
| `repeat(name, body, { max, until, onLimit? })` | Carries the state forward. `max` is a positive integer. `[CONTINUE]` consumes a round and checks `until(state)` before the limit. `[BREAK]` returns the state immediately. At exhaustion, `onLimit` selects a later sibling or the Run fails if omitted. |

Keep `map`, `reduce` and `until` synchronous and pure. `[BREAK]` and `[CONTINUE]` affect the nearest loop in this Workflow. `[END_WORKFLOW]` returns the current value directly from this Workflow. See [routing](routing.md) and the [review example](../develop/workflow.md).

## Preview and Resume {#preview}

`intloom loom inspect` shows the static path `documents.count.measure`. History distinguishes `documents[0].count.measure` from `documents[1].count.measure`. A continuation reuses committed Maps, completed calls and earlier rounds. A failed aggregation retries from the committed body. Make external writes safe to retry before their completion is recorded.
