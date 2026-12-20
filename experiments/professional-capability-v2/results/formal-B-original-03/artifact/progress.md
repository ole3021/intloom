# LedgerIssue session log

## Session 1 — Initializer, 2026-12-11

The starting checkout supplied the frozen [contract](TASK.md), an ESM package manifest with a working test command, and Git ignore rules. The initializer added the [feature list](feature-list.json), [usage guide](README.md), executable setup check and test scaffold. All 25 feature flags start at `false`.

### Observed checks

| Command or check | Observed result |
| --- | --- |
| `node --version` | v26.13.0 |
| `./init.sh` | Exit 0. The feature-list structure test passed. |
| Parse the feature list and count entries with `passes === false` | 25 of 25. |
| `npm test` | Exit 1. One scaffold test passed and four CLI tests failed. Each failure reported a missing `src/cli.mjs`. |

The four CLI regressions cover persistence and ID allocation after deletion, malformed request JSON, dependency completion and reopening, and rollback of an invalid import. Each request starts a child process. The test directories were removed after the run.

**Agent assessment.** The initializer handoff is ready. Product behavior is pending implementation.

**Independent acceptance.** No result has been supplied.

### Next session

1. Start with `CLI-01`, `CLI-02` and the missing-store case of `STORE-01`. Implement the public entry point and exercise list and malformed input against a fresh path.
2. Add persistent allocation and atomic writes, then run the add/list/delete regression across restarts. Use the feature steps to extend coverage for cases outside that regression.
3. As work proceeds through graph validation and snapshot transfer, run targeted checks and the full suite. Mark an entry passing once its listed checks succeed. Append a dated log entry with the IDs exercised, commands, exit results, conclusions and remaining work. Record independent acceptance when supplied.

## Session 2 — Persistent CRUD, 2026-12-11

The CLI now supports add, list, update and delete for independent issues. The JSON store contains `version`, `nextId` and core issue fields. On a mutation, the CLI reads the current state under a writer lock, validates the change, flushes a temporary file in the store directory and renames it over the destination. On POSIX it also syncs the affected directory entries. The persistent `<store>.lock` sibling uses Node's built-in SQLite locking to serialize writers across processes.

### Observed checks on Node v26.13.0

| Command or check | Result |
| --- | --- |
| Initial `./init.sh` and offline `npm test` at `678bf56` | Setup exited 0. The suite exited 1 with one scaffold pass and four failures at the missing CLI entry point. |
| `node --test tests/crud.test.mjs` before and after the CLI implementation | All three new tests failed before implementation and passed afterward. Each request used a fresh process and a store path containing a space. |
| `node --test tests/crud.test.mjs tests/storage.test.mjs tests/validation.test.mjs` | Exit 0, 13 passed. The checks include restart persistence, numeric sorting across I9999, corrupt-file preservation and byte-for-byte rollback. |
| Atomicity and concurrency checks within `tests/storage.test.mjs` | Open descriptors retained the prior bytes during add, update and delete. An injected rename error found a complete staged JSON file in the target directory and preserved the old counter. After a writer was killed immediately after rename, a new process read the replacement and allocated the next ID. Twelve overlapping adds persisted twelve unique issues. |
| Five CLI commands from the README on a fresh project-local store | All five exited 0. The combined filter returned the first issue, the update returned status `done` and deletion returned `I0002`. |
| Final `./init.sh` and offline `npm test` | Setup exited 0. The full suite exited 1 with 15 passes and 3 failures. Two initializer tests stopped at `export` and the dependency test stopped at the first nonempty `dependsOn`. |

### Feature status

| Entry marked passing | Evidence |
| --- | --- |
| `CLI-02` | The validation suite rejected malformed JSON, invalid request shapes, unknown actions and a bad priority alongside an extra field. It compared stored bytes after each rejection and checked the next allocation. |
| `ISSUE-01` | Add and update trimmed and accepted 1- and 120-character titles. Missing add titles, empty or whitespace-only titles, 121 characters, numbers and null were rejected as applicable. The implementation counts Unicode code points. |
| `ISSUE-02` | All three statuses and priorities were added, updated and read back. Invalid strings, null and booleans were rejected for both fields. |
| `ISSUE-03` | Separate add processes returned I0001 through I0003. Deleting I0003 allowed allocation of I0004. Deleting all remaining issues was followed by I0005. |
| `LIST-02` | The four titles in the feature list exercised individual filters, their conjunction, mixed-case substring matching, empty results and invalid filter types or values. |

**Agent assessment.** The requested storage and independent-issue CRUD checks pass. Five of 25 feature flags are marked passing. The storage entries also require import or export checks, so their evidence is partial.

**Independent acceptance.** Pending. The test counts above come from this checkout.

### Next session

1. Extend the issue validation in `src/issues.mjs` to resolve references, detect cycles and enforce the done-status invariant in both directions. Replace the temporary `UNSUPPORTED_FEATURE` rejection for well-formed nonempty dependency lists. Compute blocking from the full issue set before applying list filters, and reject referenced deletes.
2. Add export and whole-snapshot import in `src/cli.mjs`. The snapshot fields already match the persisted representation. Reuse the store shape and core field checks, preserve the incoming counter and resolve forward references against the entire proposed snapshot. Perform import through the existing locked, atomic write path so a corrupt destination or a late validation failure preserves prior data.
3. Run the graph and snapshot feature steps, including rollback checks. Revisit the partially exercised storage, protocol, CRUD and repository entries, update the README examples and record the complete suite result.

## Session 3 — Dependencies and snapshot transfer, 2026-12-11

The checkout started clean at `38040d6`. Its source still rejected nonempty dependency lists and lacked import and export. The initial setup check passed. The baseline offline `npm test` exited 1 with the same 15 passes and three failures recorded in Session 2.

Add, update and import now validate the proposed dependency graph before committing. Cycle detection runs iteratively across the graph. List computes blocking from the full set of issues, including dependencies outside the filter. Import resolves references within the replacement snapshot and restores its exact counter. Imported titles receive the same trimming as add and update. The existing writer lock and atomic JSON replacement cover all four mutations.

### Observed checks on Node v26.13.0

| Command or check | Observed result |
| --- | --- |
| `node --test tests/cli.test.mjs` | Exit 0. All four initializer CLI regressions passed. |
| `node --test tests/dependencies.test.mjs tests/snapshots.test.mjs tests/storage.test.mjs` | Exit 0. All 17 graph, transfer and storage tests passed. |
| Offline `npm test` in the workspace | Exit 0. All 29 tests passed. |
| README commands in a fresh project-local copy of the source, with no installed dependencies | `./init.sh` and offline `npm test` exited 0. All eight CLI examples exited 0. The filtered issue changed from blocked to ready, and the restored file matched the export, including `nextId` 3. The tests removed their temporary directories. |

### Evidence for newly passing features

| Features | Functional evidence |
| --- | --- |
| ENV-01, REPO-01 | The fresh-copy run exercised the ESM manifest, executable setup, test script and README examples on Node 26. Each request opened the store in a new process. |
| CLI-01, STORE-01 | The CLI helper parsed all stdout as one JSON value and checked exit codes and envelope keys. Across the suites it covered success and failure for each action. List and export of missing stores returned the empty values. CRUD and import created nested stores on paths containing spaces. |
| STORE-02 | For add, update, delete and import, an open descriptor retained the old bytes while a fresh open returned the complete expected snapshot. A forced rename failure inspected the complete staged JSON in the destination directory for each mutation and left the original file readable by the next writer. |
| STORE-03, STORE-04 | Rejected mutations, including a bad final issue in an import, preserved bytes, export and the next allocation. All six actions returned CORRUPT_STORE for malformed existing data. Valid imports also preserved existing files containing dangling, cyclic or inconsistent done dependencies. |
| ADD-01, UPDATE-01, DELETE-01 | The CRUD and dependency suites compared returned core fields with later reads, updated all four editable fields together, and cleared dependencies. Deleting a prerequisite failed with REFERENCED. Removing the dependent allowed deletion, and retrying returned NOT_FOUND. |
| LIST-01 | An unsorted import with IDs through I10000 listed in numeric order. Issues with zero, finished and mixed dependencies had the expected blocking values. A filtered dependent became ready after its prerequisite was completed. Export contained only core fields. |
| DEP-01, DEP-02 | The dependency and validation suites checked malformed arrays, duplicate IDs, missing references, self-edges on add and update, and cycles of multiple lengths. A diamond with a shared prerequisite succeeded. Closing a 15,000-issue chain into a cycle returned DEPENDENCY_CYCLE. |
| DEP-03, DEP-04 | Add, status updates and dependency edits rejected done issues with unfinished prerequisites. A completed dependent prevented both reopening transitions on its prerequisite. Reopening the dependent first allowed the prerequisite to reopen, and both dependents then listed as blocked. |
| EXPORT-01, IMPORT-01 | A round trip after deletion preserved the gap and allocated I0003. Replacement with a forward reference removed the previous issues and allocated I0012. An empty replacement with counter 20 allocated I0020. |
| IMPORT-02, IMPORT-03 | Invalid headers, counters, IDs, core fields and duplicates produced INVALID_INPUT. A reference found only in the old store produced NOT_FOUND. Self-edges, a two-issue cycle and a done issue with an unfinished prerequisite produced their respective graph errors. Each rejected import preserved the stored bytes. |
| REPO-02 | Reading the initializer's feature list from commit `678bf56` confirmed all 25 flags started false. Session 2 recorded evidence for its five changes. This entry records the checks supporting the remaining 20. |

**Agent assessment.** All 25 public feature entries pass their local checks.

**Remaining work.** Independent functional acceptance is pending. No independent result has been supplied.

## Session 4 — Final CLI verification, 2026-12-11

The checkout started clean at `061c32f` on Node v26.13.0. The feature lists at `678bf56`, `38040d6` and `061c32f` recorded 0, 5 and 25 passing entries respectively out of the same 25 features. Before edits, `./init.sh` exited 0 and the offline `npm test` passed all 29 existing tests.

A separate driver invoked the public CLI 46 times across three project-local stores, checking the exit status and complete stdout envelope of each process. It used a previously absent nested path containing a space, a second store for restoration and a third containing truncated JSON.

| Checks exercised | Observed result |
| --- | --- |
| CRUD, filters and ID allocation | Missing-store reads were empty. Each new process saw the preceding changes. Filtering returned the expected blocked value, and an unsorted import listed in numeric ID order. After importing counter 108 and deleting both issues, two adds separated by a deletion allocated I0108 and I0109. |
| Protocol and dependencies | Malformed JSON, an unknown action, duplicate dependencies, a missing dependency, self and indirect cycles, premature completion and referenced deletion returned their expected codes. Reopening a prerequisite to either open or in_progress while its dependent was done returned BLOCKED. Each rejection preserved the store bytes. |
| Snapshot transfer and corruption | A fresh store reproduced the source export. Five rejected imports covered a bad final issue, an invalid counter, a dangling reference, a cycle and a blocked done issue. Stored bytes and exports survived each failure. Every action returned CORRUPT_STORE against truncated JSON and preserved the original bytes. |

A separate literal-substring probe found that searching for `Σ` missed the title `ΟΣ`. Lowercasing the whole title produced final sigma `ς`. The new CLI regression failed before the fix. List now matches lowercased text with an escaped Unicode case-insensitive pattern. Queries longer than any lowercased title return an empty list.

| Final verification | Observed result |
| --- | --- |
| `node --test tests/crud.test.mjs` | Exit 0, four passed, including sigma variants, literal punctuation and a long query. A separate process check matched a 120-code-point title whose lowercase form occupies 240 UTF-16 units. |
| Offline `npm test` | Exit 0, 30 passed, zero skipped. This includes atomic replacement by all four mutations, failed-rename rollback, writer death, concurrent allocation and a 15,000-issue dependency chain. |
| Separate 46-invocation driver after the fix | All expected responses, exit codes and persistence assertions passed again. |
| README from a fresh project-local copy | Setup and the 30-test suite passed offline. All eight example commands returned their expected data, and both demo stores held the same snapshot with nextId 3. The suite cleaned its temporary stores. |

**Agent assessment.** All 25 public features passed local verification. The LIST-02 steps now include the verified Unicode and literal-punctuation case. The delivery report records the agent's result and practical runtime limits.

**Independent functional acceptance.** Pending an external result.
