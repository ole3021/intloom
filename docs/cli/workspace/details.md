# Viewing Run Details {#details}

Select a row in Runs and press `Enter`. A running task usually opens on its history. A finished task usually opens on its result. Opening a search match takes you to the relevant information first.

**Start with the summary.** Check the Run status in the header, then read the Loom's summary or the preview of its return value. A completed Run can still decline a request. A failed Run can already have written files. An incomplete output check flags a problem with a declared output.

Press `Enter` on the summary or `o` outside the file list for full details. Scroll through the business result, file receipts and output check. The result preserves JSON values such as `false`, `0` and `null`. When a Loom supplies a summary, its items and data appear here too. Press `Esc` to go back.

## Switch Views {#panels}

| Key | What you see |
| --- | --- |
| `h` | History, including creation, questions, answers, and saved files |
| `l` | Execution events for following steps, tool activity, and model requests |
| `c` | Run context, including the Loom source, version, current step, and known usage |
| `o` | Text result, execution status, or error explanation |
| `f` | Files recorded so far |
| `a` | [Questions awaiting your answer](questions.md) |

On wide screens, `c` shows or hides the context panel. In a smaller terminal it opens a separate view. Use `Tab` or `]` to move to the next region and `[` to move back.

## Read Minutes and Open Files {#files}

The result shows the recorded file count and first file name, or says that no file delivery was recorded. A path in the business result alone does not confirm a delivery. Read the Meeting Notes highlights or the explanation of why no minutes were delivered. Press `f`, select a file, and press `Enter` to check its location and availability. Within the file list, `o` asks your system to open the file.

If you move the file, the original record stays unchanged. Intloom checks it again even if it opened successfully last time. See [Viewing Results and Files](../../guide/results.md).

## Go Back and Refresh {#back}

Press `Esc` to leave a detail or search before returning to the previous view. Press `u` to reread the status. After a disconnection, check the latest status before [cancelling, resuming, or creating a run](actions.md).
