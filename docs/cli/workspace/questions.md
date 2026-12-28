# Answering Questions and Using the Inbox {#questions}

Run details may open directly on a waiting question. If you're reading the history, press `a` to return to the question. If there are several, choose one first. Use `PgUp` and `PgDn` to read a longer question and its context.

## Answer by Question Type {#form}

| Type | How to submit |
| --- | --- |
| Confirmation | Choose Yes or No and press `Enter` |
| Text | Type the answer and press `Enter`. Use `Tab` to leave the editor and see other actions first |
| Single choice | Move up or down and press `Enter`. Enter your own answer when allowed |
| Multiple choice | Toggle each option with `Enter`, then submit the selected options. Add custom entries first |

If an answer fails validation, read the message, correct it, and submit it again on the same question. Accepted answers are final. To check earlier steps, leave the editor and select the option to view history while keeping your draft.

When the answer is saved but the Workflow needs your help to continue, open its details and press `r`. A paused Workflow must also resume before you can answer. Unsubmitted drafts are lost when you exit the workspace.

## Use the Inbox {#inbox}

Press Space and choose **Inbox**, or press `b` in the **Waiting** group in Runs to work through questions in the current scope.

- Choose a question with `↑` and `↓`. Press `h` to see recent history and `h` again to return. Press `v` for run details.
- For confirmations and single choices, use `←` and `→` to pick an answer. Check the selected answer and its position, then press `Enter` to submit. Without a selection, Enter prompts you to choose first. Use `PgUp` and `PgDn` to read long options.
- For text or multiple choices, press `Enter` to answer in run details. For a custom answer to a single-choice question, open details with `v`. After answering there, press `Esc` to return to the Inbox.

After submitting or deferring directly in the Inbox, check the receipt. Press `n` for the next non-deferred question if available. In run details, `n` creates a draft for another run.

## Defer or Skip? {#defer}

If you need to check something, press `d` in the Inbox when deferral is allowed. Return later using the same question ID. Skipping closes the question. If allowed, choose **Skip this question** in the details.

You can't submit an answer to a closed question, an ended task, or a question mentioned only in a final response. You can also [answer a waiting question from the command line](../commands/answer.md).
