# LedgerIssue session log

## 2026-12-11 · Initializer

The workspace began on branch `main` with a clean Git status. The supplied `TASK.md` defines contract version 1.0.0. The existing `package.json` already declares ESM and runs `node --test tests/*.test.mjs` through `scripts.test`.

Created a checklist of 28 features with stable IDs and concrete verification steps, the English README, executable `init.sh`, and the initial tests. Each CLI invocation in `tests/cli.test.mjs` starts a new OS process. The tests cover the issue lifecycle, dependency state changes, import replacement and rollback, and preservation of corrupt store bytes. Other cases remain enumerated in the checklist for future sessions.

### Recorded checks

| Check | Observed local result |
| --- | --- |
| `./init.sh` | Exit 0 on Node.js v26.13.0. Both scaffold checks passed. |
| `node --run test` | Exit 1. Two scaffold checks passed. All four CLI regressions failed on their first invocation because Node could not find `src/cli.mjs`. |
| Read `feature-list.json` with Node and assert every `passes` value is exactly `false` | Exit 0. All 28 features start at false. |

**Agent assessment.** The initializer scaffold is ready. Product implementation is pending and all feature flags retain their initial values.

**Independent functional acceptance.** No result supplied.

### Resume here

Start with the JSON request and response envelopes and the empty-store behavior in `cli-01`, `cli-02`, and `store-01`. A first process-level check is a list request against a missing file returning `{"ok":true,"data":[]}` with exit 0. Then exercise an add followed by a list in a fresh process at the same path. Follow the frozen contract for validation and atomic persistence.

After each session, append the feature IDs worked on, commands run, observed exit statuses and results, and remaining work. Update a checklist entry only when its steps have been exercised successfully. Keep independent acceptance recorded separately when available. The harness manages Git commits.

## 2026-12-11 · CRUD and atomic storage

Started from clean initializer revision `c64c559`. The CLI now handles `add`, `list`, `update` and `delete` for independent issues. IDs survive deletion of the highest ID and deletion of every issue. Titles are trimmed and counted in Unicode code points. Status, priority, target IDs, dependency-array syntax, change objects and filter types are validated. List combines all supplied filters and sorts IDs numerically.

`src/store.mjs` reads version-1 JSON and guards the entire read–edit–replace sequence with an OS-managed lock in a hidden sibling file. The lock uses Node's built-in SQLite module. All issues and the future ID counter live in JSON. Each successful mutation flushes a same-directory temporary file, closes it, renames it over the destination, and syncs the directory. Invalid edits leave the original JSON bytes intact.

### Observed local checks

| Check | Process result |
| --- | --- |
| Baseline `./init.sh` and `node --run test` | Setup exited 0 on Node v26.13.0. The suite exited 1 with two scaffold passes and four missing-entry-point failures. |
| Initial `node --test tests/core.test.mjs` | Exit 1 before implementation. The two new lifecycle and validation tests required the missing CLI. Both passed after the first implementation. |
| `node --test tests/core.test.mjs tests/storage.test.mjs` | Exit 0, all nine passed. Coverage includes restart persistence, ID gaps, title boundaries, explicit nulls, multi-field rollback, combined filters, numeric order through I10000, and corrupt-file preservation. |
| Storage process tests within that command | Held a reader open across add, update and delete. Each old descriptor retained every prior byte while a fresh reader saw the new JSON. Sixteen overlapping add processes all succeeded with distinct IDs and exactly sixteen saved issues. |
| Five README example requests in a disposable source-only runtime copy | Exit 0 with the documented command. Used separate processes, only `src/` and `package.json`, and no package install. An additional probe with Node's optional `--permission` flag exited 1 because that mode disables `fsync` on this runtime. |
| Full `node --run test` | Exit 1 with 12 passes and 3 failures. The lifecycle test reaches its export assertion, the dependency test reaches the first nonempty link, and the replacement test reaches import. These are the three deferred paths. |
| Initializer checklist audit | Read `git show HEAD:feature-list.json` and asserted that all 28 initial values were false. Exit 0. |

**Agent assessment.** The requested CRUD and persistence work passed the local functional checks for independent issues. Marked `runtime-01`, `cli-01`, `add-02`, `fields-01`, `fields-02` and `list-02` true. Partial coverage includes `cli-02`, `cli-03`, `store-01` through `store-04`, `add-01`, `deps-01`, `update-01`, `delete-01` and `list-01`. Their remaining checklist steps need graph or transfer support.

**Independent functional acceptance.** No result supplied.

### Next session

1. Replace the nonempty-link guard in `issueFields` and the corresponding unsupported-feature handling in `readStore` with graph validation. Currently a syntactically valid nonempty dependency list produces `UNSUPPORTED_FEATURE`. Validate existence, cycles, done prerequisites, reopening, and incoming references on delete. Compute list's `blocked` against the full store before filtering.
2. Add export and import to `src/cli.mjs`. Reuse the core field, ID and snapshot validation in `src/validation.mjs` and `src/store.mjs`. Validate an entire import, including forward references, before installation through the same locked atomic mutation path. Keep error codes specific to request, graph and on-disk failures.
3. Run the initializer regressions and the remaining feature-list steps, including replacement under an active reader and byte-for-byte rollback of invalid imports. Update flags after each feature's checks pass.

## 2026-12-11 · Dependency graph and snapshot transfer

Resumed from a clean worktree at `2f5c860`. Adds and updates now check the proposed graph for missing dependencies, cycles and completed issues with unfinished prerequisites. Deletion checks incoming references. List computes each matching issue's blocked flag against the full graph. Snapshot import resolves forward references, validates the counter and every issue, and installs the replacement through the existing writer lock and atomic rename. Export preserves the saved counter and projects only the core fields.

### Observed local checks

| Check | Process result |
| --- | --- |
| Baseline `node --run test` | Exit 1. Twelve passes and three failures at the first export, dependency link, or import. |
| `./init.sh` | Exit 0 on Node.js v26.13.0. Both setup checks passed. |
| `node --test tests/graph.test.mjs tests/snapshots.test.mjs` | Exit 0, eight passes. Covered self-links, longer cycles, multiple prerequisites and dependents, a 12,000-issue chain, forward references, counter gaps, empty replacement, and invalid snapshot rollback. |
| `node --test tests/storage.test.mjs` | Exit 0, four passes. Open descriptors retained the old bytes across all four mutations. A separate reader parsed complete snapshots through four successive imports. Corrupt stores survived valid import attempts byte for byte. |
| Seven README CLI examples in a disposable workspace copy of the source and package metadata | All commands exited 0. Every JSON response matched its expected value. The restored store matched the exported snapshot. |
| Full `node --run test` after adding the regressions | Exit 0, 24 passes, zero failures or skips. The suite also checks rejected mutations against the saved bytes, export and next allocation. |
| Initializer checklist audit | Read `git show c64c559:feature-list.json` and asserted that all 28 flags started at false. Exit 0. |

**Agent assessment.** All public feature checks pass locally. Updated `runtime-02`, `cli-02`, `cli-03`, `store-01` through `store-04`, `add-01`, `deps-01`, `deps-02`, `update-01`, `delete-01`, `delete-02`, `list-01`, `done-01`, `done-02`, `export-01`, `import-01` through `import-04`, and `handoff-01` to true.

**Remaining issues.** No known implementation gaps against the supplied contract.

**Independent functional acceptance.** Awaiting a result from the harness.

## 2026-12-11 · Final CLI verification and delivery

Resumed from clean revision `05653be` and read the contract, checklist and three session records. Before editing, ran `./init.sh` and `node --run test` on Node.js v26.13.0. Both exited 0, with two setup checks and 24 regression tests passing. The initializer revision `c64c559` contains the same 28 feature IDs, all initially false.

A separate driver ran 42 CLI processes in a source-only workspace copy. It checked all six actions, exit codes and exact response envelopes. It compared store bytes after malformed JSON, rejected dependency changes and invalid imports. It also checked counter continuity after deletion, restoration into a second store, and corruption handling for every action. The driver exited 0.

Additional probes found an invalid fractional counter that rounded to an integer before import validation, a valid large counter that could not be restored, a missed Greek sigma match, and failures for dash-prefixed and long store names. Four new process-level regression tests reproduced these defects before the fixes. The CLI now reads snapshot integers from their original number tokens, preserves large ID values through export and allocation, and applies case folding to literal substring searches. It accepts dash-prefixed paths and uses a shorter lock filename when needed.

### Final local results

| Check | Observed result |
| --- | --- |
| Four focused tests in `core.test.mjs`, `storage.test.mjs` and `snapshots.test.mjs` | Exit 1 before the fixes, with all four failing. Exit 0 after the fixes, with all four passing. The full suite also covers long literal queries and corrupt on-disk numeric fields. |
| Separate ten-issue graph exercise on the final build | Exit 0. All 79 child processes matched their expected responses and exit codes, including completion in dependency order, blocked reopenings, cycles, invalid import rollback, restoration, allocation after deletion, and preservation of corrupt bytes. |
| Seven README commands in a fresh copy containing only `src/` and `package.json` | All exited 0. Each response matched the expected JSON and both saved snapshots matched the export. |
| `./init.sh` and `node --run test` | Both exited 0. Two setup checks passed. All 28 regression tests passed with zero skips or failures. |
| Initial and final checklist comparison | Exit 0. All 28 IDs matched the initializer, and all final flags were true. |

Extended the verified steps for `cli-01`, `list-02` and `import-03`. The README now includes a command reference, field constraints and storage limits. All 28 existing features retained their passing flags after verification.

**Agent assessment.** All public requirements checked locally. The machine-readable claim, test summary and operating limits are in [delivery.json](delivery.json).

**Independent functional acceptance.** The harness result is pending.
