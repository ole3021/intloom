# LedgerIssue session log

## 2026-12-11 — Initializer

The clean checkout supplied TASK.md and an ESM package.json whose test script runs `node --test tests/*.test.mjs`. Added feature-list.json, README.md, executable init.sh, tests/cli.test.mjs and this log. All 27 feature records start with `passes: false`. The CLI implementation is pending.

### Local evidence

| Check | Observed result |
| --- | --- |
| `./init.sh` | Exit 0 on Node.js 26.13.0. Manifest and feature-list structure checks passed. |
| Feature flags checked with Node | All 27 records had the boolean value `false`. |
| `node --check tests/cli.test.mjs` | Exit 0. |
| `npm test` (offline) | Exit 1. Four tests ran, all four failed. Each reached a real subprocess, which exited 1 with empty stdout because Node could not find src/cli.mjs. |

The four tests cover an empty list, persisted add and list across processes, malformed JSON, and rollback after an invalid import. The missing entry point is the first failure in each test. Later assertions in the same tests still need to be exercised.

**Agent assessment.** The initialization deliverables are in place. Product behavior remains unverified.

**Independent acceptance.** No result is available for this session.

### Next session

Start with `cli-success` and `cli-errors` in feature-list.json. Implement the public entry point, JSON envelopes, request parsing and list on a missing store. The following command runs the two corresponding scaffold tests.

```sh
node --test --test-name-pattern='list on a missing store|malformed request JSON' tests/cli.test.mjs
```

Then exercise the other malformed requests in the checklist. Continue with issue creation and atomic persistence using the existing restart test. Extend the regression suite as features land. Append each session's changes, commands, observed results and next step here. Update a feature flag when all its listed checks have passed.

## 2026-12-11 — CRUD and durable storage

Started from initializer commit `93c0835`, with all 27 flags false. Read the scaffold, ran `./init.sh` successfully on Node 26.13.0 and reproduced the four missing-entry-point failures with offline `npm test`.

### Changes

- Added `src/cli.mjs` for request parsing, dispatch, JSON envelopes and exit status. Added `src/issues.mjs` for ID allocation, core field validation, CRUD and conjunctive list filters. Titles are measured in Unicode code points after trimming.
- Added `src/store.mjs`. The JSON contains the version, next ID and issues. Each successful mutation flushes a temporary file, renames it over the store and syncs the directory on POSIX. Node's built-in SQLite module takes a writer lock on a stable sibling file across the whole read/modify/replace operation. Readers open the JSON directly.
- Moved the initializer's subprocess helpers into `tests/helpers.mjs`, preserving the assertions in `tests/cli.test.mjs`. Added `tests/issues.test.mjs` and `tests/storage.test.mjs`. Updated `README.md` with runnable examples and the storage layout.

### Local evidence

| Command or check | Observed result |
| --- | --- |
| Initial focused CLI run using the initializer's two-test command above | Exit 0, both passed. Adding the persisted add/list check gave three passes. |
| `node --test tests/issues.test.mjs` | Exit 0, six passed. Verified ID continuity through deletion, title limits on add/update, enums and nulls, invalid changes, missing targets, error envelopes and filtered IDs. Rejected operations preserved the original bytes and next ID. |
| `node --test tests/storage.test.mjs` | Exit 0, five passed. Held the old file open across each CRUD mutation and verified both old and new contents. Tested corrupt stores, numeric order across I9999, nested directories and 16 concurrent writers. All 16 additions persisted, followed by I0017. |
| `node --test --test-skip-pattern='a rejected import' tests/*.test.mjs` | Exit 0, 14 passed. |
| `npm test` with npm offline | Exit 1, 14 passed and one failed. The initializer's rejected-import test reached its final export assertion. Both snapshot actions currently return the unknown-action error, so the earlier invalid-import assertion does not establish import validation. |
| README shell example in a fresh workspace-local copy without installed packages | All five commands exited 0. Checked the exact documented list, done status, deletion response and final JSON counter of 3. Setup and offline npm test in that copy reproduced the results above. An additional trial using Node's optional permission model stopped because that mode disables fsync. |

**Agent assessment.** The four CLI operations, priority and status validation, filters and durable writes are functional for dependency-free issues. The six feature records supported by their complete checks are `project-runtime`, `cli-success`, `issue-ids`, `issue-titles`, `issue-fields` and `list-filters`. The storage, add, update, delete and ordering checklists also require graph or snapshot cases. Their flags stay false despite completed CRUD checks. The shared error helper checks exact envelopes for each tested error. Graph-specific error envelopes remain part of the pending `cli-errors` checklist.

**Independent acceptance.** No independent result is available.

### Next session

Start with `./init.sh` and `npm test`. To reproduce the single outstanding scaffold failure directly, run the following command.

```sh
node --test --test-name-pattern='a rejected import' tests/cli.test.mjs
```

Implement dependency reference, cycle, completion, reopening and deletion checks. The current `normalizeIssue` rejects every populated dependency array. Replace that guard with graph validation and compute `blocked` from dependency statuses in `listIssues`. Implement export and whole-store import through the existing storage paths. Validate the entire candidate snapshot, including forward references, before replacing the current state. Extend the corruption, rollback and held-file-handle checks to import, and verify the recorded checklists before updating their flags.

## 2026-12-11 — Dependency graphs and snapshots

Resumed at `8cd1ed3` with a clean working tree and six passing feature records. The initializer's feature list at `93c0835` contains 27 records, all initially false. Setup passed on Node 26.13.0. The baseline offline `npm test` reproduced 14 passes and the known failure on the export request in the rejected-import test.

### Changes

- `src/issues.mjs` checks dependency references, detects cycles iteratively and enforces the completion invariant on the full candidate graph. A done dependent therefore protects its prerequisite from reopening. Delete checks incoming references, and list computes each blocked flag using all issues, including dependencies outside the list filters.
- `src/cli.mjs` dispatches export through the validated reader and import through the existing locked atomic writer. Import validates an entire version 1 snapshot before replacing the issues and counter. Old dependency-free stores use the same format.
- Added `tests/dependencies.test.mjs` and `tests/snapshots.test.mjs`. Extended `tests/helpers.mjs`, `tests/issues.test.mjs` and `tests/storage.test.mjs` with exact byte comparisons, dependency updates, held-handle checks for import and corruption coverage for all six actions.
- Updated `README.md` with a dependency lifecycle and a snapshot restore example. Updated the remaining feature flags in `feature-list.json` against the checks below.

### Local evidence

| Check | Observed result |
| --- | --- |
| `node --test tests/dependencies.test.mjs tests/snapshots.test.mjs` | Exit 0, seven passed. Covered self-loops, longer cycles, missing references, referenced deletes, filtered blocked flags, completion and reopening. Verified import shape and graph errors preserve the prior bytes. Round trips and replacement preserved the specified future ID, including after a deletion and with an empty imported snapshot. |
| `node --test tests/issues.test.mjs tests/storage.test.mjs tests/cli.test.mjs` | Exit 0, 15 passed. Covered status, priority and dependency edits in one request, clearing references, malformed requests and dependency arrays. All four mutation types preserved the old contents through an open file handle. Every action rejected corrupt data without changing its bytes. |
| `npm test` with npm offline | Exit 0, 22 passed, zero failed or skipped. Includes interprocess persistence and 16 concurrent adds. |
| README shell examples in a fresh workspace-local directory | All eight CLI requests exited 0. The filtered list matched the documented response and the restored JSON matched the original snapshot. |
| Additional CLI check on an 18,000-issue chain | Filtered list reported the head as blocked. Linking the final issue back to the head returned DEPENDENCY_CYCLE and preserved the file byte for byte. Completing the final issue succeeded and preserved nextId. |

**Agent assessment.** All 27 feature checklists have local evidence. The requested graph, snapshot and persistence work is complete.

**Remaining issues and independent acceptance.** No known open implementation issues. Independent functional acceptance remains pending.

**Next reproducible check.** From the project root on Node.js 26, run `./init.sh` and `npm test`. The graph and snapshot suites above can also be run on their own.

## 2026-12-11 — Final verification

Started at `ac0db65` with a clean tree. Read TASK.md, the feature list, this log and the local git history. The initializer's 27 records all started false. All 27 had passing flags in the incoming handoff. Before editing, `./init.sh` succeeded on Node 26.13.0 and offline `npm test` passed all 22 inherited tests.

### Findings and fixes

- A search for `οσ` missed a title containing `ΟΣ`. Whole-string lowercasing produced a word-final sigma in the title. The list filter in `src/issues.mjs` now uses a literal, Unicode-aware case-insensitive match. The new regression also checks punctuation in queries.
- Listing a valid 255-byte filename worked, but adding to it failed with `STORAGE_ERROR`. A deeply nested directory with a short filename also failed. The JSON path fit the filesystem limits in both cases. The SQLite lock or its journal path exceeded SQLite's limits. `src/store.mjs` now uses a short shared lock in the nearest directory where the path fits. The JSON and its atomic replacement file still reside together.
- Added regressions in `tests/issues.test.mjs` and `tests/storage.test.mjs`. All three failed against the inherited code and passed after the fixes. Expanded the README with command results, editable fields, error codes and storage limits.

### Local evidence

| Check | Observed result |
| --- | --- |
| `node --test --test-name-pattern='Unicode letter cases\|255-byte store\|pathname limit' tests/issues.test.mjs tests/storage.test.mjs` | Exit 0, three passed. |
| Separate Node driver using `spawnSync` on the public CLI | 70 child processes across two trackers and a corrupt store. Checked complete JSON envelopes and exits. All 31 successes matched expected data. All 39 errors returned the expected code and preserved the previous bytes. Covered malformed JSON, filters, cycles, blocked completion and reopening, referenced deletes, forward references, invalid late import records, exact export/import, replacement and ID continuity after deleting the highest or every issue. All six actions rejected the corrupt file. |
| Concurrent writes with `execFile` | 24 simultaneous adds to two long-path trackers. Fresh list processes found all 12 expected titles in each file with IDs I0001 through I0012. |
| Offline `npm test` | Exit 0, 25 passed, zero failed or skipped. Includes all four atomic replacements checked through open file handles and the inherited 16-writer test. |
| README shell blocks in a fresh workspace-local copy, without a package install | Setup passed. All 25 tests passed. The eight example CLI calls exited 0, the filtered list matched the README, and the restored snapshot matched the source. Repeating the delete exited 1 with the documented error. |

Added the verified Unicode search and long-path steps to the existing feature records. All 27 local checklists pass. The final agent assessment, tests and operating limits are recorded in `delivery.json`. Independent functional acceptance is pending. To reproduce the regression checks, run `./init.sh` and `npm test` from the project root on Node.js 26.
