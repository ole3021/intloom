# Managing Tasks {#actions}

Open run details and check the ID and status. The bottom line shows available actions. If you're editing an answer, leave the editor and return to the main content first.

## Stop This Run: x {#cancel}

During preparation or execution, press `x` to request cancellation. Check the prompt and press `y` to confirm, or use `Enter` or `Esc` to dismiss it. Wait for cleanup, then press `o` and `f` to check the outcome and files already written.

To step away temporarily, press `Esc` to return to the list. Use the individual run's cancel action to avoid affecting other tasks.

## Continue the Original Run: r {#resume}

Some failed or interrupted multi-step runs offer `r`. Review the step to retry and the notices. As needed:

- Press `e` to name environment variables you need to supply again.
- If an effort preview is available, press `f` to review, adjust, or clear retained temporary choices.
- Confirm with `y`, then check progress in History.

The local service checks that the earlier work has stopped and verifies the copy of the Loom saved for this run, the original working directory, and the current model settings. If the records already establish the outcome, the service can finish the run without repeating a step. Before retrying, check for files or charges the unfinished step may already have produced.

## Create a Run from an Earlier Record: n {#again}

Press `n` to prepare a draft. The original value appears under **Full JSON input**. If you switch [input modes](setup.md#fields), fill in the new fields. Supported attachments and an explicitly requested working directory can carry over.

The new run uses current model settings. Reapply any temporary reasoning effort choices and reenter any environment variable names you still need. If the Loom asks the same questions, answer them again.

If the version, source, or dependencies have changed, select the Loom again in [Loom Explorer](looms.md). Check the draft before submitting. The new task receives its own Run ID.
