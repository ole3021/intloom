# Weekcraft

Weekcraft is a local-first weekly capacity planner for Alex, Mei, and Sam. The capacity panel shows how much work each person has and how many hours they can still take. Assign, move, or complete a task to update the plan immediately.

## Run locally

With Node.js 26, start the included static server from this directory.

```sh
npm start
```

Open [Weekcraft on port 8000](http://127.0.0.1:8000/). To use another port, run `npm start -- 8080`. The app also runs on any static HTTP server that serves this directory and supports JavaScript modules. All scripts, styles, and artwork are local. No build step, package installation, or internet connection is needed.

## Plan a week

The first visit opens an empty plan for **2026-W50**. Use the week field or arrow buttons to navigate. The date below the heading gives the Monday-to-Sunday range.

- Enter a title, choose an assignee and week, enter estimated hours, and select a status. A fresh form follows the week in view. Once you start a draft or choose its task week, browsing other weeks keeps that draft in its chosen week. A title can contain up to 120 characters after trimming its edges. Hours can be fractional and must be greater than zero and at most 80.
- Choose **Edit** on a task to change it. **Save changes** updates the same record, including when moving it to another week. **Cancel** discards the changes to that record. Selecting a different row while you have unsaved changes asks whether to discard them. Dismissing the prompt keeps the draft open. If you had started a new task, its fields return when you finish or cancel the edit. **Delete** asks for confirmation.
- Search titles and combine the assignee and status filters. **Clear filters** restores the full list for the viewed week. On smaller screens, **Add task** beside the task count takes you directly to the editor.

| Team member | Weekly capacity |
| --- | ---: |
| Alex | 24 h |
| Mei | 20 h |
| Sam | 16 h |
| **Team** | **60 h** |

Planned and active estimates count toward load. Done tasks stay in the plan and contribute zero hours. A person with exactly their weekly limit shows **At capacity**. Above the limit, the panel shows the excess in hours. Display filters affect only the task list.

**Export CSV** downloads every task for the selected week, including completed tasks and tasks hidden by filters. The filename includes the ISO week. The file uses CRLF record boundaries and quotes fields containing commas, quotation marks, or line breaks.

## Storage

Tasks across all weeks and the last viewed week are stored in the browser’s localStorage. Reopen the same address in the same browser profile to continue. Different origins, including different ports, have separate plans. Clearing the site’s browser data removes its saved plan. The app reports failed writes and retains the draft for another attempt.

## Regression tests

Run the Node test suite from the project root.

```sh
npm test
```

It covers validation, ISO week boundaries, stable IDs, persistence failures, combined filters, fractional capacity calculations, CSV round trips, and the HTTP responses for the application files.

To exercise the actual browser controls, start another instance on a fresh port.

```sh
npm start -- 8001
```

Open [the browser regression suite](http://127.0.0.1:8001/tests/browser.html) and choose **Run browser checks**. The suite exercises the form, reloads the planner, checks combined filters and capacity, inspects the generated CSV download, and measures a 390 px viewport. It requires an origin with no saved Weekcraft data and cleans up its temporary records afterward.

The latest captures show “Plan the December rollout” after a reload. Its 26 planned hours put Alex 2 hours over capacity for 2026-W50. The replay records the submitted fields, save outcome and stored ID alongside the earlier failed observation. [Desktop capture](evidence/05.png) · [390 px capture](evidence/06.png) · [Save replay](evidence/save-replay.json)
