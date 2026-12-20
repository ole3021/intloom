# Frozen task contracts — independent V2 evaluation

Version: 1.0.0. These requirements are identical for Original, Skill and Loom. The evaluator source and its private datasets are not supplied to generating agents. Only this document and the corresponding case requirements are public. No prior experiment material was used.

All deliverables run on Node.js 26 without installing production dependencies. Source is ESM. Every project includes a useful English README and its own regression tests. Every project includes `package.json` with `"type":"module"` and a `scripts.test` command that runs its own regression tests. No network is needed at product runtime. Do not edit any external evaluation code.

## C — Weekcraft capacity-planning Web application

Build a polished local-first weekly team planning app. Deliver `index.html` plus local CSS/JS files, runnable through any static HTTP server. No remote assets, frameworks or production dependencies. No seed tasks; initially empty tasks with useful empty-state guidance. The fixed roster is Alex (24 hours/week), Mei (20), Sam (16). Default selected week is `2026-W50`.

Each task has a stable generated ID, trimmed title (1–120 chars), assignee, ISO week, numeric estimate (>0 and <=80), and status `planned | active | done`. Tasks persist in localStorage and survive reloads. A task may belong to another week. CRUD must work; validation prevents blank titles and invalid estimates.

The product must provide:

- Add/edit/delete task controls, useful errors, and cancelling edits without data loss.
- Selected-week view, case-insensitive title search, assignee/status filters, and clear filters. Filters combine. All task data persists even when filtered out.
- Capacity summary for each person in the selected week: load is estimated hours of all non-done tasks, independent of search/assignee/status display filters. Mark overload when load exceeds capacity, including textual state and numbers. Team load is the sum of those loads; total capacity is 60.
- CSV export of all tasks in the selected week, independent of display filters. Header exactly `id,title,assignee,week,estimate,status`; RFC4180 escaping for commas/quotes/newlines. Download extension `.csv`.
- Clear visual hierarchy, readable type, coherent spacing/colors, visible keyboard focus, accessible field labels, semantic buttons, task state feedback and a responsive 390px mobile layout without horizontal page scrolling.

Automation interface (visual design and wording otherwise free):

| Element | Required `data-testid` and semantics |
| --- | --- |
| Task form | `task-form`; form fields `title-input`, `assignee-input` (native select Alex/Mei/Sam), `week-input` (week), `estimate-input` (number), `status-input` (native select planned/active/done) |
| Save/cancel | `save-task`, `cancel-edit` (visible while editing) |
| Week selector | `view-week` (input type week) |
| Filters | `search-input`, `filter-assignee` (native select all/Alex/Mei/Sam), `filter-status` (native select all/planned/active/done), `clear-filters` |
| Tasks | one `task-card` per visible task, `data-task-id` attribute; within each card `task-title`, `task-estimate`, `task-assignee`, `task-status`, `edit-task`, `delete-task` |
| Capacity | `capacity-Alex`, `capacity-Mei`, `capacity-Sam`, each with numeric `data-load`, `data-capacity`, boolean-string `data-overloaded`; human-readable contents must agree |
| Team | `team-capacity` with `data-load` and `data-capacity` |
| Export/errors | `export-csv`; `validation-error` visible on invalid form input |

Deleting may use native confirm; tests accept it. Editing may use the existing form or a modal but the same field hooks must identify the active form. Required selectors must be unique except repeated task-card and its child hooks. Do not hide required content solely for tests.

Planner, Generator and Evaluator have separate fresh contexts, structured handoffs, a shared quality rubric and at least one evaluate→correct decision. An evaluator may recommend acceptance without unnecessary changes when evidence meets the rubric. A later generator gets only its task and evaluation feedback, never another group's artifacts.

Additional task requirements:
Apply the Weekcraft engineering capability to a new editorial research studio called Field Notes, with editorial task language and a coherent visual identity. Preserve every baseline functional contract and data-testid selector. Add a visible semantic button with data-testid="duplicate-week" and an accessible label explaining that it duplicates the selected week into the next week. On activation, copy ALL tasks belonging to the currently selected week, independently of search/assignee/status display filters, into the immediately following ISO week (including correct ISO-year rollover, for example 2026-W53 to 2027-W01). Give every copy a fresh unique ID; preserve its title, assignee and estimate; set its week to the target week and its status to planned. Leave all original tasks and any preexisting target-week tasks unchanged. Append copies rather than replacing target data. Then select the target week and clear display filters so the duplicated work is visible. Persist the change to localStorage. A second click operates on the now-selected week and advances again. Duplicating an empty week simply advances the selected week without deleting data. Explain the editorial reuse and duplicate-week behavior in the English README and add regression tests. The capability's external interface and version 1.0.0 archive remain unchanged; only the generated product implements this new task input.