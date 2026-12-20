# Weekcraft

Weekcraft is a local weekly planning desk for Alex, Mei and Sam. Use it to see who has room for another assignment and how moving or completing a task changes the team's load.

## Run locally

From this directory, use Node.js 26 to start the included static server.

```sh
npm start
```

Open **http://127.0.0.1:8000**. To use another port, run `PORT=8080 npm start`. You can also serve this directory with any static HTTP server. The browser loads the HTML, CSS, JavaScript and icons from that server. No installation, build, account or external connection is required.

## Plan a week

A new workspace opens in **2026-W50** with an empty task list. Pick a planning week or use the arrows to move one ISO week at a time. Enter a task title, assignee, week, status and estimate, then choose **Save task**. Titles may span lines and contain up to 120 characters after trimming. Estimates accept fractions above zero, up to and including 80 hours.

Use **Edit** to reassign a task, move it to another week or mark it done. **Save changes** keeps its ID and list position. **Cancel** discards the edit and returns focus to the task's Edit button when it is visible. If you were drafting a new task, its fields are restored when you finish editing. **Delete** asks for confirmation. The week in a task draft can differ from the week on screen.

### Capacity and filters

Alex has 24 hours each week, Mei has 20 and Sam has 16. Each person's load includes every **planned** and **active** task assigned to them in the selected week. **Done** tasks contribute zero hours. The band shows hours free, at capacity or hours over capacity for each person. Team load uses the same rule across all 60 available hours.

Title search ignores case. Assignee and status filters combine with it. **Clear filters** restores the full weekly list. Filtering affects the list and its count only.

### Storage and export

The complete task collection lives in the browser's localStorage under `weekcraft.tasks.v1`. The last viewed week is stored separately under `weekcraft.view-week.v1`. Reloading or returning to the same origin and browser profile restores the workspace. Changing the host, protocol, port or profile opens a separate storage area. Clearing site data removes saved tasks. Form drafts are temporary until saved.

**Export CSV** downloads every task for the selected week, including done tasks and tasks hidden by filters. The UTF-8 file is named for the ISO week and has the columns `id,title,assignee,week,estimate,status`. An empty week exports the header. Record separators are CRLF, and quoted fields preserve commas, quotes and embedded line breaks.

## Regression tests

```sh
npm test
```

The tests use Node's built-in test runner. They exercise validation, ISO week boundaries, storage persistence across fresh processes, stable IDs, fractional capacity boundaries, combined filters, editing, moving, deleting and CSV encoding. An in-memory DOM fixture runs the editor and capacity handlers to check draft restoration, focus and overload labels. Static checks cover the page's controls and local assets. Browser interaction and screenshot checks run separately in the parent harness.
