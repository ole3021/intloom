# Weekcraft

Weekcraft is a local-first weekly task ledger for Alex, Mei and Sam. It opens on **2026-W50** (December 7–13) with an empty plan.

## Run locally

With Node.js 26, run `npm start` in this directory and open **http://127.0.0.1:4173**. To use another port, run `PORT=8080 npm start`. No package installation is needed.

You can also serve this directory with any static HTTP server. Keep `index.html`, `styles.css`, `app.js`, `planner.js` and `mark.svg` together. All assets are local and the page uses system fonts.

## Plan a week

- Enter a title, assignee, ISO week, estimate and status in **New task**, then choose **Add task**. Estimates can be fractional and must be greater than zero and at most 80 hours. Titles can span lines and must contain 1–120 characters after trimming.
- Use **Week of** to switch the ledger. A task may be added to a different week. A partly entered task keeps its chosen week as you browse.
- Use the pencil on a task to edit it. Activating that pencil again returns focus to your draft if the saved task is unchanged. **Save changes** can move it to another person or week while retaining its ID. **Cancel** discards the edit. The trash button asks for confirmation before deletion.
- Search titles without regard to case, and combine the assignee and status filters. **Clear filters** restores the whole selected week.
- The capacity band counts every planned and active hour in the selected week. Done tasks free their hours. Alex has 24 hours, Mei 20 and Sam 16, for 60 team hours. Each person’s balance shows free hours, full capacity or hours over capacity.
- **Export CSV** downloads the entire selected week, including done and filtered-out tasks. The filename includes the ISO week. The CSV includes stable IDs, preserves multiline titles and escapes quotes and commas. An empty week produces the header alone.

## Storage

Weekcraft saves the complete task collection in the browser’s localStorage under `weekcraft.ledger.v1`. Use the same browser profile and server address (including port) to return to your ledger. Clearing site data removes saved tasks. Updates refresh other open tabs on the same origin. If a save fails, the form keeps your draft.

## Regression tests

Run `npm test` on Node.js 26. The offline suite exercises validation, ISO week boundaries, CRUD and stable IDs, fractional capacity calculations, combined filters, CSV escaping, storage errors and static resource delivery. It also writes and reloads a task in two fresh Node processes using native Web Storage and a temporary storage file inside the project.

### Parent browser capture

Use a fresh ledger. The following checks describe the expected states for the next desktop and 390 px captures.

1. In W50, add **Layout review** (Alex, 24 h, planned), **Proof** (Alex, 0.5 h, active), **Layout notes** (Mei, 8 h, done) and **Type studies** (Sam, 6 h, planned). Add **Handoff** (Alex, 4 h, planned) to W51. Record the W50 card IDs. At 390 px, capture Alex at 24.5 / 24 h with 0.5 h over capacity and the team at 30.5 / 60 h. Compare the three meter track bounds and check for horizontal scrolling.
2. Tab to **Edit Layout review** and press Enter. Change the title to **Uncommitted revision** and the estimate to **12**. Use Shift+Tab to return to the same pencil and press Enter again. Capture the draft values and the focused title field. Tab to **Cancel** and press Space. Record the focused control, row title, estimate and ID. Expect focus on **Edit Layout review**, the original 24 h and the original ID.
3. Open **Edit Proof**, enter a zero estimate and submit. Capture the inline error and record focus on the estimate field with the draft still visible. Check that Alex is at 24.5 h and the team at 30.5 h across four tasks.
4. In that draft, restore the 0.5 h estimate, select **Done** and save. Record focus on **Edit Proof**, the updated status and the row ID. Capture Alex at 24 / 24 h with “At capacity”, Mei at 0 / 20 h, Sam at 6 / 16 h and the team at 30 / 60 h.
5. Search for **LAYOUT** and filter to **Alex** and **Planned**. Record the visible title, “Showing 1 of 4 tasks” and the weekly loads. Switch the status filter to **Done** to capture “No matching tasks”, then restore **Planned**.
6. With only **Layout review** visible, activate **Export CSV**. Record the actual downloaded filename, open the file and record the header and all parsed rows, including IDs. Expect `weekcraft-2026-W50.csv` with header `id,title,assignee,week,estimate,status` and four W50 rows. Compare each field with the saved ledger, including **Proof** at 0.5 h with status `done`. **Handoff** belongs only to the W51 export.
7. Add a W50 active task for Alex at `1e-15` hours. Check that Alex's load reads `24.000000000000001`, the excess reads `0.000000000000001 h over capacity`, and the team load reads `30.000000000000001`. At 390 px, verify that these figures remain legible and the three tracks still align.
