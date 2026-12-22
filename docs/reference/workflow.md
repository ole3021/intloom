# workflow() and WorkflowBuilder {#workflow}

Use `.step(name, component, options?)` to pass the preceding business value directly. `label` and Agent `modelOptions` leave this connection intact. Use `.step(name, { exec, ... })` for complete Step results, transforms and routes. Technical names are unique within an entry; labels can repeat. `OCR` and `PDF` are valid. Square brackets are reserved for control targets.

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

A Workflow can contain one sequential loop group. Its body can use Code, Agent and `ask` Steps. The first Step receives the item or state. `step.loop.input` keeps that original value throughout the round; `step.input` remains the public input. `step.loop.index` starts at zero. Within the loop, `step.steps` exposes earlier outer results and results committed in this round. After the group, use its name to read the aggregate. Nested or chained loops, parallel Steps, backward jumps, jumps across the group boundary, sub-Workflows and cross-Loom calls are unsupported.

`forEach` exposes `step.loop.total`. By default it collects the final business value of each round in order. `void` skips an item, `null` is retained, and a terminal business `error` ends the Workflow with that error. An optional `map` runs before collection or `reduce`. Supply `initial` and `reduce` together. An empty input returns `[]` or `initial`. `[CONTINUE]` skips the rest of the round, `[BREAK]` exits the group, and either can still deliver a value. `[END_WORKFLOW]` finishes the entire Workflow with the current result.

`repeat` passes each final state into the next round. Keep the initial and resulting state types compatible. `until(state)` runs before the total round limit `max` (available as `step.loop.max`). `[CONTINUE]` consumes a round and checks `until`; `[BREAK]` exits immediately with the state. At the limit, `onLimit` can name a later Step to receive that state. Omitting it makes exhaustion a terminal failure. Resume preserves the count. Keep `map`, `reduce` and `until` pure and synchronous.

The builder tracks reachable result types. Compiler checks the first connection against the selected public schema and adapter. Kernel checks actual values and [routes](routing.md) at runtime. For a review and delivery branch, see [Arranging Steps and Branches](../develop/workflow.md).

```ts
import { code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const length = code({ fn: (s: string) => s.length });
export default workflow(z.array(z.string()))
  .forEach("rows", flow => flow.step("measure", length), {
    label: "Rows",
    initial: 0,
    reduce: (sum, n) => sum + n,
  })
  .build();
```

Resume uses the original Run ID, entry, pinned build, working directory and committed inputs. A successful recorded EXE resumes at output conversion. After a Step commit, execution continues at the next position. A failed `map`, `reduce` or `until` retries the end of that round without repeating the body. Effects performed before a result was durably recorded can repeat; use idempotent writes or business keys.
