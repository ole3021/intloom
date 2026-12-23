# JSON Data and Type Constraints {#data}

Business data crossing execution boundaries must be directly representable as JSON. The SDK exports `JsonValue`, with readonly arrays and object properties:

```ts
type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };
```

## Supported Values {#values}

| Value | Rule |
| --- | --- |
| `false`, `0`, `""`, `null` | All are JSON values. The business schema decides whether they're acceptable |
| `number` | Finite numbers only. Excludes `NaN` and both infinities |
| Plain objects and arrays | Data is checked recursively. Objects may have the ordinary or null prototype. Cycles and sparse arrays are invalid |
| Optional fields | Omit missing keys. Avoid `{ value: undefined }` |
| `Date`, `Map`, class instances, functions, `bigint` | Convert explicitly to agreed strings, arrays, or plain objects inside the business function |

For example, use `new Date()` internally and call `toISOString()` before returning the time. Raw results must meet transport requirements before the output schema runs. A later transform can't repair an unsupported object.

## No Result and Explicit Null {#absence}

Standalone Code and Agent tools may return `void`. An entry without a business result can omit `value`. Every Workflow data node must return JSON. Use `return null` with `outputSchema: z.null()` for a Workflow with no payload. Its result contains `value: null`. Structured Agent results must also be JSON.

Use `Object.hasOwn(result, "value")` to distinguish absence from a falsy value. `context.storage.get` returns `undefined` for a missing key and `null` for a stored null.

## Runtime Validation {#runtime}

TypeScript's `number` includes infinities. External APIs can also return values that disagree with their declarations. Validate data on receipt before passing it to other steps. See [Schemas](schema.md), [Step results](routing.md), and [storage](storage.md).
