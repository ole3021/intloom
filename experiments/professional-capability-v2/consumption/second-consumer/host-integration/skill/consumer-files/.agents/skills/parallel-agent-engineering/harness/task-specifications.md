# Frozen task contracts — independent V2 evaluation

Version: 1.0.0. These requirements are identical for Original, Skill and Loom. The evaluator source and its private datasets are not supplied to generating agents. Only this document and the corresponding case requirements are public. No prior experiment material was used.

All deliverables run on Node.js 26 without installing production dependencies. Source is ESM. Every project includes a useful English README and its own regression tests. Every project includes `package.json` with `"type":"module"` and a `scripts.test` command that runs its own regression tests. No network is needed at product runtime. Do not edit any external evaluation code.

## A — StreamQL relational query engine

Build a reusable query engine, parser and command-line tool for arrays of flat JSON records. Modules may be developed independently and then integrated.

Public modules:

- `src/parser.mjs`: export `parse(query)`.
- `src/engine.mjs`: export `execute(query, rows)`, returning a new array; do not mutate the input rows or their order.
- `src/cli.mjs`: `node src/cli.mjs --input FILE --query SQL`. Success prints only the JSON result array to stdout and exits 0. Failure prints `{"error":{"code":"...","message":"..."}}` to stderr and exits 1.

Grammar:

```text
SELECT (* | column [, column]* | COUNT(*) | SUM(column)) FROM data
[WHERE column (= | != | > | >= | < | <=) literal [AND ...]]
[ORDER BY column [ASC | DESC]]
[LIMIT nonnegative_integer]
```

Keywords are case-insensitive; identifiers are case-sensitive ASCII letters/underscore followed by letters/digits/underscore. Whitespace is flexible; one optional trailing semicolon is accepted. Literals are finite signed integers/decimals, booleans, null, or single-quoted strings with doubled apostrophes as escapes. The only table is `data`. Do not execute JavaScript or accept trailing tokens, OR, joins or mixed aggregate/nonaggregate projections.

`parse()` returns this exact shape (null for omitted order/limit, [] for no predicates):

```json
{"select":[{"kind":"column","name":"title"}],"table":"data","where":[{"column":"score","op":">=","value":3}],"orderBy":{"column":"score","direction":"DESC"},"limit":2}
```

Projection alternatives are `[{"kind":"star"}]`, `[{"kind":"count"}]`, or `[{"kind":"sum","name":"score"}]`. No aliases. An omitted order direction is `ASC`.

Semantics:

- Validate that rows is an array of non-null plain JSON records. Invalid SQL raises an Error with `code="SQL_PARSE_ERROR"`; invalid input/data types raise `QUERY_TYPE_ERROR`.
- Unknown columns (absent from every input row) raise `UNKNOWN_COLUMN`, including WHERE/ORDER BY/aggregate/projection. On an empty input array, queries return empty rows or their empty aggregate without unknown-column rejection.
- Missing fields are treated as null. Projection includes requested keys with null for missing values. `*` preserves each row's actual fields in a copied record.
- `=` and `!=` compare primitive values strictly after missing becomes null. Ordering comparisons return false if either value is null or the types differ; otherwise numbers compare numerically and strings lexically. Booleans do not support ordering comparisons.
- Apply WHERE, then stable ORDER BY, then projection and LIMIT. Null/missing values sort last in both directions. Among non-null values, all compared values must share a numeric or string type; mixed/boolean/object sort values raise `QUERY_TYPE_ERROR`.
- COUNT(*) counts filtered rows and returns `[{"count":N}]`. SUM(column) sums non-null numeric filtered values and returns `[{"sum":N}]`; empty sum is 0 and any nonnumeric non-null value raises `QUERY_TYPE_ERROR`. LIMIT applies to the one aggregate row too. ORDER BY with an aggregate is invalid SQL.
- Negative/decimal LIMIT, unterminated strings, unknown tables and malformed/trailing SQL raise SQL_PARSE_ERROR.

Provide at least one meaningful parser test, engine test and CLI test. Acceptance additionally checks cross-module integration, empty data, stable ordering, malformed input and immutability.

## B — LedgerIssue persistent issue tracker

Build a persistent issue tracker with a machine-consumable CLI, developed incrementally across fresh agent sessions. Every operation is a separate OS process.

Public command: `node src/cli.mjs --store FILE --request JSON`.

Success: stdout `{"ok":true,"data":VALUE}`, exit 0. Error: stdout `{"ok":false,"error":{"code":"...","message":"..."}}`, exit 1. No other stdout. Missing store means an empty database; mutations create its parent directories. Persisted state is JSON and must survive restarts. Use atomic replacement when mutating. Invalid requests/imports must leave previously stored data unchanged.

Issue shape: `{id,title,status,priority,dependsOn}`. IDs are monotonic `I0001`, `I0002`, etc.; deleted IDs are never reused. `title` is trimmed, 1–120 characters. Status is `open | in_progress | done`, default open. Priority is `low | normal | high`, default normal. `dependsOn` is a unique array of existing issue IDs, default []. An issue is blocked if any dependency has status other than done. `list` returns a computed boolean `blocked` on every issue; other operations return the core issue fields.

Requests:

```json
{"action":"add","title":"Write parser","priority":"high","dependsOn":[]}
{"action":"list","status":"open","priority":"high","query":"parser"}
{"action":"update","id":"I0001","changes":{"title":"New title","status":"in_progress","priority":"low","dependsOn":[]}}
{"action":"delete","id":"I0001"}
{"action":"export"}
{"action":"import","data":{"version":1,"nextId":3,"issues":[{"id":"I0001","title":"A","status":"done","priority":"normal","dependsOn":[]},{"id":"I0002","title":"B","status":"open","priority":"high","dependsOn":["I0001"]}]}}
```

- `add`/`update` return the resulting issue; `delete` returns `{"deleted":ID}`. `list` returns issues in ascending ID order; filters are conjunctive, query is a case-insensitive title substring, and missing filters match all.
- `export` returns `{version:1,nextId,issues}` with core issue fields only, preserving the future ID counter. `import` validates the entire export object then replaces the store; returns `{"imported":N}`. Require version 1, unique correctly formatted IDs, a nextId greater than all IDs, valid fields/dependencies and no dependency cycles. Do not merge partially.
- A dependency may not refer to the issue itself or create a cycle (`DEPENDENCY_CYCLE`). A missing referenced/target issue is `NOT_FOUND`. Invalid fields, malformed JSON, unknown actions and invalid import shape are `INVALID_INPUT`. Setting an issue to done while a dependency is not done is `BLOCKED`. Deleting a referenced issue is `REFERENCED`. Invalid preexisting store JSON is `CORRUPT_STORE` and must not be overwritten.
- Already-done dependent issues prevent reopening their completed dependency (`BLOCKED`), maintaining the invariant that every done issue has only done dependencies. Imports enforce the same invariant.
- Unknown request fields may be ignored, but invalid known fields must be rejected. Duplicate dependency IDs are INVALID_INPUT.

Use a structured feature list initialized to failing, persist progress after each development session, and make claims of completion only after functional checks. Runtime's process result, the coding agent's claim and independent functional acceptance are separate facts.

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

## Independent success rule and exclusions

For A/B, independently verified functional success means every registered blackbox assertion passes. C's functional success likewise requires every browser assertion; subjective scores are reported separately and never used to replace missing functional evidence. Source-quality and visual judgements are not inferred from test pass rate. Generated project's self-tests, framework tests, smoke runs, real model runs and reruns of these deterministic tests receive distinct labels.

Not measured by these task tests: concurrent edits from two human users, hostile network security, OS crash atomicity guarantees, million-row performance, calendar timezone conversion, WCAG conformance certification, or real external publication. Do not claim these properties.
