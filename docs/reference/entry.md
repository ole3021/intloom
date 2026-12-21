# entry() and the Public Entry {#entry}

`entry(options)` associates a Code, Agent, or built Workflow definition with public input and adapters. It returns a definition with `kind: "entry"`. Select that export with `entry` or an item in [entries](loom-yaml.md#entries) in `loom.yaml`. Each Run uses one entry.

## options {#options}

| Field | Type and behavior |
| --- | --- |
| `exec` | Required target definition. Call `.build()` on a Workflow first |
| `inputSchema?` | Zod schema replacing the entire default [LoomInput](loom-input.md). Choose this or `workflow(schema)` |
| `inputDescription?` | [InputDescription](input-description.md) matching the submitted shape |
| `fromEntryInput?` | `(input) => value`, receives parsed public input and returns target input or a promise of it |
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
2. Kernel awaits `fromEntryInput`. Without it, the target receives the parsed value, with special `prompt` handling for a default Agent entry. A Workflow's first step gets the adapted value while `step.input` retains parsed public input.
3. The component executes and its result is validated. On success, `toEntryOutput` receives the parsed input from before adaptation as its second argument. A failed mapping doesn't deliver the internal result as a fallback.

Reusing the component as a step or tool bypasses entry adapters. A Workflow delivers through its [terminal step](routing.md#terminal). Keys such as `next`, `data`, and `error` in a Code or Agent entry result remain ordinary business fields.

## Bare Component Exports {#bare}

You can also export Code, Agent, or Workflow directly. The first two can use an `inputSchema` exported by the same module. A Workflow uses `workflow(schema)` and may re-export that same schema. With a bare export, use `fromEntryInput: ./adapt.ts#adapt` in YAML to select a separate adapter.

Declare each public schema and adapter once. See [Designing the Entry and Input](../develop/entry.md) for inference and verification.
