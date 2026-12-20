# Cancelling and Resuming: cancel and resume {#actions}

`cancel` requests a stop. `resume` continues an eligible Workflow from an unfinished step. Both use the original Run ID.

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

The local service verifies that previous execution stopped. It checks the retained build and dependencies, working directory, step, and current model settings. On acceptance, use `result.runId` to follow progress. When existing records are sufficient to finish the run, the service handles that without re-executing a step.

## Change Settings for This Attempt {#options}

- Supply any per-attempt values again with `--env NAME`.
- Omit effort options to keep temporary choices. Use `--clear-effort` to drop them all.
- Supplying `--effort` or `--step-effort` **replaces the entire set** of temporary choices. These options can't be combined with `--clear-effort`.

To change the source material, switch builds, or start over, create a new task with [run](run.md).
