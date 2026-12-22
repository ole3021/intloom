# WorkflowStepResult and Routing {#routing}

Each successful step commits a result with at most one business field, `data` or `error`, and an optional `next` route. The route controls where execution goes. The presence of `error` alone doesn't stop the Workflow.

## Result Shapes {#result}

| Return from `output.transform` | Meaning |
| --- | --- |
| `{ data: value }` | Commit a JSON business value and proceed in order |
| `{ error: issue }` | Commit a JSON business issue and proceed in order |
| `{ next: "deliver", data: value }` | Resolve `deliver` in this step's mapping |
| `{ next: "[END_WORKFLOW]" }` | Finish normally without a business value |
| `{}` or `undefined` | Commit an empty result and proceed in order |

Without `output.transform`, a component's value becomes `{ data: value }`; `void` becomes `{}`. A component returning `{ next: "deliver" }` directly therefore produces `{ data: { next: "deliver" } }`. Set control fields in the transform.

## Route Resolution {#next}

The first review in Meeting Notes uses this mapping and transform. Here `makeReviewPrompt` stands for the function preparing the review material:

```ts
{
  exec: reviewer,
  input: { transform: makeReviewPrompt },
  next: { deliver: "save" },
  output: {
    transform: (verdict) => verdict.passed
      ? { data: verdict, next: "deliver" }
      : { data: verdict },
  },
}
```

`deliver` is a local identifier. `save` is a later step name. Approval skips revision and recheck. Without `next`, or with `next: undefined`, the next declared position runs. `[END_WORKFLOW]` ends the Workflow directly or as a mapping destination.

Unknown identifiers, empty strings, `next: null`, and backward or self jumps are invalid. Mapping targets are checked against the completed definition. There are no `when`, `repeat`, `until`, or `nextInput` fields.

## Terminal Result {#terminal}

Reaching the end of the list also finishes the Workflow. Kernel exposes the last executed step's `data` or `error` directly in `RunOutcome.value`. If both are absent, `value` is absent. An explicit `null` is preserved. Use [outcome()](outcome.md) inside either branch for a readable conclusion.

A returned business issue can therefore accompany `completed`. A thrown exception or cancellation follows the [technical failure path](errors.md). See [recovery](../internals/recovery.md) for the importance of the step commit.

Within a loop, use `[CONTINUE]` to end a round early or `[BREAK]` to leave the group. Both can carry `data`. See [loop results](workflow.md#targets).
