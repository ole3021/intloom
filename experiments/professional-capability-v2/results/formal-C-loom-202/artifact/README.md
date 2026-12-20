# Weekcraft

Weekcraft is a weekly task and capacity planner for Alex, Mei, and Sam. It opens to ISO week `2026-W50` with an empty task list.

## Run locally

With Node.js 26, run the following command in the project directory.

```sh
npm start
```

Open **http://127.0.0.1:8000** in your browser. Stop the server with Ctrl+C. You can choose another port with `PORT=8080 npm start`. The app also runs from any static HTTP server that serves this directory and supports JavaScript modules. All scripts, styles, and artwork are local. No install or build step is required.

## Plan a week

1. Choose a planning week above the capacity summary. The date range shows its Monday and Sunday.
2. In **Add task**, enter a title, choose an assignee, status, and week, and enter an estimate in hours. Fractions are welcome. Estimates must be greater than zero and at most 80. Titles may have up to 120 characters after trimming.
3. Choose **Add task** to save. The form defaults to the selected week, but you can assign work to another week.
4. Use the pencil beside a task to edit it. **Save changes** keeps its original ID, including when moving it between weeks. **Cancel** discards the edit. If you were adding a task, both actions return you to that draft with its original week. Choose **Add task** when you are ready to save the draft. The trash button asks for confirmation before deleting.
5. Search by title or filter by assignee and status. Active filters combine. **Clear** restores the full weekly task list.

## Read capacity

| Team member | Weekly capacity |
| --- | ---: |
| Alex | 24 h |
| Mei | 20 h |
| Sam | 16 h |
| **Team** | **60 h** |

The first number in each summary is the sum of planned and active hours for that week. Completing a task releases its hours and keeps it in the weekly record. Each person’s summary shows available hours, an exact-capacity state, or the size of an overload. The team total combines all three people. Display filters leave these figures intact.

## Storage and export

Successful changes are saved to localStorage in the current browser under `weekcraft.tasks.v1`. Reopen the same address, port, and browser profile to continue. Clearing site data removes the plan. Private browsing may discard it when the session ends. If storage is unavailable, the app reports the problem and retains your form input for retry.

**Export CSV** downloads `weekcraft-<ISO week>.csv` with every task for the selected week, including completed tasks and tasks outside the current filters. The file has six columns in the order `id,title,assignee,week,estimate,status`. It preserves embedded commas, quotes, and line breaks. An empty week exports the header.

## Run the regression suite

```sh
npm test
```

Tests use the Node.js built-in test runner. They cover field validation, ISO week boundaries, task identity across edits and moves, persistence across fresh processes, storage failures, combined filters, decimal capacity calculations, and CSV output. Handler tests check that saving or cancelling an edit restores an unfinished Add task and that the export button includes the full week while filters are active.
