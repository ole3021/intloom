# Pausing, Cancelling and Resuming {#actions}

`pause` suspends a Workflow. `cancel` requests a permanent stop. `resume` continues an eligible Workflow under its original Run ID.

## Pause a Workflow {#pause}

```sh
intloom pause RUN_ID --json
intloom runs --status open --phase paused
```

The current attempt stops. The phase changes from `pausing` to `paused` once the execution process and managed commands have stopped. Both phases are `open`. There is no final result yet. A paused Workflow keeps its working material through a restart. Resume before answering a suspended question. Cancellation takes priority over pausing.

## Confirm Cancellation {#cancel}

```sh
intloom cancel RUN_ID --json
intloom result RUN_ID --json
```

`requested` and `already-requested` mean a cancellation request is on record. `finalizing` means the run is finishing. `ended` means it has already ended. For `not-found`, check the ID and data directory.

Read `result.outcome.status.reason` for the final decision. If the result is `not-ready`, check [state](state.md). Cancellation can't recall requests, reverse charges, or remove files already written.

## Check Whether You Can Resume {#resume}

Inspect [history](history.md) for the point of failure or interruption. Only a Workflow with an uncommitted step may be eligible. Standalone Code and Agent entries, cancelled runs, and normally completed runs can't resume.

For example, the step saving minutes might write a file before an interruption prevents it from recording completion. A retry could write a second copy. Check existing files and external effects before running:

```sh
intloom resume RUN_ID --json
```

The service checks that previous execution stopped and verifies the retained build, dependencies, working directory, inputs, shared data and model access. A paused Workflow keeps its model references. A failed invocation gets a new attempt. A mapping or routing failure can reuse the successful Execution or child return. Committed Maps and earlier loop rounds are preserved. A dedicated question step keeps its question and any accepted answer. Use `result.runId` to follow progress.

## Change Settings for This Attempt {#options}

- Supply any per-attempt values again with `--env NAME`.
- Omit effort options to keep temporary choices. Use `--clear-effort` to drop them all.
- Supplying `--effort` or `--step-effort` **replaces the entire set** of temporary choices. These options can't be combined with `--clear-effort`.

To change the source material, switch builds, or start over, create a new task with [run](run.md).

## Give Up Continuation {#abandon}

`intloom abandon RUN_ID --confirm` permanently gives up the option to resume a failed Workflow. Use it only after reviewing the failure and deciding to keep the result as it stands. History records this decision. It can unblock a shared data migration. To end a paused Workflow, use `cancel` instead.
