# Field Notes

Field Notes adapts Weekcraft’s weekly capacity planner into an assignment book for a three-person editorial research studio. Plan interviews, assign source checks and budget time for draft reviews. A new workspace opens to an empty ledger in **2026-W50**.

## Open the planner

From this directory, use Node.js 26 to start the included local server.

```sh
npm start
```

Open [the planner on port 8080](http://127.0.0.1:8080). Stop the server with Ctrl+C. Set the `PORT` environment variable to choose another port.

Any static HTTP server can serve the app. Keep `index.html`, `styles.css`, `app.js`, `planner.js` and the `assets` directory together. All scripts, styles and artwork ship with the project. The app needs no installation, account or internet connection.

## Plan an editorial week

1. Choose the planning week with **Week of**. The date above the planner shows its Monday–Sunday range.
2. Enter an assignment title, assignee, estimated hours, ISO week and status. Choose **Save assignment**. Titles can contain line breaks and up to 120 characters after trimming. Estimates can be fractional and must be greater than zero and at most 80 hours.
3. Use **Edit** to update a ledger entry or move it to another week. **Save changes** updates the entry. **Cancel edit** discards your changes to that entry. Either action returns you to any new assignment you were drafting. **Delete** asks for confirmation.
4. Combine a title search with the assignee and status filters. **Clear filters** restores the full selected week.

A new assignment defaults to the week on screen. Once you choose its **Assignment week**, you can browse or duplicate another week while keeping the draft scheduled for the week you chose.

The capacity band counts all **planned** and **active** hours in the selected week. Marking work **done** releases its estimate from the budget. Alex has 24 hours, Mei has 20 and Sam has 16, giving the studio 60 hours each week. Each person’s column shows booked hours, the weekly budget and how many hours remain or are over capacity. Filtering the ledger leaves these figures intact.

## Reuse a week

Choose **Duplicate week** to carry a research schedule forward. It copies every assignment in the selected week, including completed work and entries hidden by filters. Each copy gets a new ID, keeps its title, assignee and estimate, and starts as **planned** in the next ISO week. Original assignments retain their statuses. Copies are appended alongside any assignments already scheduled in the target week, even when titles match.

The planner opens the target week and clears all display filters. Duplicate again to carry that entire week forward another seven days. Crossing the year boundary follows the ISO calendar, so 2026-W53 advances to 2027-W01. Duplicating an empty week simply opens the next one and preserves its contents.

## Save and export

Assignments and the selected week are saved together in this browser’s localStorage. Reopen the same address, including the port, in the same browser profile to resume. Clearing the site’s data removes the saved book.

**Export CSV** downloads every assignment for the selected week, including filtered and completed entries. The filename includes the ISO week. The six columns are `id,title,assignee,week,estimate,status`. Commas, quotes and multiline titles are escaped for CSV readers. Exporting an empty week produces just the header.

## Regression tests

```sh
npm test
```

The suite uses the Node.js test runner and the same planning functions used by the interface. It covers validation, CRUD and stable IDs, combined filtering, capacity arithmetic, CSV encoding, persistence, ISO-year rollover and repeated week duplication with existing target assignments. Tests using in-memory controls exercise the editor’s save and cancel actions, draft restoration, and week navigation. They also check the capacity figures, CSV payload and full set of copied assignments when a filter hides work at year-end.

This adaptation is confined to the Field Notes application. The Weekcraft capability interface and its version 1.0.0 archive retain their original contracts.
