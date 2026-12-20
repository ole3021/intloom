# Weekcraft

Weekcraft is a weekly capacity planner for Alex, Mei and Sam. It opens to ISO week `2026-W50` with an empty task list. Use it to assign work, see available hours and spot an overloaded teammate.

## Run locally

With Node.js 26, run these commands from the project directory. All application code, icons and artwork ship with the project. No install step or internet connection is needed.

```sh
npm start
```

Open **http://127.0.0.1:8080**. Stop the server with Ctrl+C. To use another port, set the `PORT` environment variable. You can also serve `index.html`, `styles.css`, `app.js`, `capacity-view.js`, `planner.js` and the `assets/` directory together through any static HTTP server.

## Plan a week

- Choose a planning week with the picker or the previous and next buttons. The date beneath the heading gives its Monday–Sunday range.
- Enter a title, assignee, estimate, destination week and status, then choose **Add task**. Titles can span lines and must contain 1–120 characters after trimming. Estimates accept fractions and must be greater than zero and at most 80 hours.
- Use the pencil in a task row to edit it. **Save changes** updates the original task, including when you move it to another week. **Cancel** discards the edits. If you were adding a new task, its draft returns to the form after either action. The trash button asks for confirmation before deleting the task.
- Search titles and combine assignee and status filters to narrow the task list. **Clear filters** restores all rows for the selected week.

## Read capacity and export data

Alex has 24 hours per week, Mei has 20 and Sam has 16, for 60 team hours. Each person's booked hours include every planned and active task in the selected week. Done tasks contribute zero. The balance below each bar shows available hours, hours over capacity, or “At capacity” at the exact limit. Weekly utilization is the team's booked share of those 60 hours.

Capacity and **Export CSV** both use the full selected week regardless of list filters. Export includes done tasks and downloads `weekcraft-<ISO-week>.csv` with an ID, title, assignee, week, estimate and status for each task. An empty week exports just the header.

## Storage

Changes are saved to this browser's localStorage under `weekcraft.tasks.v1`. Return to the same browser profile, address and port to reopen your plan. Clearing site data removes it. Other tabs on the same origin receive saved changes. A CSV download provides a portable copy of a week.

## Run regression tests

```sh
npm test
```

The suite uses Node's built-in test runner. It exercises validation, ISO week boundaries, stable IDs, persistence across fresh storage sessions, edits and deletes, combined filters, capacity math and CSV round trips. Interface checks cover the static form and filter hooks and the local assets they reference. Desktop and mobile rendering and native browser controls need a real browser for verification.
