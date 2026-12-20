# Weekcraft

Weekcraft is a local-first weekly planner for Alex, Mei and Sam. It opens to the empty register for ISO week `2026-W50` (December 7–13, 2026).

## Run locally

With Node.js 26, run the following from the project directory.

```sh
npm start
```

Open [Weekcraft on localhost](http://127.0.0.1:3000/). Set `PORT` to choose another port. The included server listens on the loopback interface. You can also serve this directory through any static HTTP server that serves JavaScript modules. The app uses local files, system fonts and browser APIs. There is no install or build step.

## Plan a week

1. Choose the **Viewing week** above the capacity panel.
2. Give a task a title, choose an assignee and enter an estimate in hours. A title can contain line breaks and up to 120 characters after trimming. Fractional estimates are supported, up to 80 hours per task.
3. Use **Task week** to schedule the work. A new form starts with the viewing week. You can add work to another week and stay in your current view.
4. Select **Add task**. Search the register by title or combine its assignee and status filters. **Clear filters** restores the full register for that week.
5. Use a row’s **Edit** button to reassign, reschedule or mark a task done. **Save changes** keeps the same task ID. **Cancel** discards the edit. If you had started adding another task, its draft returns when you finish or cancel the edit. The trash button asks for confirmation before deleting the task.

The capacity panel counts planned and active estimates for the entire viewing week. Alex has 24 hours, Mei has 20 and Sam has 16, for a team capacity of 60 hours. A person is overloaded above their individual limit. Done work stays in the register and releases its hours. Display filters leave these totals intact.

**Export CSV** downloads `weekcraft-<week>.csv` with all six task fields for every task in the viewing week, including done tasks and tasks hidden by filters. The file uses UTF-8, CRLF record boundaries and RFC4180 quoting. An empty week produces a header-only file.

## Storage

The browser saves all weeks together in localStorage under `weekcraft.tasks.v1`. Reopen the same browser profile and origin (scheme, hostname and port) to access the collection. Clearing site data removes the saved tasks. CSV export gives you a readable copy.

Task edits are written on save. If a write fails, the editor retains the draft for retry. Open tabs on the same origin refresh their lists when saved data changes. Switching the viewing week preserves an in-progress draft.

## Regression tests

```sh
npm test
```

The Node.js test suite exercises validation, ISO year boundaries, stable IDs, edit and delete operations, storage failures, decimal capacity arithmetic, combined filters, cross-week moves and CSV escaping. It reopens a disk-backed localStorage file in fresh Node processes to check persistence. Temporary storage is created in the project directory and removed after the test.

Interface tests check the HTML controls and option values. Node tests also drive the app’s event handlers with DOM test doubles. They check restored drafts and saved records, exact capacity text and data attributes, and the CSV filename and Blob contents when a filter hides a task. The static-server test sends HTTP requests through connected in-memory streams and checks the shipped asset bodies and media types. The suite runs without external packages, a browser or a listening network port.
