# Field Notes

Field Notes is a weekly assignment desk for a three-person editorial research studio. Use it to book interviews, allocate fact-checking hours, and carry a reporting schedule into the following week.

## Open the desk

From this directory, run the included static server with Node.js 26.

```sh
npm start
```

Open **http://127.0.0.1:8080**. To use another port, set `PORT` before starting the server. You can also serve the directory with any static HTTP server. The page loads its JavaScript modules, stylesheet, and artwork locally. There is no install step.

A fresh desk opens at **2026-W50**, December 7–13, with an empty ledger. Assignments and the selected week are saved together in the browser’s localStorage under `field-notes.assignment-desk.v1`. Return to the same browser profile, address, and port to reopen your desk. Each browser profile has its own copy. Clearing site data removes its saved desk.

## Plan an editorial week

Choose a planning week, then enter an assignment title, assignee, estimate, assignment week, and status. A title can contain up to 120 characters after trimming. Estimates accept fractional hours above zero and up to 80. Scheduling something for another week files it directly in that week’s ledger.

Use **Edit** to revise or move an assignment. **Cancel edit** discards the draft and keeps the saved assignment. **Delete** asks for confirmation. Search titles without regard to case and combine the search with the assignee and status filters. **Clear filters** restores the full weekly ledger.

| Researcher | Weekly capacity |
| --- | ---: |
| Alex | 24 h |
| Mei | 20 h |
| Sam | 16 h |
| **Team** | **60 h** |

Weekly capacity adds the estimates of every **planned** and **active** assignment in the selected week. Marking an assignment **done** releases its booked hours. Each researcher’s meter shows remaining hours, an exact capacity booking, or the amount over capacity. Filtering the ledger leaves these totals intact.

## Reuse a reporting schedule

Suppose the final week of 2026 includes a source interview, a transcript check, and a completed archive review. Select **2026-W53** and click **Duplicate week**. The desk opens **2027-W01** with a fresh, **planned** copy of each assignment. Every copy receives its own ID and keeps its title, assignee, and estimate.

Duplication includes completed assignments and everything hidden by search or filters. Copies are appended alongside any work already in the destination week. The originals and the preexisting assignments retain their IDs and statuses. The desk clears all three display filters so the whole destination week is visible, then remembers that selection across reloads.

Click **Duplicate week** again to copy the entire W01 schedule into W02, including work that was already in W01. Duplicating an empty week advances the picker and clears the filters while preserving all saved assignments. The destination is always the next ISO week, including when a year ends in week 52.

## Export a weekly ledger

**Export CSV** downloads `field-notes-YYYY-Www.csv` for the selected week. It includes every status and ignores display filters. Columns are `id,title,assignee,week,estimate,status`. The file uses CRLF record separators and quotes values containing commas, quotes, or line breaks. An empty week produces the header alone.

## Run the regression suite

```sh
npm test
```

The dependency-free Node tests cover validation, stable IDs, edits and deletions, reopening saved records, capacity, combined filters, CSV escaping, failed writes, and week duplication through ISO-year boundaries. They also exercise the static server’s HTTP handling in memory and check the page’s control markup. Browser rendering and interaction checks run separately in the parent harness.
