# Finding and Filtering Runs {#runs}

Each row in Run Session represents one task. If you use Meeting Notes frequently, the time, ID, and highlights in the preview can help you find a particular meeting.

## Group by Status {#groups}

Use `←` and `→` or `[` and `]` to change groups. `Tab` also moves to the next group.

| Group | What it shows |
| --- | --- |
| All | Runs matching the current search and filters |
| Waiting | Runs with questions for you, including deferred questions |
| In progress | Open runs except those paused or waiting for an answer |
| Paused | Workflows that have finished pausing |
| Failed | Runs that ended in failure |
| Ended | Completed, failed, or cancelled runs |

To handle several questions together, go to **Waiting**, select a run with a question, and press `b`. Press `a` for just the selected run.

If the list reports records it can't read, press `i` to check their IDs. You can still open the other runs.

## Find a Decision in Your Minutes {#search}

1. Press `l` and choose `@intloom/meeting-notes`. Use `p` to limit the list to a project or standalone tasks.
2. Press `/` and enter a keyword such as “Wednesday” from a result. Press `↓` to move to the matches.
3. The preview may come from a question, an accepted answer, a result excerpt, or a file location. Press `Enter` to open the matching [run details](details.md) and check the time and context.

If nothing matches, press `Esc` to clear the search, use `f` to clear the filters, and return to **All**. Refresh with `u` and let the list finish loading before checking counts.

## Protect the Information in Previews {#privacy}

Before sharing your screen or taking a screenshot, look for private meeting notes, names, or other sensitive details in the preview. For help with a specific run, the ID and a redacted error message are usually enough.
