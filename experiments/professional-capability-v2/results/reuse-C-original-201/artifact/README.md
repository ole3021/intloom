# Field Notes

Field Notes is a weekly assignment desk for an editorial research studio. Use it to commission a fact check, balance interview and archive work across the team, and carry recurring assignments into the next issue. The first visit opens **2026-W50** with an empty assignment list.

## Open the desk

With Node.js 26, run the following command from this directory and open **http://127.0.0.1:8000/**. Stop the server with Ctrl+C.

```sh
npm start
```

Any static HTTP server can also serve the desk. Keep `index.html`, `styles.css`, `app.js`, `desk.js` and `form-validation.js` together. The browser loads its artwork, styles and JavaScript locally. The project runs without a build or package installation.

## Plan an issue

1. Choose the **Planning week**. The date beneath **Weekly desk** shows the Monday through Sunday covered by that issue.
2. Under **New assignment**, enter a title, assignee, status, week and estimate. Titles may include line breaks and can contain up to 120 characters after trimming. Estimates can be fractional, from any positive number through 80 hours. Choose a different assignment week to commission work ahead.
3. Search by any part of a title and combine the assignee and status filters. **Clear filters** restores the full list for the selected week.
4. Use **Edit** to revise an assignment or move it to another week. **Save changes** preserves its ID. **Cancel** discards the draft. **Delete** asks for confirmation using the assignment title.

**Team capacity** counts the estimated hours of every planned and active assignment in the selected week. Done assignments contribute zero. Alex has 24 hours, Mei has 20 and Sam has 16, for a total of 60 hours. At exactly 24 hours Alex is fully booked. At 25 hours Alex is 1 hour over capacity. These figures include work hidden by the list filters.

On a narrow screen, follow **View weekly assignments** beneath Team capacity to jump past the form. Use the assignee filter to review one editor’s work.

## Reuse a weekly assignment list

Use **Duplicate week** to carry a recurring research brief into the next issue. The desk copies every assignment in the selected week, including completed work and assignments hidden by filters. Each copy gets a fresh ID, retains its title, assignee and estimate, and starts as **planned**. The desk appends the copies to the following ISO week, opens that week and clears the filters.

For example, duplicating three assignments from **2026-W53** opens **2027-W01**. If an interview was already scheduled for W01, that issue now contains four assignments. The interview keeps its original status, and the three source assignments keep their original IDs and details. Clicking **Duplicate week** again copies all four W01 assignments into **2027-W02**. Duplicating an empty week advances the desk and preserves any work already scheduled there.

## Storage and export

The desk saves assignments and the selected week together in this browser's localStorage under `field-notes.weekly-desk.v1`. Reopen the same address, including its port, in the same browser profile to resume. A different origin or profile has a separate desk. Clearing site data removes the saved collection.

**Export CSV** downloads `field-notes-YYYY-Www.csv` for the selected week. It includes all statuses and assignees regardless of the current filters. The columns are `id,title,assignee,week,estimate,status`. Fields containing commas, quotation marks or line breaks are quoted, embedded quotation marks are doubled, and records use CRLF separators. An empty issue exports its header.

## Run the regression tests

```sh
npm test
```

The suite uses Node's built-in test runner. It exercises validation and edits, capacity boundaries, combined filters, exact CSV output, 52- and 53-week year transitions, append-only duplication, empty weeks and failed storage writes. A persistence test reopens a copied issue in a fresh Node process using native localStorage. Markup checks cover the form, week actions, filters and assignment controls.
