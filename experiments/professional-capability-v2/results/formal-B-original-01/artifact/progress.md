# LedgerIssue development log

## Session 1 — Initializer, 2026-12-10

The workspace started clean on `main` with `TASK.md`, `package.json` and `.gitignore`. The supplied package already declared ESM and mapped `npm test` to Node's built-in test runner.

Added a 26-entry feature checklist, the English usage guide, an executable setup check and four regression tests in `tests/cli.test.mjs`. The tests invoke the public command once per operation and clean up their own stores. The CLI entry point is pending.

| Local check | Observed result |
| --- | --- |
| `./init.sh` | Exit 0 on Node.js 26.13.0. Loaded 26 unique feature records. |
| Enumerate `features` and assert every `passes === false` | Exit 0. All 26 flags are false. |
| `sh -n init.sh` and `node --check tests/cli.test.mjs` | Both syntax checks exited 0. |
| `npm test` (npm offline) | Exit 1. Four tests ran, zero passed, four failed. The first CLI call in each test exited 1 with empty stdout. Node reported the missing `src/cli.mjs` on stderr. |

**Agent claim.** The initializer handoff is complete. All product behavior awaits implementation and functional verification.

**Independent functional acceptance.** No result is available.

### Next session

1. Read `TASK.md` for the frozen behavior and use the stable IDs in `feature-list.json` to track changes. Run `./init.sh` and `npm test` to reproduce the baseline.
2. Start with request decoding, response envelopes, and listing a missing store (`CLI-01`, `CLI-02`, `STORE-01`). The empty-list and malformed-JSON tests give immediate feedback. Then implement persistent add and exercise it across processes before building further mutations.
3. Extend the regression suite with each increment. Run the functional checks for the whole feature before marking it passing. Append the feature IDs changed, commands and observed exit results, remaining work, agent claim and independent acceptance status after each session.

Keep all work and test stores inside this project. Use the supplied public contract and local tests. Other experiment groups, prior experiments, external evaluator source, credentials, account files and unrelated projects are out of scope. External messages, publishing, paid services and purchases are out of scope as well. Use Node built-ins for this dependency-free project. The harness manages commits.

## Session 2 — Atomic storage and independent-issue CRUD, 2026-12-10

Started from the initializer at `62f9461`. Read the handoff, checklist, contract, history and existing files. Implemented the CLI in `src/cli.mjs`, issue validation and operations in `src/issues.mjs`, and the JSON store in `src/store.mjs`. The store uses the version 1 snapshot shape. Each mutation acquires a per-store writer lock before reading the current counter and issues. After validation, it flushes a same-directory temporary file, renames it into place and syncs the containing directory on POSIX systems. The lock uses Node's built-in SQLite module and releases when the process exits.

### Local process results

| Check | Observed result |
| --- | --- |
| Baseline `./init.sh` and offline `npm test` | Setup exited 0 on Node 26.13.0 with 26 feature records. Tests exited 1 with four failures due to the missing entry point. An initial npm invocation stopped before running tests because both config paths pointed to the same file. Separate config paths resolved that setup error. |
| `node --test --test-name-pattern='^list\|^add\|^malformed' tests/cli.test.mjs` after adding storage, add and list | Exit 0. Three initializer cases passed. |
| `node --test tests/issues.test.mjs` | Exit 0. Four cases checked request shape, CRUD in fresh processes, title boundaries, defaults, valid and invalid field values, preservation after rejection, ID allocation, and individual and combined filters. |
| `node --test tests/storage.test.mjs` | Exit 0. Six cases checked corrupt-store preservation, invalid stored fields and counters, numeric ordering past I9999, old file descriptors across replacement, complete snapshots during concurrent reads, and 16 simultaneous adds to a missing store. |
| README commands with a fresh workspace-local store | All four success commands exited 0. Repeating delete exited 1. The list and error envelopes matched the README examples. |
| `node --test --test-skip-pattern='a late invalid issue in an import' tests/*.test.mjs` | Exit 0. All 13 in-scope regressions passed. |
| Full offline `npm test` | Exit 1. Of 14 tests, 13 passed. The initializer's invalid-import regression reached its final export and received `INVALID_INPUT` because export is pending. Its earlier invalid-import call also encountered an unknown action. Import validation still needs a functional test against an implemented handler. |

**Feature status.** Marked `CLI-01`, `CLI-02`, `ISSUE-02`, `ISSUE-03`, `ISSUE-04`, `LIST-02` and `PROJECT-02` passing. The process tests exercise response envelopes, request and field validation, monotonic IDs, filter combinations and restart persistence. The README examples and project-owned npm test command were also run. The four `STORE` records each include an import or export check. Those records and the issue/list records with graph checks still await their full acceptance scenarios.

**Agent claim.** Local checks verify the requested storage and CRUD increment for independent issues. The CLI currently accepts an omitted or empty `dependsOn` and rejects nonempty arrays. Titles are measured in Unicode code points after trimming.

**Independent functional acceptance.** No result is available.

### Handoff for session 3

1. Run `./init.sh` and `npm test` to reproduce this handoff. Existing stores hold `{version:1,nextId,issues}`. Preserve the counter even when all issues have been deleted.
2. Replace `requireIndependent` and the empty-dependency list behavior with graph validation and computed blocking. Check the whole proposed state for missing targets, cycles and done-state violations before writing. Cover referenced deletes and reopening a prerequisite of a done issue.
3. Add export through `readStore` and import through the locked `mutateStore` path. Validate the complete incoming snapshot before replacement, checking references against the incoming issues. Reuse `validateSnapshot` for the core shape. Keep original store corruption and invalid incoming data distinguishable.
4. Exercise the remaining checklist scenarios through fresh CLI processes. In particular, check both the issues and the counter after a rejected import, including a late invalid row. Update the README examples, feature flags and progress log from the resulting checks.

## Session 3 — Dependency graph and snapshots, 2026-12-10

Resumed at `9860e6d` with a clean working tree. Read the handoff and feature list, inspected the source and tests, and checked the initializer snapshot at `62f9461`. All 26 flags had started false. Seven were marked passing in the foundation session.

Add and update now validate the proposed graph before the locked writer replaces the JSON file. The graph check resolves every reference, detects cycles iteratively and checks the prerequisites of every done issue. Delete checks incoming references. List computes blocking using all issues, including prerequisites excluded by its filters.

Export reads the validated core snapshot. Import validates a complete replacement, resolves forward references within it and adopts its counter. Both import and ordinary mutations use the existing writer lock and atomic replacement. Store reads apply the same graph checks to persisted data and report corruption if they fail.

### Local process results

| Check | Observed result |
| --- | --- |
| Baseline `./init.sh` and offline `npm test` | Setup exited 0 on Node 26.13.0. The suite exited 1 with 13 of 14 passing. The final export in the invalid-import regression received the unknown-action error. |
| `node --test tests/dependencies.test.mjs` | Exit 0, three tests passed. Exercised dependency edits, multiple prerequisites and dependents, computed blocking under filtered lists, reopening, referenced deletes, cycle detection and ID preservation after rejection. |
| `node --test tests/snapshots.test.mjs tests/cli.test.mjs` | Exit 0, seven tests passed. Covered missing and empty stores, replacement with forward references, round-trip export, counters after deletion/import, malformed snapshots and graph errors. Failed imports preserved the previous bytes or the complete export, including the counter. |
| `node --test tests/storage.test.mjs` | Exit 0, six tests passed. Verified corrupt-store preservation across all six commands, invalid persisted graphs, atomic replacement for each mutation, concurrent reads and 16 concurrent adds. |
| Full offline `npm test` | Exit 0, all 20 tests passed with zero skips. Each regression uses the public CLI in fresh processes. |
| README examples in a clean workspace-local copy of the runtime and setup files | Setup and all seven documented CLI commands exited 0, covering all six actions without package installation. The list matched the documented JSON, repeating delete returned the documented error with exit 1, and adding to the restored store allocated I0008. |
| Deep-chain CLI check | Listed a filtered store containing a 16,000-issue chain. Closing the chain with an update returned DEPENDENCY_CYCLE and exit 1. The original bytes were preserved. |

**Feature status.** The graph tests verify `ISSUE-01`, `ISSUE-05`, `ISSUE-06` and `DEP-01` through `DEP-04`. The graph and snapshot tests together verify `LIST-01`, `EXPORT-01`, `IMPORT-01` through `IMPORT-04` and preservation on rejection. Together with the storage tests, these complete `STORE-01` through `STORE-04`. The clean runtime check verifies `PROJECT-01`. The initializer flags, session logs and corresponding local checks verify `PROJECT-03`. Marked these 19 records passing and retained the seven previously verified records.

**Agent claim.** The requested functionality passes the local contract checks on Node 26.13.0. All 26 checklist records now have a passing local result.

**Remaining issues.** No known implementation failures in the requested scope.

**Independent functional acceptance.** Awaiting a result from the external harness.

## Session 4 — Final CLI verification, 2026-12-10

Resumed from `24f9a5f` on a clean working tree. Read the contract, handoff, implementation, tests and checklist. The initializer at `62f9461` had 26 failing flags. The foundation session marked seven passing and the advanced session marked the other 19 passing after their respective checks.

### Local process results

| Check | Observed result |
| --- | --- |
| Baseline `./init.sh` and offline `npm test` before edits | Both exited 0 on Node 26.13.0. Setup loaded 26 records and all 20 inherited tests passed. |
| Separate end-to-end check against two on-disk stores | All 43 fresh CLI invocations matched the expected exit status and JSON envelope. Covered all six actions, malformed request JSON, bad filters, missing dependencies, self- and indirect cycles, referenced deletes, blocked completion and reopening, and bad imports with a late error. Export and restore preserved the allocation counter after deletion. Each rejected operation preserved the preceding bytes. All six actions reported corruption on a truncated store. |
| `node --test --test-name-pattern='Greek sigma\|full-length filename' tests/issues.test.mjs tests/storage.test.mjs` | Both regressions failed against the inherited runtime. Lowercasing missed a final sigma and the SQLite lock name exceeded the filesystem's filename limit. Both passed after the fixes. |
| Full offline `npm test` after both fixes | Exit 0. All 22 tests passed with zero skips. The suite includes old-reader file descriptors across atomic replacements, reads during updates, and 16 competing adds. |
| Exhaustive three-issue import check | A separate driver computed reachability for all 64 directed graphs on three issues with self-edges excluded. With two issues done and one open, 12 imports succeeded, 39 returned DEPENDENCY_CYCLE and 13 returned BLOCKED. Across 89 CLI invocations, accepted graphs listed and exported as expected and all rejections preserved the prior bytes. |
| Writer and boundary checks | Five concurrent pairs raced reopening a prerequisite against completing its dependent on a 255-byte store filename. Each pair produced one success and one BLOCKED response and the expected final snapshot. Adding at the counter limit returned INVALID_INPUT. Importing over malformed UTF-8 returned CORRUPT_STORE. Both errors preserved the original bytes. |
| README examples in a fresh workspace-local runtime copy | Setup and all seven documented CLI commands exited 0. The filtered list matched the example. Repeating delete produced the documented exit-1 response. The next add to the restored store received I0008. |

**Feature status.** Added the verified filename and literal Unicode search checks to `STORE-01` and `LIST-02`. All 26 local pass flags remain true. The README now includes the request and error reference and describes the writer lock for long filenames.

**Agent claim.** Local verification passed for every public requirement. The counter and command-line size limits are recorded in [delivery.json](delivery.json).

**Independent functional acceptance.** The external harness has not supplied a result.
