# Weekcraft

Weekcraft is a local weekly planner for Alex, Mei, and Sam. It opens to ISO week `2026-W50` (December 7–13) with an empty task list. The capacity band shows each person's booked time and available hours alongside the team's total.

## Run locally

Use Node.js 26. From this directory, run

```sh
npm start
```

Open [Weekcraft on localhost](http://127.0.0.1:8000/). The server binds to your computer's loopback address. You can set a different port with `PORT=8080 npm start`. There is no install or build step.

Any static HTTP server can serve the application. Keep `index.html`, `styles.css`, `app.js`, `planner.js`, `icons.svg`, and `mark.svg` together in one directory. All assets use relative paths, including when that directory is below the server root.

## Plan a week

1. Choose a planning week or use the previous and next week buttons. The heading shows its Monday–Sunday date range.
2. Choose **Add the first task** or use the **New task** form. Enter a title, assignee, estimate, task week, and status. Estimates accept fractions greater than zero and up to 80 hours. Titles accept line breaks and up to 120 characters after trimming.
3. Use a row's pencil button to edit. **Save changes** keeps the task's ID, including when moving it to another week. **Cancel** discards the draft. The trash button asks for confirmation before deleting that task.
4. Combine a title search, assignee, and status to narrow the list. **Clear** restores the full list for the selected week. A task saved outside the current view stays in its assigned week.

### Capacity

| Person | Weekly capacity |
| --- | ---: |
| Alex | 24 h |
| Mei | 20 h |
| Sam | 16 h |
| **Team** | **60 h** |

Planned and active tasks count toward booked hours. Done tasks contribute zero. Each balance shows the hours available, exact capacity, or hours over the limit. Display filters affect only the task list.

### Export

**Export CSV** downloads `weekcraft-YYYY-Www.csv` for the selected week. The file includes every status and assignee in that week, even when the displayed list is filtered. It contains the columns `id,title,assignee,week,estimate,status`, CRLF record separators, and quoted fields for titles containing commas, quotes, or line breaks. An empty week exports just the header.

### Storage

Weekcraft saves the complete task collection after each successful change in the browser's localStorage key `weekcraft.tasks.v1`. Open the same protocol, host, and port in the same browser profile to return to your tasks. The viewing week, filters, and unsaved draft reset on reload. A storage error leaves the form available for retry. Clearing site data removes saved tasks. The app uses local assets and works without an internet connection while the static server is running.

## Regression tests

```sh
npm test
```

The suite uses Node's built-in test runner. It exercises ISO week arithmetic, validation, stable IDs, decimal capacity calculations, filtering, moves, deletion, failed writes, and CSV round trips. One test writes to Node's Web Storage in a temporary project directory and reads the data back in a second process. Markup checks cover control types, labels, hook uniqueness, select options, and relative asset links. Browser interaction and desktop/mobile capture are separate checks managed by the parent harness.
