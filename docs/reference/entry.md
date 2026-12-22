# entry() and the Public Entry {#entry}

`entry(options)` exposes Code, an Agent or a built Workflow with optional input hints. It returns a definition with `kind: "entry"`. Select that export with `entry` or an item in [entries](loom-yaml.md#entries) in `loom.yaml`. Each Run uses one entry.

## options {#options}

| Field | Type and behavior |
| --- | --- |
| `exec` | Required target definition. Call `.build()` on a Workflow first |
| `inputSchema?` | Code or Agent only. Replaces the entire default [LoomInput](loom-input.md) |
| `inputDescription?` | [InputDescription](input-description.md) matching the submitted shape |
| `fromEntryInput?` | Code or Agent only. `(input) => value` receives parsed public input and returns target input or a promise of it |
| `toEntryOutput?` | `(value, input) => result`, optionally asynchronous public result mapper for Code or Agent only |

This entry passes just the name to the inner function and returns the caller's `id` alongside the greeting. That field belongs to the application and is independent of Intloom's `requestId` for submission receipts:

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export default entry({
  inputSchema: z.strictObject({ id: z.string(), name: z.string().trim().min(1) }),
  fromEntryInput: ({ name }) => name,
  exec: code({ fn: (name: string) => `Hello, ${name}!` }),
  toEntryOutput: (greeting, input) => ({ id: input.id, greeting }),
});
```

## Invocation Order {#order}

1. The caller supplies `z.input<typeof schema>`. During preparation, Kernel parses public input to obtain `z.output<typeof schema>`.
2. Kernel awaits `fromEntryInput` when configured. Otherwise the target receives the parsed value, with special `prompt` handling for a default Agent entry. A Workflow's first node and `step.input` receive the parsed Workflow input.
3. The component executes and its result is validated. On success, `toEntryOutput` receives the parsed input from before adaptation as its second argument. A failed mapping doesn't deliver the internal result as a fallback.

Reusing the component as a step or tool bypasses entry adapters. A Workflow delivers through its [terminal step](routing.md#terminal). Keys such as `next`, `data`, and `error` in a Code or Agent entry result remain ordinary business fields.

## Bare Component Exports {#bare}

Bare Code and Agent exports may use a module-level `inputSchema` and a YAML adapter such as `fromEntryInput: ./adapt.ts#adapt`. A [Workflow](workflow.md#input) always supplies both schemas. Export it directly or add hints with `entry({ exec, inputDescription })`. A bare Workflow module may re-export its exact input schema. Entry-level schema overrides and adapters, including YAML adapters, are invalid for a Workflow.

Declare each public schema and adapter once. See [Designing the Entry and Input](../develop/entry.md) for inference and verification.
