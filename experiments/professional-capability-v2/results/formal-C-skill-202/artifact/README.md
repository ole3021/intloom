# Weekcraft

Weekcraft is a local-first weekly capacity planner for Alex (24 hours), Mei (20 hours) and Sam (16 hours). It opens to ISO week `2026-W50`, December 7–13, 2026, with an empty task list on first use.

## Run locally

With Node.js 26 installed, run the following command from the project directory.

```sh
npm start
```

Open [Weekcraft on localhost](http://127.0.0.1:8000/). Use `PORT=8080 npm start` to select another port. The development server binds to the loopback interface. The application also works on any static HTTP server that serves its HTML, CSS, JavaScript modules and SVG assets together. All assets are local. No installation or build step is required.

## Plan a week

- Use **Planning week** or the adjacent arrows to choose a week. Its date range appears beneath the page title. A new task defaults to the displayed week. Once you choose a **Task week**, browsing other weeks keeps your choice.
- Enter a task title, assignee, estimate, task week and status, then select **Add task**. A trimmed title can contain 1–120 characters, including internal line breaks. An estimate can be any positive number up to 80 hours. The task week can differ from the week on screen.
- The capacity strip counts planned and active hours. Completed tasks stay in the list. Each person’s balance shows available hours, an exact fit, or the number of hours over capacity. The team total uses all 60 hours of weekly capacity.
- Search for part of a title and combine it with either filter. **Clear filters** restores the full weekly list. Filtering affects the list alone.
- The pencil opens a saved task for editing. **Save changes** updates that task and **Cancel** discards those edits. Either action brings back any unfinished Add form. The trash button asks for confirmation before deleting.
- **Export CSV** downloads every task in the selected week, including completed tasks and records hidden by filters. An empty week produces a header-only CSV file.

## Local storage

Saved tasks live in the browser’s localStorage under `weekcraft.tasks.v1`. They survive reloads and are shared between tabs on the same origin. Use the same browser profile, hostname and port to reopen the same collection. Clearing site data removes it. A fresh page starts at the default planning week with clear filters. Unsaved form drafts last for the current page session.

## Regression tests

```sh
npm test
```

The suite runs with the built-in Node.js test runner. It covers task validation, ISO week boundaries, stable identity, updates and deletions, combined filters, decimal capacity arithmetic, weekly CSV contents, and local page assets and control hooks. A persistence test reopens Node’s file-backed Web Storage in fresh processes using a temporary directory inside the project.

The interaction tests exercise the handlers in `app.js` with in-memory form and storage adapters. They check draft restoration, week navigation, validation recovery using Node’s Web Locks, and the CSV Blob and filename passed to the download link. Calculation and CSV logic live in `planner.js`, and collection reads and writes live in `storage.js`.
