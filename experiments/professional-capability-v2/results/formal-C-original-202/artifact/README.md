# Weekcraft

Weekcraft is a local-first weekly planner for Alex, Mei and Sam. It opens on ISO week `2026-W50` (December 7–13) with an empty task list and 60 team hours available.

## Run locally

From the project directory, start the included static server with Node.js 26.

```sh
npm start
```

Open [Weekcraft on localhost](http://127.0.0.1:8000). Stop the server with Ctrl+C. Set `PORT` to choose another port. No package installation is required.

You can also use any static HTTP server. Keep `index.html`, `styles.css`, `app.js`, `planner.js`, `icons.svg` and `weekcraft.svg` together. The browser loads all scripts, styling and artwork from that directory.

## Plan a week

- Choose a planning week with the week picker or arrow buttons. The dates beneath **Weekly plan** show its Monday–Sunday range.
- Add a task with a title of 1–120 characters after trimming, an assignee, a week, an estimate greater than 0 and at most 80 hours, and a status. Fractional hours are supported. You can assign work to another week without changing the current view.
- Use **Edit** to change a task while keeping its ID. If you were entering a new task, its draft returns when you save or cancel the edit. **Delete** asks for confirmation before removing a task.
- Search by title and combine the assignee and status filters. **Clear filters** restores the complete list for the selected week.

## Capacity and export

Alex has 24 hours per week, Mei has 20 and Sam has 16. Planned and active tasks contribute their estimates to the assigned person's load. Done tasks contribute zero. Reaching capacity shows **Fully booked**. Exceeding it shows the number of hours over capacity.

**Export week** downloads `weekcraft-YYYY-Www.csv` with the columns `id,title,assignee,week,estimate,status`. Capacity summaries and export always use the full selected week, even when search or filters hide tasks. The CSV includes done tasks, quotes fields containing commas, quotes or newlines, and uses CRLF record separators. An empty week exports the header alone.

## Storage

The browser stores the task collection under `weekcraft.tasks.v1` in localStorage. Return with the same browser profile, protocol, hostname and port to access it again. Clearing site data removes the collection. Saving commits each change immediately, and open tabs on the same origin refresh when another tab saves. A failed save keeps the draft available for retry.

## Regression tests

```sh
npm test
```

The suite uses Node's built-in test runner. It checks validation boundaries, ISO week transitions, stable IDs, combined filters, fractional loads, cross-week edits, CSV escaping, storage errors and stale edits. A persistence test reopens a file-backed localStorage database in separate Node processes. Controller tests exercise draft restoration, reassignment, capacity labels and filtered-view CSV export with in-memory controls. The suite also checks field-border contrast, control markup, local asset references and the static response handler.
