# Finding Runs and Checking Progress: runs and state {#state}

Use `runs` to find a Run ID and `state` to inspect one run. Each command reads the current information once.

## Filter the List {#runs}

```sh
intloom runs
intloom runs --loom @intloom/meeting-notes --limit 5
intloom runs --loom @example/notes --entry save
intloom runs --status open --phase running --json
intloom runs --active
```

Use `runs --entry ID` to filter by the operation that ran (`main` for a Loom declared with `entry`), or `runs --project DIR` for one project. Combine the filters to narrow the list.

The list starts with the most recently created run. Supply a package name without its version to `--loom`. `--status` accepts `open` or `ended`. `--active` limits the list to work scheduled by the current service. An interrupted run can still be `open` while the service verifies that execution stopped, even if it isn't active.

`--phase` accepts `preparing`, `running`, `pausing`, `paused`, `cancelling`, `finalizing` or `finished`. Use `--status open` to include paused Workflows and those waiting at a question step without a running process.

The default page size is 10 in text and 100 in JSON. `--limit` accepts 1 through 1000. With `--json`, read `result.entries` and check `result.issues` for records this version cannot decode. If `result.nextCursor` is present, preserve the filters and pass that value to `--cursor CURSOR` for the next page.

## Inspect One Run {#snapshot}

```sh
intloom state RUN_ID
intloom state RUN_ID --json
intloom state RUN_ID --questions --json
```

The first command shows a text summary. The second returns the full snapshot and the third focuses on waiting questions. With `--json`, a `result.status` of `found` means the run exists. Check these fields in `result.snapshot.state` first:

- If `phase` is `paused`, review `pause` and resume before answering. For a running Workflow with entries in `questions`, check each `questionId` and use [answer](answer.md). `--questions` limits the response to the questions and the state needed to handle them.
- If `workflow.waitingFor` remains set while `questions` is empty and the phase is `running`, the answer has been saved. Check whether the Workflow needs to resume.
- If `interruption` is present, read the reason and check [whether the run can resume](cancel-resume.md#resume).
- When `resultReady` is `true`, use [result](result.md) to read the outcome. Completed, failed, and cancelled runs can all have results.

For `not-found`, check the data directory and ID. If you only have a request ID, [look up its receipt](receipt.md) first.

## Check How Much Usage Was Reported {#usage}

In the full [snapshot](../../reference/state.md#snapshot), look at `agentExecutionCount` and `usage` under `result.snapshot.state`. For example, if `agentExecutionCount` is `3` and `usage.reasoningTokens.reportedBy` is `2`, `usage.reasoningTokens.known` covers two Agent executions. The third count is unknown.

If `reasoningTokens` is missing entirely, no execution reported it. Use [history](history.md#usage) to check individual steps.

`state` distinguishes the current round from committed rounds: `index: 7` with `completed: 7` and `total: 19` means batch 8 is in progress. A bounded repeat shows `max`. Check `resumeReason` for the available continuation. The Run tracks Agent Executions, generations, corrections, model requests, tool calls and known token counts. Missing totals mark usage incomplete. At settlement `elapsedMs` includes execution, waiting and paused time. Model time is a separate measurement within execution.
