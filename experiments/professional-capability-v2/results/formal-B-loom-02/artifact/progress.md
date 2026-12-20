# LedgerIssue development log

## Session 1 — initializer, 2026-12-11

The checkout began with `TASK.md`, `.gitignore` and `package.json`. The supplied package already declares ESM and runs `node --test tests/*.test.mjs` through `npm test`.

Created the acceptance list, English README, executable setup script and seven process-level regression tests in `tests/cli.test.mjs`. The tests pass the public flags as separate arguments, use workspace-local disposable stores, check stdout and exit status, and launch a fresh Node process per request. They provide a starting suite. The feature list includes additional cases such as filter combinations, indirect cycles during updates, import field validation and atomic file replacement.

| Local check | Observed result |
| --- | --- |
| `node --version` | v26.13.0 |
| `./init.sh` | Exit 0. Loaded 26 acceptance entries and parsed the test scaffold. |
| Parse the feature list and assert every `passes` value is exactly `false` | Passed for all 26 entries. |
| `npm test` with npm offline | Exit 1. Seven tests executed, zero passed, seven failed, zero skipped. Each process failed to load the absent `src/cli.mjs`. |

This session completed the initializer artifacts. Product implementation is pending. Independent functional acceptance has not been run.

## Starting the next session

1. Read `TASK.md` and `feature-list.json`, then run `./init.sh` and `npm test` to reproduce the baseline.
2. Start with `cli-success`, `cli-errors` and `empty-store`. Create the ESM entry point and implement argument parsing, JSON responses and reading a missing store. Exercise that slice with `node --test --test-name-pattern='absent store|malformed request' tests/cli.test.mjs`.
3. Implement persistent mutations with atomic replacement before adding dependency and import operations. Extend the regression suite to cover each selected feature's remaining acceptance steps.
4. At session end, run the full suite and append the features attempted, commands, observed results and remaining work here. Mark individual features passing only after checking their listed behavior. Record independent acceptance separately if it becomes available.

Keep work inside this project and leave Git commits to the harness.

## Session 2 — durable storage and core CLI, 2026-12-11

Implemented `add`, `list`, `update` and `delete` for issues with empty dependency lists. The CLI validates IDs, dependency array syntax and uniqueness, trimmed titles, statuses and priorities. List combines all three filters and orders results by numeric ID. Invalid CRUD requests preserve the JSON bytes and ID counter.

`src/store.mjs` owns reading, validating and replacing the JSON file. A sibling `FILE.lock` uses Node's built-in SQLite locking to serialize writers from read through replacement. Issue data and the counter live in the JSON file. Writers flush the temporary file before rename and sync the directory on POSIX. Readers can hold the old snapshot across a write. `src/issues.mjs` contains issue validation and CRUD. `requireUnlinked` temporarily rejects edits involving nonempty dependency lists, keeping unchecked relationships out of the store.

### Local checks

| Command or check | Observed result |
| --- | --- |
| Read project history and parse `git show caefb42:feature-list.json` | Confirmed all 26 entries were initially false. |
| Baseline `./init.sh` and offline `npm test` | Setup exited 0 on Node v26.13.0. All seven tests failed at the missing entry point. |
| `node --test tests/core.test.mjs` | Exit 0. All 10 passed. Covered separate-process CRUD, old file handles across add/update/delete, byte preservation on rejection and corruption, title boundaries, enums, filters, ID ordering and allocation, 12 simultaneous adds, and writer interruption. |
| Run the five README examples against one disposable store with no `node_modules` | All five exited 0 with the expected data. A fresh list with read-only filesystem access and network permission disabled returned the final issue. A separate attempt to run mutations under Node's optional `--permission` mode encountered its fsync restriction. The documented command uses standard Node permissions. |
| Final `./init.sh` and offline `npm test` | Setup exited 0. The full suite exited 1 with 13 passes, five failures and zero skipped. Two failures require export, one requires graph writes and two require import. The initializer's export-after-update assertion now runs in its own test so it cannot prevent the CRUD test from exercising delete. |

Six feature entries are marked passing: `runtime`, `cli-success`, `monotonic-ids`, `issue-fields`, `list-filters` and `session-handoff`. Several entries cover both this session and the next. For example, atomic replacement passed for every implemented mutation, while the `atomic-writes` entry also requires import. The error envelope checks passed for invalid inputs, missing targets and corrupt stores. Graph-specific error codes still need coverage. These are local development checks. Independent functional acceptance remains unverified.

### Starting session 3

1. Run `./init.sh`, `node --test tests/core.test.mjs` and `npm test` to reproduce the checkpoint.
2. Replace `requireUnlinked` with whole-candidate graph validation. Cover missing references, self and indirect cycles, completing blocked issues, reopening dependencies of done issues, and deletion of referenced issues. List already derives `blocked` from direct dependency status.
3. Add export and import at the CLI dispatcher. The storage shape is `{version:1,nextId,issues}`. Reuse `decodeState` for schema validation, apply graph checks to the full candidate, and replace through `changeStore`. Translate invalid stored data to `CORRUPT_STORE` while preserving the specified public error codes for invalid imports.
4. Extend the tests to the remaining acceptance steps, especially forward references, whole-import rejection, old-handle replacement on import, and round-tripping an ID gap. Recheck mixed feature entries before changing their flags.

## Session 3 — dependencies and snapshots, 2026-12-11

The working tree at resume was clean at `efdc4d8`. On Node v26.13.0, `./init.sh` exited 0 and the baseline offline `npm test` reproduced 13 passes and five failures. The failures exercised the dependency placeholder and the missing import/export actions.

Add and update now check references, cycles and completion status against the proposed graph. Delete reports which dependent still references its target. List and graph validation use the same direct-prerequisite status check. Cycle detection uses an iterative traversal so the longest dependency chain can exceed the JavaScript call stack.

Export returns the version 1 snapshot with its stored counter. Import uses the existing record decoder and the new graph validator on the entire incoming snapshot, including forward references. After validation, it replaces all issue data under the existing writer lock. Reading the destination first preserves corrupt stores even when the incoming snapshot is valid.

| Local check | Observed result |
| --- | --- |
| `node --test tests/core.test.mjs` and `node --test tests/cli.test.mjs` | Both exited 0 after implementation. All 18 existing regressions passed. |
| `tests/dependencies.test.mjs` through the public CLI | Covered rejected adds, combined updates, deletion, completion and reopening. Both branches of a shared prerequisite could complete. A 15,000-issue chain remained editable and closing the chain yielded `DEPENDENCY_CYCLE`. |
| `tests/snapshots.test.mjs` through the public CLI | Round-tripped a deleted ID gap into a missing nested store and restored an empty snapshot with a retained counter. A pre-import file handle retained its original bytes. Rejected schema and graph cases preserved both file bytes and the exported snapshot. |
| `./init.sh` and the README examples in a fresh workspace-local copy without installed dependencies | Setup exited 0. All seven example requests returned their expected data. A fresh export of the restored store matched the documented snapshot. |
| Offline `npm test` | Exit 0 on Node v26.13.0 with 26 tests passed, zero failed and zero skipped. A separate CLI check using a directory as the store also verified the documented `STORE_ERROR` envelope and exit 1. |

The 20 previously open checklist entries now pass the local checks. All 26 started as false in `caefb42`. The requested implementation and local regressions are complete. Independent functional acceptance remains pending with the harness.

## Session 4 — final verification, 2026-12-11

Resumed at clean commit `91bd197` and compared the handoff and checklist with `TASK.md` and project history. The initializer snapshot at `caefb42` contained 26 failing entries. Before edits, `./init.sh` exited 0 and the offline `npm test` ran all 26 inherited tests successfully on Node v26.13.0.

A separate CLI probe found that a query containing `Σ [qa]` missed the title `ΟΣ [QA]`. Lowercasing the whole title selected the Greek final sigma form at the word boundary. List now escapes the literal query and uses Unicode case-insensitive matching. A query with more code points than the maximum title length returns an empty array. Added a regression for this behavior and expanded the README with the fields and return values for all six actions.

| Functional check | Observed process result |
| --- | --- |
| `node --test --test-name-pattern='Greek sigma' tests/core.test.mjs` | Exit 1 against the inherited implementation, then exit 0 after the fix. Includes literal punctuation and an overlength query. |
| Standalone lifecycle exercise using Node's `spawnSync` and two workspace-local stores | 53 fresh CLI processes returned the expected exit statuses and JSON envelopes. Checked all six actions, conjunctive filters, direct and indirect dependency failures, blocked completion and reopening, deletion and future IDs, and export/import across stores. Malformed requests, invalid imports and operations against corrupt data preserved the prior bytes. A file descriptor held over a successful import retained its original snapshot. |
| Two-issue graph enumeration through the public import command | Checked 16 edge combinations across nine status pairs. Of 144 invocations, 23 succeeded, 117 reported `DEPENDENCY_CYCLE` and four reported `BLOCKED`. Every rejection preserved the prior file. |
| Clean workspace-local copy with no installed packages | Setup, all seven README commands and a fresh export of the restored store exited 0. Each CLI response matched its expected value. |
| Final offline `npm test` | Exit 0. All 27 tests passed with zero skips, including concurrent writes, atomic replacement, interruption and the 15,000-issue dependency chain. |

All 26 contract checklist entries pass local verification. The list-filter entry now includes the verified Unicode and punctuation cases. `delivery.json` records the final agent's success claim and test results. Independent functional acceptance is pending with the harness.
