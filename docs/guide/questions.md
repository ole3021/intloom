# Following a Run and Answering Questions {#questions}

Select a run in the workspace and press `Enter` to open its details. Check the status to decide whether to wait, answer a question, or read the result.

## Check Progress {#progress}

| Status | What you can do |
| --- | --- |
| Preparing or running | Press `h` for recent history. Meeting Notes might be drafting or reviewing the minutes |
| Waiting for an answer | Press `a` to see the question and select one if necessary |
| Pausing or paused | Wait for the pause to finish. Press `r` when you want to continue |
| Answer saved, needs resume | Check the message and press `r`. The service already has your answer |
| Cancelling or finishing | Wait for the outcome to avoid a duplicate submission |
| Interrupted | Read the message, check existing files, and find out [whether you can resume](retry.md) |
| Completed, failed, or cancelled | Press `o` for the result or explanation and `f` to check files |

If the connection drops, you may be looking at the last known state. Press `u` to refresh after reconnecting. Leaving the details page won't cancel the task.

## Answer a Question {#answer}

Some Looms need a decision along the way. For example, our [hypothetical editorial review Loom](../principles/control.md#choices) could ask whether to mark figures without supporting evidence as “needs verification.”

1. Read the question and check which run it belongs to.
2. Enter text or select an answer as prompted. For multiple choices, submit your selections after checking them.
3. Wait for confirmation. If the answer needs work, correct it on the same question. Once accepted, an answer can't be replaced.

Deferring keeps the question open and the task waiting. Skipping closes the question and lets the Loom handle the missing answer. These options appear only when allowed.

## Why Can't I Answer a Question in the Result? {#question-or-result}

Check whether the run has already ended. Meeting Notes might suggest checking who owns an action item. That's advice for you to follow up on. The workspace accepts answers only for questions still waiting for a response.

If several runs need your attention, try the [Inbox](../cli/workspace/questions.md#inbox).
