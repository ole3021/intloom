# Weekcraft

Weekcraft is a local weekly planner for Alex (24 hours), Mei (20 hours), and Sam (16 hours). Open a week to see who has time available, assign a task, and see the balance update. The first plan is empty and opens at ISO week `2026-W50`.

## Run locally

With Node.js 26 installed, run this command from the project directory.

```sh
npm start
```

Open **http://127.0.0.1:8000/**. Stop the server with Ctrl+C. Set `PORT` to use another port. The included server listens on the loopback interface.

You can also serve this directory with any static HTTP server that serves JavaScript modules with a JavaScript MIME type. Keep `index.html`, `weekcraft.css`, `icons.svg`, `app.js`, and `planner.js` together. Asset paths are relative so the planner can run in a subdirectory. The app uses local assets and system fonts. No dependency installation, build, account, or external service is required.

## Plan a week

- Use **Viewing week** or the arrow buttons to navigate. The date range shows the Monday through Sunday covered by the selected ISO week.
- Give a task a title, assignee, estimate, week, and status. Estimates accept fractional hours above zero and up to 80. Titles can contain line breaks and up to 120 characters after trimming.
- **Add task** saves the entry to its task week. You can schedule a task for a different week while keeping your current view.
- **Edit** opens the saved task in the form. Selecting **Edit** again on that task returns focus to its title and keeps your draft. If you change a field and select **Edit** on another task, the planner asks whether to discard your changes. **Save changes** keeps the task’s ID and updates the plan. **Cancel** discards the draft. **Delete** asks for confirmation.
- Changing the viewing week keeps an open edit in place. Save or cancel the edit to start a new task in the week you’re viewing. On smaller screens, **View weekly tasks** at the bottom of Team capacity jumps over the form to the task list.
- Search matches part of a title regardless of case. The assignee and status filters combine with the search. **Clear** restores the complete task list for the selected week.

The capacity panel counts every planned or active task in the selected week. Done tasks release their hours. Each person has a scheduled-hours figure, a weekly limit, and a remaining-hours or overage label. The team total compares those scheduled hours with the roster’s combined 60 hours. Filtering the list leaves these figures intact.

## Storage and CSV

Tasks from all weeks are saved together under `weekcraft.tasks.v1` in the browser’s localStorage. Reopen the planner at the same origin (scheme, host, and port) in the same browser profile to recover them. Clearing site data removes the saved tasks. Drafts and display filters last for the current page session.

Choose **Export CSV** to download `weekcraft-YYYY-Www.csv` for the selected week. The file includes done tasks and tasks hidden by search or filters. It uses UTF-8, CRLF record separators, and the columns `id,title,assignee,week,estimate,status`. Quotes, commas, and line breaks in titles are escaped. An empty week exports the header.

## Regression tests

```sh
npm test
```

The tests run on Node.js 26 using its built-in test runner. They exercise validation, ISO week boundaries, stable-ID edits, deletion, storage failures, filtering, decimal capacity limits, and CSV output. A persistence test saves, reloads, edits, and deletes tasks in separate Node processes using a disposable file-backed localStorage inside the project. Static checks cover labeled native controls, task-card hooks, and relative asset references.
