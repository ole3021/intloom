# Business Values and Routing {#routing}

Each step commits its JSON value and next position together. Set `route` in the step options to select one destination after output validation and transformation.

## Business Values {#result}

Use a domain union such as `{ kind: "approved", draft: string }` or `{ kind: "rejected", issues: string[] }` for expected decisions. Return the object directly. Fields named `data`, `error` and `next` have no control semantics. `false`, `0`, `""` and `null` are values. A missing return, `undefined` or `Promise<void>` is invalid in a Workflow data node.

## Route Resolution {#next}

| Option | Behavior |
| --- | --- |
| Omitted | Continue in order; reaching the end returns the last value |
| `route: "save"` | Jump to the later sibling named `save` |
| `route: { by: "kind", cases: { approved: "save", rejected: "explain" } }` | Look up the field on the transformed value. A discriminated union narrows at the destination. |
| `route: { select: n => n > 0 ? "has_rows" : "empty", cases: { has_rows: "save", empty: "explain" } }` | A synchronous `select(value, step)` returns a case key. The incoming type keeps the full value union. |

Case keys are nonempty business strings. `by` also converts numbers and booleans to string keys. Declare every case, including every possible literal key. A missing field or unmatched key fails at runtime. Multiple incoming routes give a destination the union of their values.

Targets must be later siblings in the same sequence or allowed control tokens. Routes cannot jump backward, enter a loop body or cross a Workflow boundary. Use `[CONTINUE]` to skip the rest of the nearest loop round, `[BREAK]` to leave that loop or `[END_WORKFLOW]` to return from this Workflow. See [loop results](workflow.md#targets).

## Terminal Result {#terminal}

The terminal value passes through the Workflow's `outputSchema`. A child returns it to the calling step. At the entry, Kernel exposes it as `RunOutcome.value`. Use [outcome()](outcome.md) to add a summary and ordered details.

A business rejection can accompany `completed`. Throw an exception for a [technical failure](errors.md). If a route or output mapping fails after a successful component call, [continuation](../internals/recovery.md) can reuse that call's result.
