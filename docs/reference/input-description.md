# InputDescription and Form Hints {#input-description}

`entry({ inputDescription })` adds static presentation hints to public input. `InputDescription<typeof schema>` infers submitted fields from `z.input`. Without a schema it describes [LoomInput](loom-input.md).

## Describe Object Fields {#fields}

```ts
import { code, entry, type InputDescription } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const input = z.strictObject({
  notes: z.string().trim().min(1),
  style: z.enum(["brief", "full"]),
});
const hints = {
  fields: {
    notes: { label: "Meeting notes", control: "multiline" },
    style: { enumLabels: { brief: "Highlights", full: "Full minutes" } },
  },
} satisfies InputDescription<typeof input>;

export default entry({
  inputSchema: input,
  inputDescription: hints,
  exec: code({ inputSchema: input, fn: ({ style }) => style }),
});
```

Selecting `Highlights` gives the function `brief`, which it returns. Display text leaves keys, values, defaults, and validation unchanged.

## Node Properties {#options}

| Property | Applicable type and constraints |
| --- | --- |
| `label?`, `description?` | Nonblank text at any node. A field description takes precedence over `.describe()` |
| `fields?` | Nested descriptions by original object key. Unknown fields are rejected |
| `items?` | Element description for an array or one-element tuple |
| `control?` | `text` or `multiline` for free strings; `file` or `folder` for paths |
| `placeholder?` | Hint for free text or numbers, unavailable for path controls |
| `enumLabels?` | Labels for some or all existing string enum values or literals |

Path controls accept strings, string arrays, and one-element string tuples. The schema controls cardinality. A shared hint must suit every union branch that includes its field.

## Build and Inspect {#projection}

Compiler checks hints against the projectable input shape and may report `INVALID_INPUT_DESCRIPTION` on mismatch. Complex inputs may fall back to a JSON editor. `z.lazy()` prevents a static public input projection. See [Schemas](schema.md#projection).

Use `intloom loom info ./dist --inputs` to verify keys, then inspect editing behavior in [Run Setup](../cli/workspace/setup.md).
