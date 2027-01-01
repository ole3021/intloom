# Managing Tasks {#actions}

Open run details and check the ID and status. The bottom line shows available actions. If you're editing an answer, leave the editor and return to the main content first.

## Pause a Workflow: p {#pause}

Press `p` and confirm with `y` to stop the current attempt while keeping the Workflow open. The service waits for the worker and managed commands to stop. A paused Workflow keeps its Run ID and working material across restarts. Resume it before answering a dedicated question step.

## Stop This Run: x {#cancel}

During preparation or execution, press `x` to request cancellation. Check the prompt and press `y` to confirm, or use `Enter` or `Esc` to dismiss it. Wait for cleanup, then press `o` and `f` to check the outcome and files already written.

To step away temporarily, press `Esc` to return to the list. Use the individual run's cancel action to avoid affecting other tasks.

## Continue the Original Run: r {#resume}

Paused Workflows, saved answers awaiting continuation and some failed or interrupted tasks offer `r`. Review the step and notices. As needed:

- Press `e` to name environment variables you need to supply again.
- If an effort preview is available, press `f` to review, adjust, or clear retained temporary choices.
- Confirm with `y`, then check progress in History.

The service verifies the original build, work directory, inputs and model access. A paused Workflow retains its model references. A retry may repeat file writes, shared data changes, charges or external requests. Check what the unfinished step already did.

## Give Up a Failed Workflow: b {#abandon}

Press `b` and review the warning. Confirming with `y` permanently gives up continuation and keeps the recorded result and history. This can allow a shared Store migration to proceed.

## Create a Run from an Earlier Record: n {#again}

Press `n` to prepare a draft for the same operation. If exactly one form can reproduce the original input, Intloom fills it in for you. Otherwise the draft opens in **Full JSON input**. The JSON and the [forms](setup.md#fields) keep separate edits. Only the selected input mode is submitted. Supported attachments and an explicitly requested working directory can carry over.

The new run uses current model settings. Reapply any temporary reasoning effort choices and reenter any environment variable names you still need. If the Loom asks the same questions, answer them again.

If the version, source, or dependencies have changed, select the Loom again in [Looms](looms.md). Check the draft before submitting. The new task receives its own Run ID.
