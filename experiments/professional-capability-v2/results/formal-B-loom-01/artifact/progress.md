# LedgerIssue development log

## 2026-12-10 — Initializer session

The clean checkout supplied the public contract in `TASK.md` and an ESM package with a working `npm test` script. This session added the feature checklist, setup script, English usage guide and Node regression scaffold. Product implementation starts in the next session.

### Observed checks

| Check | Result |
| --- | --- |
| `./init.sh` | Exit 0 on Node v26.13.0. The feature checklist parsed and passed its structure and unique-ID checks. |
| Initial flag inspection | 35 features, each with `passes` set to `false`. |
| `npm test` | Exit 1. Seven tests ran. The checklist test passed. All six CLI tests failed on their first invocation because Node could not find `src/cli.mjs`. |

The CLI cases exercise the empty store, cross-process CRUD and ID allocation, malformed request JSON, rejected import rollback, reopening a completed prerequisite, and corrupt JSON preservation. They remain enabled so the same command will show which cases start passing as the implementation grows.

**Completion claimed by this session** — Initializer artifacts only. All product features are open.

**Independent functional acceptance** — No result available.

### Starting the next session

1. Run `./init.sh` and `npm test` from the project root. Compare the results with the baseline above.
2. Start with `cli-protocol`, `cli-input` and `store-empty` in `feature-list.json`. The empty-database and malformed-JSON tests give short feedback loops. Then add atomic persistence and the issue lifecycle.
3. Add regression cases for the checklist items as you implement them. Several checks span multiple actions. Mark an item passing only when its full check succeeds.
4. Append a dated entry here with the feature IDs worked on, files changed, commands run, process results, evidence for any completion claims, and the remaining work. Record an independent acceptance result only when one is supplied.

## 2026-12-11 — CRUD and persistent storage session

Implemented `add`, `list`, `update` and `delete` for independent issues in `src/cli.mjs` and `src/issues.mjs`. Requests validate titles, IDs, status, priority, dependency array shape and list filters. A nonempty dependency list is rejected until graph validation is available. Titles are measured in Unicode code points after trimming.

`src/store.mjs` stores `{version:1,nextId,issues}` as UTF-8 JSON. Mutations hold a per-store writer lock across read, edit and replacement. They flush a new sibling file, rename it over the old path and sync the directory on POSIX. Node's built-in SQLite module supplies the OS lock on an empty sibling file. Readers only open the JSON. `src/errors.mjs` defines the structured errors shared by these modules.

Added `tests/crud.test.mjs` and `tests/storage.test.mjs`. The initializer tests still run their original assertions and share subprocess helpers in `tests/cli-helpers.mjs`. Updated the README examples to exercise the available commands.

### Observed checks

| Check | Result |
| --- | --- |
| Initial `./init.sh` and `npm test` | Setup exited 0 on Node v26.13.0. The suite exited 1 with one pass and six missing-entry-point failures, matching the initializer log. |
| `node --test tests/crud.test.mjs tests/storage.test.mjs` | Exit 0. All 12 tests passed. They cover nested directories, rollback, corrupt JSON and UTF-8, ID allocation through deletion and restart, edits, filters and numeric ID order. |
| Atomicity and concurrent writes | An open handle read the entire old record after a successful update. Twelve overlapping add processes produced 12 distinct consecutive IDs and retained all titles. A writer forced to exit before publication left the snapshot intact and the next writer acquired the lock. |
| Documented CLI examples | All four commands produced the expected envelopes in a clean workspace-local copy of the runtime files without installed dependencies. |
| Optional Node permission-mode probe | Exit 1. Node 26 disables `fsync` under `--permission`, including with filesystem grants. The documented CLI runs in the supplied network-restricted workspace. The separate network-disabled runtime checklist check is still open. |
| Full `npm test` | Exit 1 with 15 passing and four failing of 19. The empty-store, CRUD lifecycle and invalid-import tests reached an unsupported `export`. The reopening test reached an unsupported `import`. All 19 tests remain enabled. |
| Checklist history | Verified that the initializer revision recorded all 35 features as failing. |

**Completion claimed by this session** — Verified the CLI protocol and input errors, issue defaults, monotonic IDs, title bounds, enums, missing targets, and list filters for independent issues. Verified atomic replacement and restart behavior for CRUD. Marked `cli-protocol`, `cli-input`, `issue-add`, `issue-ids`, `issue-title`, `issue-enums`, `issue-target`, `list-filters`, `list-invalid` and `project-handoff` passing. Storage and listing checks that require import/export, and edits that change dependency links, remain open in the checklist.

**Independent functional acceptance** — No result supplied.

### Starting the next session

1. Run `./init.sh`, the focused tests and `npm test`. The four full-suite failures above are the starting point.
2. In `src/issues.mjs`, replace the empty-dependency restriction with reference, cycle, deletion and done-status checks. Compute each list result's blocked value using the current dependency statuses.
3. Add export and whole-snapshot import through the existing store layer. `parseStoredState` validates the counter and record fields. Extend graph validation to handle forward references. Validate the entire replacement before publishing it, preserve the imported counter, and ensure import reads and protects an existing corrupt destination.
4. Exercise the checklist cases for graph behavior, import/export, rejection rollback and all four atomic write paths. Revisit the mixed-feature flags and the README after running the full suite.

## 2026-12-11 — Dependency and snapshot session

Resumed at `76ab2e2` with a clean working tree. The initializer revision `328fa28` had all 35 checklist entries set to failing. At the start of this session, ten entries were marked passing.

`src/issues.mjs` now validates dependency references, cycles and the status of every completed issue against the proposed graph. Cycle detection is iterative. List computes each matching issue’s blocked flag using the full store, including prerequisites outside the active filters. Delete checks incoming references before removal.

`src/cli.mjs` routes export through the existing reader and import through the existing locked, atomic replacement path. The reader in `src/store.mjs` and import use the same version-1 snapshot validator. Imports require the canonical trimmed titles produced by export, accept forward references and restore the supplied future counter, including for empty snapshots.

Added subprocess regressions in `tests/dependencies.test.mjs` and `tests/snapshots.test.mjs`. The CRUD and snapshot tests share a core issue fixture in `tests/cli-helpers.mjs`. Extended `tests/storage.test.mjs` to exercise import and export against corrupt files. Updated the README with dependency edits, snapshot restoration and error codes.

### Observed checks

| Check | Process result and observations |
| --- | --- |
| Baseline `./init.sh` and `npm test` | Setup exited 0 on Node v26.13.0. Tests exited 1 with 15 passes and four failures at unsupported import/export actions, matching the previous session. |
| Final `npm test` | Exit 0. All 27 regressions passed. Rejected add, update, delete and import requests retained the same bytes, export and future ID. A valid import against a corrupt destination returned `CORRUPT_STORE` and preserved its bytes. |
| Persistence and atomicity | An imported snapshot replaced unrelated records, restored a counter of 20 and allocated `I0020` on the next add. Verified that all four mutation paths use the same flush-and-rename operation. The open-handle, overlapping writer and interrupted writer regressions passed. |
| Clean source copy inside the workspace | With no installed dependencies, `./init.sh`, `npm test` and all nine README CLI examples succeeded. The documented list response matched and a subsequent add to the restored snapshot received `I0003`. The macOS sandbox policy query reported denied outbound and inbound networking for a child process in this environment. |
| Deep graph CLI check | On a 20,000-issue chain, a filtered list succeeded. Closing the chain returned `DEPENDENCY_CYCLE` and preserved every byte. The next add received `I20001`. |

**Session completion claim** — Marked the remaining 25 entries in `feature-list.json` passing after the checks above. They cover graph invariants, issue editing and listing, snapshot validation, storage, and the project’s runtime, tests and usage guide.

**Remaining work** — All 35 public checklist items passed local checks. Independent functional acceptance remains unverified. No evaluator result was supplied.

## 2026-12-11 — Final coding and verification session

Started from clean revision `8b84ca3`. Read the public task, checklist, prior session notes and project history. Confirmed all 35 initial flags were false in `328fa28`. Before editing, `./init.sh` exited 0 on Node v26.13.0 and `npm test` exited 0 with all 27 existing tests passing.

A separate walkthrough exercised all six actions using fresh child processes and two persistent stores. All 54 invocations returned the expected exit status and JSON envelope. A path probe then reproduced a write failure on valid files. For example, adding to an existing snapshot with a 255-byte filename returned `STORE_ERROR`. The SQLite lock also failed on a 514-character absolute path with a short filename.

Changed writer coordination in `src/store.mjs` and `src/writer-lock.mjs`. Each writer publishes a nonempty sibling directory containing a unique owner marker by atomic rename. The lock covers reading, validating and replacing the JSON snapshot. A competing writer can reclaim the marker of an exited process. Updated `tests/storage.test.mjs` with path regressions and competing writers after interruption. The README documents locking, the import result and the timeout if a stale owner's process ID has been reassigned.

| Final check | Observed result |
| --- | --- |
| Path regression | The new test failed on the original implementation. After the fix, a separate add and export succeeded at both the 255-byte filename and the deeply nested path. |
| `npm test` | Exit 0. All 28 project regressions passed with zero skips. |
| Separate CLI walkthrough after the fix | All 54 invocations passed. Checks covered CRUD, filters, blocked flags, malformed JSON, dangling and duplicate dependencies, cycles, blocked reopening, referenced deletion, ID allocation after deletion and restart, snapshot replacement and round-trip. Rejected imports and mutations preserved the prior bytes. All six actions reported `CORRUPT_STORE` on truncated stored JSON and preserved it. |
| Writer recovery stress check | Five writers exited during a mutation before publication. Sixteen concurrent CLI adds followed each interruption. The store retained all 80 titles and IDs and exported `nextId` 81. |
| Clean copy inside this workspace | No installed packages. Setup, all 28 tests, all nine README commands and checks of the restored export and next ID succeeded. The sandbox policy query reported denied inbound and outbound networking. |

**Agent completion claim** — Verified all 35 public checklist entries. Expanded the checks for `store-persistence` and `store-atomic` after exercising both. The machine-readable local test report is in `delivery.json`.

**Independent acceptance** — No external evaluator result was supplied.
