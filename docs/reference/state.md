# Run Status, Phases, and Snapshots {#state}

`status` describes whether a Run has ended. `phase` describes the current stage of processing. `resultReady` tells clients when to read the [outcome](outcome.md#run). A question or interruption has its own fields.

## RunStatus {#status}

```ts
type RunStatus =
  | { kind: "open" }
  | { kind: "ended"; reason: "completed" | "failed" | "cancelled" };
```

`open` includes preparation, waiting for answers, cancellation, and finalization. An interrupted Run may remain open without an active worker. A successful finalization records `ended`. Explicit continuation can reopen the same Run ID. Earlier conclusions remain in history.

| `phase` | Meaning |
| --- | --- |
| `preparing` | Prepare resources, load definitions, and parse input |
| `running` | Execute components, including waits for business answers |
| `pausing` | Stop a Workflow attempt and its managed commands |
| `paused` | Keep the Workflow open with its inputs, progress and temporary material |
| `cancelling` | Stop work after a cancellation request |
| `finalizing` | Finish cleanup and collect results |
| `finished` | Finalization committed |

## Snapshot Fields {#snapshot}

[state --json](../cli/commands/state.md#snapshot) returns `result.snapshot` when found. `revision` tracks state changes; `cursor` identifies the [corresponding history position](../internals/records.md#snapshot). The following fields are under `snapshot.state`. Omit `--questions` to get the full snapshot.

| Field | Meaning |
| --- | --- |
| `runId`, `displayName?`, `loom`, `entryKind` | Run ID, display name, actual binding, and entry kind |
| `createdAt`, `updatedAt`, `elapsedMs?` | Creation and last update times. Once a result exists, their difference in milliseconds includes waits and interruptions |
| `status`, `phase`, `resultReady` | Whether the Run has ended, its processing stage, and whether the result is available |
| `conclusion?` | Execution result at finalization. On normal completion, `conclusion.status` is `succeeded` and `status.reason` is `completed` |
| `workflow?` | `previous`, `current` and `next` runtime paths when available; `next: null` marks the end. `stepPath` carries structured segments, `loop` reports round progress and `waitingFor` identifies a question until continuation |
| `pause?` | `{ type: "user" }` or `{ type: "upgrade", upgradeId }`. Only the matching upgrade can automatically resume a paused Run |
| `resumeAbandonedAt?` | When the user gave up the option to resume a failed Workflow |
| `questions`, `recordedQuestions?` | Pending or deferred questions; the latter also includes closed questions |
| `executions` | Actual Code and Agent invocations, including their IDs and available conclusions |
| `interruption?` | Detection time, phase, and reason |
| `files`, `outputStatus?`, `cleanupFailures` | Recorded deliveries, declared-output check, and cleanup problems |
| `agentExecutionCount`, `usage` | Agent invocation count and observed token subtotals |

`usage` can contain `inputTokens`, `outputTokens`, `reasoningTokens`, and `totalTokens`. For each field, `known` is the reported subtotal and `reportedBy` counts Agent executions that supplied a figure, including zero. Compare that count with `agentExecutionCount`. Reasoning tokens are included in output tokens. Adding them again overstates usage.

## Read the Result {#result}

`result` can return `not-found`, `not-ready`, or `ready`. When ready, branch on `outcome.status.reason` before interpreting `value` and `files`. An individual Execution may have `succeeded` even when a later Step transform fails. Check [history](../cli/commands/history.md) and [recovery eligibility](../cli/commands/cancel-resume.md#resume) before retrying.

`state` distinguishes the current round from committed rounds: `index: 7` with `completed: 7` and `total: 19` means batch 8 is in progress. A bounded repeat shows `max`. Check `resumeReason` for the available continuation. The Run tracks Agent Executions, generations, corrections, model requests, tool calls and known token counts. Missing totals mark usage incomplete. At settlement `elapsedMs` includes execution, waiting and paused time. Model time is a separate measurement within execution.
