# Can You Continue an Interrupted Task? {#recovery}

Some tasks with multiple steps can continue from an unfinished step. Find the original task, check where it stopped, and review what's already happened before deciding what to do next.

## Does Work Continue When I Close the Workspace? {#close}

Usually, yes. Intloom's local service runs the task. The workspace lets you view and manage it. Closing the workspace doesn't cancel the task.

Suppose you close the terminal while Meeting Notes is drafting the minutes. By the time you reopen the workspace, it may have finished the review and saved the file. Checking the original record can save you from creating a duplicate.

## Can I Pause It Myself? {#pause}

You can [pause a Workflow](../guide/retry.md) to stop its current attempt and keep earlier results. A task you paused stays paused even after an upgrade. An upgrade can also pause Workflows with your approval and try to continue them once the new service is ready. Standalone Code and Agent tasks cannot pause.

## What If My Computer Shuts Down Unexpectedly? {#interruption}

When you reopen Intloom, the local service checks whether the previous work has stopped and tries to determine the outcome from existing records. This can take time. If it can't confirm that the work stopped, the result may stay unavailable.

If the run is eligible to resume, you can review which step would be retried before deciding to proceed. Steps recorded as complete keep their results. Intloom retries unfinished work only when you explicitly choose to resume.

## Why Check the Files Before Resuming? {#effects}

Imagine your computer shuts down just as Meeting Notes writes a file. The file may already exist even though the save step hasn't been recorded as complete.

If you resume at that step, Meeting Notes keeps the existing file and gives the new file a different name. You could end up with two copies. Other Looms might send material to an external service a second time.

Check which actions have already taken effect. If you need to replace the notes or can't resume the task, consider [starting a new run](../guide/retry.md).
