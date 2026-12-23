# Tracing Execution: history {#history}

`history` shows what happened in order. To see whether the first Meeting Notes draft passed review, look at what followed `review`: did the Loom save immediately or go to `revise` first?

## From Summary to Detail {#detail}

```sh
intloom history RUN_ID
intloom history RUN_ID --json
intloom history RUN_ID --failures
intloom history RUN_ID --entry HISTORY_ID --json
intloom history RUN_ID --execution EXECUTION_ID --json
```

Text highlights key events. JSON lists ordered summaries under `result.entries`. Choose at most one of these options:

- `--failures` keeps entries with `status` equal to `failed`. A negative review can be a normal business decision and may be absent here.
- `--entry` takes a positive integer `historyId` from a summary and returns the recorded `result.entry.data`.
- `--execution` takes an `executionId` and returns `result.execution`. Each invocation of a Code or Agent step receives a new ID. Code tools called during an Agent execution appear under that Agent's `toolCalls`.

In a nested Workflow, `stepPath` identifies the call and loop indexes. `documents[0].review.check` and `documents[1].review.check` refer to two separate items. Maps, loops and child calls have their own commits. Only the Code and Agent invocations inside them create Executions.

A step can fail while transforming data or choosing the next step after the component has returned. Check the surrounding events, especially after a continuation. A successful retry leaves the earlier failure in history.

A dedicated question step records the step attempt and question without an `executionId`. Code and Agent questions belong to their invocation. A record of type `unavailable` marks an entry this version cannot read. The other entries remain accessible even if the original Loom has been removed.

## Check Model Usage {#usage}

Find an entry in `result.entries` with `type` set to `agent-receipt`. For the first Meeting Notes review, look for `review` in `effort.step`. If you read that record with `--entry`, these fields are under `result.entry.data.facts`:

- `model` identifies the model used. `effort.requested` is the level sent in the request. It can be absent when using the service default.
- `effort.reported` and `usage.reasoningTokens` are the level and reasoning token count reported by the service. It may supply only some of these details. A reported `0` is a known count. A missing count is unknown.

One Agent execution can make several model requests, including corrections and follow-ups after tools. If a request fails or is cancelled before the service reports usage, its receipt has no token counts. [state](state.md#usage) keeps the known subtotals and sets `metrics.incomplete` when a request lacks a total. Remove inputs, answers, and sensitive details before sharing history.
