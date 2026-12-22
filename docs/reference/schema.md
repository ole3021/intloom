# Schema Validation and Transforms {#schema}

Authors use Zod to describe acceptable data and transforms. Import `z` from `@intloom/loom-sdk/zod` for the tested version. Kernel selects the schema at each boundary and parses asynchronously, supporting both synchronous and asynchronous refinements and transforms.

## Input and Output Types {#types}

```ts
import { z } from "@intloom/loom-sdk/zod";

const quantity = z.string().regex(/^\d+$/).transform(Number).pipe(z.int());
type Submitted = z.input<typeof quantity>;
type Parsed = z.output<typeof quantity>;
```

`Submitted` is a string and `Parsed` is a number. The caller submits `"17"` and downstream logic receives `17`. With the same schema on a Code output, `fn` must return a string before the consumer can receive the number.

## Parsing Boundaries {#boundaries}

| Location | Before parsing | After parsing |
| --- | --- | --- |
| Public entry | User-submitted JSON | Value for `mapInput` or the target |
| Step input | Previous result or `input.transform` return | Component input |
| Workflow return | Value reaching any normal exit | Validated result for the caller or public entry |
| Code output | Raw business return from `fn` | Value for the output adapter or subsequent processing |
| Agent result | JSON decoded from the final reply | Parsed `resultSchema` output |
| Question answer | A value matching the question mode | An answer that must still match that mode |

The public entry parses its selected schema once without layering the Code input schema over it. Explicit Step input and output schemas replace their respective Code defaults. An Agent validates `resultSchema` first, then applies any distinct Step output constraint. See [Step](step.md#schema).

## Static Projection {#projection}

Compiler attempts to represent the input side as JSON Schema without invoking business validation callbacks. The public input schema uses Draft 2020-12. Default, prefault, and fallback values are omitted. `.describe()` can clarify meaning. Enforce requirements with checks such as `.min()`.

For [Workflow input and output](workflow.md#input), both projections are required. Use `z.strictObject()` to reject unknown keys. Put normalization such as `.trim()` in Map or Code. A child Workflow validates its own contract at every call.

Code and Agent entries can retain their input kind without a static JSON Schema when using `z.lazy()`, including inside `z.json()` or a pipe's output. The original schema still runs. Tool parameters require an object projection and can't use such lazy definitions. For final model replies, see [structured output](structured-output.md).

## Error Messages {#messages}

Use local rules such as `z.string().trim().min(1, { error: "Enter a nickname." })` to suggest corrections. Kernel preserves issue `code`, `path`, and `message`. Avoid echoing raw material or changing other components' messages through global Zod configuration. Schema callbacks don't receive `CodeContext`.
