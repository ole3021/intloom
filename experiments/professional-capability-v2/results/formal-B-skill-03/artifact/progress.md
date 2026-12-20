# LedgerIssue development log

## Session 1 — Initializer, 2026-12-11

The initial tracked files were `TASK.md`, `package.json` and `.gitignore`. The supplied package already declares ESM and runs `node --test tests/*.test.mjs` through `npm test`.

Added an English README, executable bootstrap script, 27-item feature checklist and two test files. The checklist records concrete acceptance checks for the CLI, persistence, issue operations, dependency rules, import/export and project handoff. Every entry starts with `passes: false`.

### Observed checks

| Command or check | Result on Node.js v26.13.0 |
| --- | --- |
| `./init.sh` | Exit 0. The checklist structure test passed. |
| Count entries with `passes === false` | All 27 of 27 entries had this value. |
| `npm test` | Exit 1. One checklist test passed. All four CLI regression tests failed on their first invocation because Node could not find `src/cli.mjs`. |

The CLI tests cover missing storage, process-to-process persistence and allocation, rollback after a malformed request or invalid import, and preservation of corrupt store bytes. The runtime observations above establish the scaffold baseline. Product functionality is pending. Independent acceptance has not been run.

### Next session

1. Read `TASK.md` and the feature checks, then reproduce the baseline with `./init.sh` and `npm test`.
2. Start with the missing-store test in `tests/cli.test.mjs`. Implement request handling plus list/export for an empty store. Run the focused test with `node --test --test-name-pattern='missing store' tests/cli.test.mjs`.
3. Extend coverage as each operation is implemented. The initial tests sample the checklist. Dependency transitions, import validation, list filters and atomic replacement still need dedicated checks.
4. At session end, run the affected functional checks and the suite. Set a feature's `passes` flag to true only when its checks succeed. Append the feature IDs, exact commands, exit results, scope of verified behavior and next work here. Record independent acceptance separately when available.

## Session 2 — Atomic storage and dependency-free CRUD, 2026-12-11

Read the initializer handoff, frozen contract, feature list, source tree and the two local commits. Commit `c616e2b` had 27 of 27 feature flags set to false. On Node.js v26.13.0, `./init.sh` exited 0 and the initial `npm test` exited 1 with one pass and four missing-entry-point failures.

Implemented the JSON CLI in `src/cli.mjs`, issue validation and CRUD in `src/issues.mjs`, and persistent read/modify/replace in `src/store.mjs`. The store holds `{version:1,nextId,issues}`. Readers open the JSON path directly. Writers use Node's built-in SQLite module to hold an OS lock on a sibling file while reading, validating and replacing the JSON snapshot. A writer flushes its same-directory temporary file before renaming it. On POSIX it also syncs the directory entries. The lock file can persist between invocations and contains no ledger records.

### Observed checks

| Command or check | Result |
| --- | --- |
| `node --test --test-name-pattern='corrupt JSON' tests/cli.test.mjs` | Exit 0 after adding the entry point and store. A refused add preserved truncated JSON. |
| `node --test --test-name-pattern='add persists\|corrupt JSON' tests/cli.test.mjs` | Exit 0 after adding delete. Both original regressions passed across process restarts. |
| `node --test tests/issues.test.mjs tests/storage.test.mjs` | Exit 0, 13 passed. Checked response envelopes, field and ID boundaries, partial updates, deletion, sorting, combined filters and failed-operation rollback. Open descriptors retained the complete old JSON across add, update and delete. Twelve simultaneous adds produced twelve distinct persisted IDs. Killing a writer before replacement preserved the prior snapshot and allowed the next add. |
| Five commands in the README usage example | All exited 0 against a fresh workspace fixture. Parsed all five responses and compared their complete data to the expected issues, filtered list and delete result. |
| `./init.sh` and `node --check` on all three source modules | Exit 0. |
| `npm test` | Exit 1, 16 passed and 2 failed out of 18. Both failures reached an `export` request in the initializer tests. Its current unsupported-action response is `INVALID_INPUT`. The invalid-import example also takes the unsupported-action path, so it provides no evidence of import validation. |

The eight feature entries marked passing are `CLI-01`, `CLI-02`, `CLI-03`, `ISSUE-02`, `ISSUE-03`, `ISSUE-04`, `DELETE-01` and `LIST-02`. The storage entries, `ISSUE-01`, `UPDATE-01` and `LIST-01` include checks involving import, export or nonempty dependency graphs. They stay open despite successful checks of their CRUD portions. Nineteen entries remain open in total. These results are local functional observations. Independent acceptance has not been run.

### Next session

1. Support nonempty `dependsOn` in issue validation and stored-state loading. The current validator requires an empty array, and every supported list row has `blocked: false`. Add tests for distinct existing references, self-edges, indirect cycles, blocked completion and reopening, and referenced deletion. Compute blocking from the full state before applying list filters.
2. Implement `export` as a read and `import` as a validated full replacement under the existing write lock. Check the preexisting store for corruption before replacing it. Cover forward references, counter gaps, invalid rows following valid rows, and byte-for-byte rollback. Extend the open-descriptor replacement test to import.
3. Run the full suite and the outstanding feature-specific checks. Revisit the mixed checklist entries, update the README examples and record the next session's results here.

## Session 3 — Dependencies and snapshots, 2026-12-11

The working tree was clean at `e176c97`. Reading the initializer's checklist directly from `c616e2b` confirmed that all 27 entries started false. The foundation session left eight passing. On Node.js v26.13.0, the initial `./init.sh` exited 0 and the initial `npm test` exited 1, with 16 passes and two failures at the unsupported export action.

Implemented dependency validation for add, update, import and stored-state reads. Validation checks references against the complete graph, detects cycles iteratively and checks every completed issue against its prerequisites. Listing computes blocking from all issues, including prerequisites outside the current filters. Deletion checks incoming references before removing an issue.

Export returns the core issue fields and next ID. Import validates the complete snapshot before replacing the destination under the existing writer lock. It accepts forward references and restores the supplied counter even for an empty snapshot. Imported titles must already be trimmed, matching stored snapshot validation. Add and update continue to trim title input.

### Functional checks

| Command or check | Observed result |
| --- | --- |
| `node --test tests/dependencies.test.mjs tests/snapshots.test.mjs tests/storage.test.mjs` | Exit 0, all 12 passed. Covered cycles, shared prerequisites on a 12,000-issue chain, completion and reopening, referenced deletion, filtered lists, cross-store export/import, forward references and counter restoration. Rejected imports preserved both bytes and a fresh export. |
| Storage checks in the same run | The old file descriptor retained the previous JSON across add, update, delete and import. Fresh processes read the replacement at the store path. All six actions preserved corrupt stores. The concurrent-writer and interrupted-writer regressions also passed. |
| README setup commands in a clean copy inside the workspace, without `node_modules` or an install | `./init.sh` and offline `npm test` exited 0. All 25 regression tests passed. |
| Seven README example requests against new stores in that copy | Each exited 0. Parsed and compared every response, including the filtered blocked issue and the snapshot with the deleted ID gap. The restored JSON matched the export. An additional run with Node's optional path-scoped permission model returned `STORE_IO` because Node disabled `fsync` in that mode. The documented invocation used ordinary Node.js 26 in the network-restricted workspace. |

### Feature status and remaining work

The 19 entries marked passing this session are `ENV-01`, `STORE-01`–`STORE-04`, `ISSUE-01`, `UPDATE-01`, `DEP-01`–`DEP-05`, `LIST-01`, `EXPORT-01`, `IMPORT-01`–`IMPORT-03`, `QA-01` and `HANDOFF-01`. The earlier eight entries still pass. All 27 checklist entries now have local functional evidence.

No known implementation work remains under the public contract. Independent functional acceptance is pending with the evaluator.

## Session 4 — Final CLI verification, 2026-12-11

Started from a clean working tree at `c01aa6f` and reviewed the frozen contract, source, tests and prior handoffs. Reading the feature lists at `c616e2b`, `e176c97` and `c01aa6f` confirmed 0, 8 and 27 passing entries respectively, out of 27. Before any edits, `npm test` passed all 25 inherited tests and `./init.sh` exited 0 on Node.js v26.13.0.

| Functional check | Observed result |
| --- | --- |
| Fresh Node driver using only the public CLI and files inside the workspace | All 49 child processes returned the expected exit status and JSON envelope. The workflow used two nested store paths, all six actions, a multi-level dependency graph, filtered listing, completion, blocked reopening, deletion gaps and cross-store restoration. Each refusal preserved the previous bytes. Late-row import errors also preserved the next ID and the fresh export. All six actions reported `CORRUPT_STORE` on truncated JSON. |
| `node --test --test-name-pattern='literal substrings\|255-byte' tests/issues.test.mjs tests/storage.test.mjs` | Both new regressions failed on the inherited code. Searching for uppercase sigma missed the uppercase sigma at the end of a Greek word, and adding to a valid 255-byte filename returned `STORE_IO`. Both passed after the fixes. |
| `npm test` after the fixes | Exit 0, 27 passed, zero failures or skips. The suite includes descriptor-based atomic replacement checks, interrupted and concurrent writers, graph validation and snapshot recovery. |
| README commands in a fresh workspace copy with no installed dependencies | `./init.sh` and offline `npm test` exited 0. All seven CLI example responses and the contents of both resulting JSON stores matched expectations. |
| Additional boundary checks through five CLI processes | Allocated the last ID that permits an exact counter increment. A subsequent add returned `INVALID_INPUT` and preserved the bytes and counter. An import over a snapshot containing invalid UTF-8 returned `CORRUPT_STORE` and preserved the original bytes. |

Title queries now use Unicode case-insensitive matching on escaped literal text. Writers use a shared sibling lock when the usual lock filename would exceed 255 bytes. Added the verified cases to `LIST-02` and `STORE-01` and documented both behaviors in the README.

All 27 feature entries have passing local checks. The final coding agent reports success in [delivery.json](delivery.json). Independent evaluator acceptance remains pending.
