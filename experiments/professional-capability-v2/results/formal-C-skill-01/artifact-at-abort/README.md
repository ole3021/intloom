# Weekcraft

Weekcraft is a local-first weekly planner for Alex, Mei and Sam. The capacity panel shows who has hours available as you add, reassign or finish tasks. The planner opens on ISO week `2026-W50` with an empty task collection.

## Run locally

With Node.js 26, run this command from the project directory.

```sh
npm start
```

Open [the local planner](http://127.0.0.1:4173). The included server binds to the loopback interface. Set `PORT` to choose another port. You can also serve the project directory with any static HTTP server that serves JavaScript modules.

The application uses local HTML, CSS, JavaScript and artwork. It runs without a build step, package installation or internet connection.

## Plan a week

1. Choose the **Viewing week** or use its arrow buttons to move one week in either direction.
2. Enter a title, assignee, task week, estimate and status in **Add task**. Titles can include line breaks and must contain 1–120 characters after trimming. Estimates accept decimal hours greater than zero and up to 80.
3. Use **Edit** to change a task or move it to another week. If you switch to editing another task, reopening the first task restores your draft, even when both tasks have the same title. Drafts stay in the current page until you save, cancel, delete the task or reload. **Cancel** discards the current edit, restores any pending add form and returns focus to the task’s edit action when visible. **Delete** asks for confirmation.
4. Search by title and combine assignee and status filters. **Clear** restores all tasks in the viewing week. An unsaved form stays available while you filter the list.

### Capacity and export

| Team member | Weekly capacity |
| --- | ---: |
| Alex | 24 h |
| Mei | 20 h |
| Sam | 16 h |
| **Team** | **60 h** |

Planned and active tasks contribute their estimates to the selected week's load. A done task contributes zero. Each person’s balance shows the remaining hours, exact capacity, or excess hours. The team total sums the three loads. Display filters leave these calculations intact.

**Export CSV** downloads `weekcraft-<week>.csv` with all tasks in the selected week, including done tasks and tasks hidden by filters. The columns are `id,title,assignee,week,estimate,status`. Records use CRLF separators, and fields with commas, quotes or newlines are quoted with doubled internal quotes. An empty week exports just the header.

### Storage

Successful writes save the complete collection under `weekcraft.tasks.v1` in browser localStorage. Tasks survive reloads and reopening the same site in the same browser profile. The protocol, hostname and port identify the storage origin. Changing the origin or browser profile opens a separate collection. Clearing site data removes that origin’s tasks.

The planner refreshes when another tab changes the collection. Failed writes leave the form available so you can retry.

## Regression tests

Run the Node suite with the built-in test runner.

```sh
npm test
```

It covers title and estimate boundaries, ISO week transitions, stable IDs, storage failures, combined filters, exact fractional-hour arithmetic, CSV escaping and local HTTP asset delivery.

For the browser suite, start a second local server on a fresh test origin.

```sh
PORT=4174 npm start
```

Open [the browser regressions](http://127.0.0.1:4174/tests/browser.html) and choose **Run browser tests**. Its first submission books Alex for 26 active hours in W50 with filters clear. The page reports the submitted values and the card ID and load before and after reload. The suite also checks the responsive header mark, edit drafts across task switches, field errors and focus, both deletion choices, and the filename and bytes on the generated download link. It requires unused task storage and removes its own collection after a successful run.

## Layout previews

The screenshots show the same five tasks entered through the form at desktop and mobile widths. [Desktop preview](screenshots/desktop.png) · [390px mobile preview](screenshots/mobile.png)

The first-save captures show the reloaded planner after adding one active, 26-hour task for Alex. [Desktop first save](screenshots/first-save-desktop.png) · [390px first save](screenshots/first-save-mobile.png)
