# outcome(), LoomOutcome, and RunOutcome {#outcome}

`outcome(content)` creates a business value with a summary, optional details, and optional JSON data. A client can recognize it with `readLoomOutcome(value)`. Kernel delivers it inside the technical `RunOutcome` for the task.

## LoomOutcomeContent {#content}

| Member | Contract |
| --- | --- |
| `summary` | Required nonblank plain text describing the conclusion |
| `items?` | Ordered readonly array of `LoomOutcomeItem` |
| `items[].label`, `items[].text` | Required nonblank plain text |
| `items[].path?` | Nonblank file or directory path on the execution host. Relative to `workDir` unless absolute |
| `data?` | JSON business data, including `null`, `false`, and `0` |

```ts
import { code, outcome } from "@intloom/loom-sdk";

export default code({
  fn: () => outcome({
    summary: "The survey covers ten participants.",
    items: [{ label: "Would continue", text: "8 out of 10" }],
    data: { agreed: 8, total: 10 },
  }),
});
```

The helper adds `format: "intloom.loom-outcome/v1"` and preserves the inferred type of `data`. It doesn't write files or validate survey figures. `readLoomOutcome(value: unknown)` returns a parsed `LoomOutcome` for a matching value, otherwise `undefined`. A client should still handle plain strings, other JSON, and an absent value.

## Delivering from a Component {#delivery}

- Code can return `outcome(...)` directly. A Code or Agent entry can also use [toEntryOutput](entry.md#order).
- A structured Agent can transform its validated reply with `resultSchema.transform(...)`. Keep presentation metadata out of the model's required reply.
- A Workflow can return `outcome(...)` directly. Declare `outputSchema: outcomeSchema()` for a summary and optional items. `outcomeSchema(dataSchema)` also validates a `data` field using the supplied schema. The caller receives the full object.

## RunOutcome {#run}

When [result](../cli/commands/result.md) is `ready`, `result.outcome` contains `runId`, `workDir`, ended `status`, optional `value`, `files`, and `outputs`. Failed and cancelled tasks also carry a technical `error`. Pass `result.outcome.value` to `readLoomOutcome`.

Meeting Notes may finish normally with review issues and no file. Check the [business conclusion](../develop/outcomes.md#verify) and [file receipts](files.md) separately. A path in `items` describes a location without establishing that this Run created it.
