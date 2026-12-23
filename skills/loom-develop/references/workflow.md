# Workflow and Step

Declare `workflow({ inputSchema, outputSchema })` and finish a nonempty sequence with `.build()`. Export the result as an entry or use it as a component in the same Loom. `WorkflowInput<typeof count>` and `WorkflowOutput<typeof count>` describe the public boundary independently of the internal sequence.

```ts
import { workflow, loomInputSchema } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export const count = workflow({ inputSchema: z.string(), outputSchema: z.number() })
  .map("lines", text => text.split(/\r?\n/).filter(line => line.trim()))
  .map("length", lines => lines.length)
  .build();

export default workflow({ inputSchema: loomInputSchema, outputSchema: z.number() })
  .step("count", count, { input: ({ prompt }) => prompt ?? "" })
  .build();
```

Both Workflow schemas must describe JSON statically. Use primitives, literals, enums, arrays, tuples, strict objects, string-keyed records, unions, nullable and readonly schemas. Optional values belong on object fields. Use simple bounds or regular expressions with no flags or `u`. Avoid `z.object()` field stripping, coercion, defaults, custom refinements, transforms and lazy schemas. Keep normalization inside the sequence. Kernel validates actual inputs and every normal exit with the original Zod schemas. These restrictions do not extend to internal component schemas.

| Target | Meaning | Execution boundary |
| --- | --- | --- |
| `.step(name, component, options?)` | Code or Agent | One Execution per invocation |
| `.step(name, child, options?)` | A built Workflow | Independent input and results in the same Run, with Executions only for its Code and Agent calls |
| `.step(name, ask(request), options?)` | A required decision | A persisted question without an Execution |
| `.map(name, transform)` | Pure synchronous JSON conversion | An independent history entry and commit without an Execution |

Use technical names matching `^[A-Za-z][A-Za-z0-9]*$`. Names are unique among siblings and cannot hide visible outer results. Use `label` for display. A component Step processes data in this order:

```text
parsed Workflow input / round input / preceding business value
→ optional input.transform(value, step)
→ selected input schema
→ target invocation
→ selected output schema
→ optional output.transform(value, step)
→ JSON validation and route selection
→ Workflow output validation on exit
→ commit value and next position together
```

`input: fn` and `output: fn` mean `{ transform: fn }` at the respective boundary. Use `{ schema, transform }` to select both, or `{ schema }` for validation alone. A Step schema replaces the corresponding Code default. A child still validates its own input and output, and an Agent still validates its result. A transform can be asynchronous. Keep I/O in Code.

A child starts with its own input and empty history of local values. Its caller sees only the validated return. Calls share the Run ID, pinned build, working directory, Store, model settings and file receipts. Recursion and cross-Loom calls are unsupported.

Transforms receive `(value, step)`. The readonly view contains `step.name`, `step.previous?.name`, `step.input`, `step.steps` and `step.loop`. `step.input` is the current Workflow's parsed input. `step.steps` exposes previous business values by local name; skipped nodes are absent. At a join the incoming value is a union of reachable values.

## Workflow questions

Use a dedicated question Step for a decision the Workflow must wait for, even if the service restarts. This `0.8` example asks for a name, then uses the validated name to phrase a confirmation:

```ts
import { ask, loomInputSchema, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export default workflow({ inputSchema: loomInputSchema, outputSchema: z.boolean() })
  .step("name", ask({
      mode: "text",
      question: "Which name should appear on the report?",
      schema: z.string().trim().min(1),
      allowDefer: true,
  }))
  .step("approve", ask(step => ({
      mode: "confirm",
      question: `Use ${step.steps.name?.value} on the report?`,
  })), { output: answer => answer.value })
  .build();
```

Static `ask` definitions accept Zod or JSON Schema. Kernel can load the original static validator from the pinned build. A synchronous or asynchronous question factory receives the Step view and must return a serializable question. Use JSON Schema or omit the schema there. A factory cannot return a Zod validator that closes over live values.

The Step receives the answer directly: `{ status: "answered", value }` or, with `allowSkip: true`, `{ status: "skipped" }`. Deferral keeps the same question open. An `ask` Step permits `label`, an output transform and `route`. Declare validation on the question itself.

Kernel persists the question before releasing the execution process. A rejected answer keeps the question pending. Kernel stores an accepted answer before acknowledging it and continuing. If continuation fails, resume the Run using the saved answer. A Step advances only when its result and next position commit together.

## Result and control

Every successful data node returns JSON. Use explicit `null` when there is no payload. An empty return, `undefined` or `Promise<void>` is invalid. Fields named `data`, `error` or `next` pass through unchanged. Model an expected rejection with a domain union and throw an exception for a technical failure.

Omitting `route` continues in order. Otherwise select exactly one destination after the output mapping:

- `route: "save"` selects a later sibling.
- `route: { by: "kind", cases: { ready: "save", needs_review: "explain" } }` narrows a discriminated union. Keys may be nonempty business strings, including underscores. Boolean and numeric fields use string keys.
- `route: { select: value => value > 0 ? "some" : "none", cases: { some: "save", none: "explain" } }` keeps the full value type. `select(value, step)` is synchronous.
- `[END_WORKFLOW]` returns the current value to the caller, even from nested loops. `[BREAK]` and `[CONTINUE]` control the nearest loop inside this Workflow.

Declare all possible cases. Unknown keys fail the Step. Backward jumps and jumps across scopes are invalid. `.build()` checks the types of all normal exits. At the entry, the validated terminal value becomes `RunOutcome.value`.

Run `intloom loom inspect [DIR] [--entry ID] [--json]` to check the source and preview schemas, nodes, routes, model purposes and tools. `documents.review.check` identifies an Agent for `--step-effort`. Runtime paths include indexes, such as `documents[16].review.check`.

## Sequential loops

```ts
import { code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const length = code({ fn: (s: string) => s.length });
export default workflow({ inputSchema: z.array(z.string()), outputSchema: z.number() })
  .forEach("rows", flow => flow.step("measure", length), {
    label: "Rows",
    initial: 0,
    reduce: (sum, n) => sum + n,
  })
  .build();
```

Sequential groups can be chained or nested. Return a nonempty body builder. Its first node receives the item or state. `step.loop.input` keeps that original value; `step.loop.index` starts at zero. The body sees earlier outer results and results from the current round. Outside the group, use its name to read the aggregate.

`forEach` exposes `step.loop.total`. It collects final values in order, including `null`. `[CONTINUE]` skips aggregation for that item. `[BREAK]` aggregates the current value then exits. An optional `map` runs before collection or `reduce`. Supply `initial` and `reduce` together. An empty input returns `[]` or `initial`.

`repeat` passes each final state into the next round. Keep the initial and resulting state types compatible. `until(state)` runs before the total round limit `max` (available as `step.loop.max`). `[CONTINUE]` consumes a round and checks `until`; `[BREAK]` exits immediately with the state. At the limit, `onLimit` can name a later Step to receive that state. Omitting it makes exhaustion a terminal failure. Resume preserves the count. Keep `map`, `reduce` and `until` pure and synchronous.

Resume uses the original Run ID, entry, pinned build, working directory and committed inputs. A recorded successful Execution or child return can be reused after a mapping or routing failure. A committed Map is skipped. A failed loop `map`, `reduce` or `until` retries the end of that round without repeating the body. Effects performed before a result was recorded can repeat; use idempotent writes or business keys.
