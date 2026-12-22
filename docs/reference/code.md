# code() and CodeFn {#code}

`code(options)` returns a definition with `kind: "code"`. It captures `fn` without calling it. Export the definition directly, pass it to [entry()](entry.md), use it in a [Step](step.md), or offer it to an Agent as a [tool](tools.md).

## Options and Function Signature {#options}

| Field | Contract |
| --- | --- |
| `fn` | Required business function. May be synchronous or asynchronous |
| `inputSchema?` | Zod schema supplying the default input contract for a Step or tool |
| `outputSchema?` | Zod schema for the raw return value. Its parsed output goes to the caller |
| `name?` | Model-facing name, required for tools |
| `description?` | Description, required and nonblank for tools |

```ts
type CodeFn<Input = LoomInput, Output = void> = (
  this: void,
  input: Input,
  context: CodeContext,
) => Output | Promise<Output>;
```

Inline functions infer `context`. Use `CodeFn` or [CodeContext](context.md) for a separate function. `this` is unbound. The author supplies no `kind`, model selection, or execution metadata.

## Input and Output Types {#types}

With an `inputSchema`, the inferred function input is `z.output<typeof inputSchema>`. An output schema expects `fn` to return its **input** type. This entry trims a title and converts the returned string into an object:

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const title = z.string().trim().min(1);
const makeHeading = code({
  inputSchema: title,
  fn: (value) => `# ${value}`,
  outputSchema: z.string().transform((heading) => ({ heading })),
});
export default entry({ inputSchema: title, component: makeHeading });
```

Submitting `" Review "` produces `{"heading":"# Review"}`. The public schema handles entry input. Code's own input schema doesn't run again. Explicit Step schemas can replace either Code default. See [schema selection](schema.md#boundaries).

## Execution and Failure {#execution}

Return [JSON data](data.md) directly. A Workflow Step passes the value to the next node after any output mapping. Return `null` explicitly for no payload. Standalone Code and Agent tools may return `void`. A standalone entry can apply `mapOutput`. Ordinary helpers called by `fn` share its execution. A Code tool runs inside its Agent's execution.

Throw an ordinary `Error` to signal failure. Check `context.signal` during long work. For an applied example, see [Implementing Rules with Code](../develop/code.md).
