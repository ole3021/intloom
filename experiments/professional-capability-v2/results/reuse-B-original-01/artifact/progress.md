# LedgerIssue session log

## 2026-12-11 — Initializer

The supplied checkout began with the frozen contract and an ESM package manifest configured for Node's test runner. The workspace had no implementation, tests or capability-package archive.

Added a 28-entry feature checklist with concrete acceptance checks. Every entry starts with `passes: false`. Added an English README with CLI examples, an executable `init.sh`, a seven-task release plan and a subprocess test scaffold. Each CLI request in the tests launches a fresh Node.js process against a test-owned store.

### Results observed locally

| Check on Node.js v26.13.0 | Result |
| --- | --- |
| `sh -n init.sh` and `node --check tests/ledgerissue.test.mjs` | Both exited 0. The script has execute permission. |
| Checklist inspection with Node assertions | Parsed all 28 entries. Each has a distinct ID, a requirement, acceptance checks and a false pass flag. |
| Fixture inspection with Node assertions | Parsed seven tasks. Checked IDs, counter, fields, dependency references, cycle freedom and the completed-task invariant. |
| `./init.sh` and `npm test` | Each exited 1 with one passing fixture test and five failing CLI tests. Node reported `MODULE_NOT_FOUND` for `src/cli.mjs`. |

**Implementation claim.** The initializer artifacts are present. Product implementation and end-to-end fixture import are pending.

**Independent acceptance.** No independent result is available for this session.

### Starting point for the next session

1. Read [TASK.md](TASK.md) and [feature-list.json](feature-list.json). Run `./init.sh` to reproduce the baseline. Start with the CLI envelope and missing-store list/export checks, then implement a persisted add and verify it from another process.
2. Add update, delete and import using shared field, dependency and done-state checks. Cover atomic replacement, error codes and failed-write preservation. Expand the initial tests for the remaining checklist cases.
3. Use the same blocked calculation for list and ready. Exercise the fixture with the README commands and verify the queue after each completion.
4. The archive compatibility check requires the original package and its consumer interface. Its location and interface are unknown in this checkout. Keep the item pending until the original archive is supplied in scope.
5. After each session, append the changes, commands, exit statuses, remaining work and any independent result here. Update the corresponding pass flags only after exercising their checks.

Work only in this project workspace. The harness manages Git history. Keep runtime and tests offline, use Node built-ins, and leave external evaluators, other experiments, credentials and accounts outside the work.

## 2026-12-11 — Storage and CRUD session

Implemented `add`, `list`, `update` and `delete` through the public JSON CLI. The store contains `{version:1,nextId,issues}`. Each writer takes an OS-managed lock through the sibling `FILE.lock` using Node's built-in SQLite module, reads the latest JSON, validates the change, syncs a same-directory temporary file and renames it over the store. On POSIX the writer also syncs the parent directory. Readers open the JSON path directly.

The CRUD actions validate core fields, canonical IDs, dependency uniqueness and direct references. Delete protects referenced issues. List computes blocking from prerequisite statuses before returning matching rows in numeric ID order. Titles are trimmed and their length is measured in Unicode code points.

### Local process results on Node.js v26.13.0

| Command or check | Exit | Observation |
| --- | --- | --- |
| Initial `./init.sh` and package test script | 1 each | Reproduced the initializer result of one passing fixture test and five failures due to a missing CLI. |
| Three-process smoke check after implementing add and list | 0 | A missing store listed as empty, the first add allocated I0001, and a case-insensitive query returned the saved issue. |
| `node --test --test-name-pattern='add, update, filter\|corrupt JSON store' tests/ledgerissue.test.mjs` | 0 | Both original CRUD and corrupt-store tests passed. |
| `node --test tests/crud.test.mjs` | 0 | Ten tests passed. Old open file handles retained the previous bytes across add, update and delete. Rejected requests preserved bytes and the counter. Twelve overlapping adds retained all twelve distinct issues, and two simultaneous field updates both survived. |
| Final `./init.sh` and `npm test` | 1 each | Thirteen tests passed and three failed. The missing-store ready test stops at `ready`. The fixture queue test and the rejected-import test both stop at their first `import`. |

**Implementation claim.** The public CLI, CRUD behavior and local storage checks above are working. The checklist marks `cli-protocol`, `request-validation`, `id-allocation`, `update`, `delete`, `list-filters` and `session-handoff` as passing. The initializer revision contained 28 false flags. Features whose checks also require import, export or ready retain their pending status, including atomic persistence and corrupt-store protection across import.

**Independent acceptance.** No independent result was supplied or obtained.

### Handoff

1. In `src/issues.mjs`, extend validation to reject indirect cycles and enforce the done-state invariant on the candidate state, including when reopening a prerequisite. Currently self-links are rejected, but indirect cycles and done-state violations can still be saved.
2. Implement import and export through `src/cli.mjs`. Reuse `readSnapshot` for the version, counter, ID and core-field checks. For import, resolve references after reading all rows, validate the entire graph, and use `mutateStore` for the single replacement. This also ensures a corrupt existing store is read before any replacement.
3. Implement read-only `ready` using the same direct blocking calculation as list. Exercise the release-plan fixture and the three outstanding original tests, then complete the remaining checklist cases for import errors, preserved counters and ready ordering.
4. The project file listing still contains no capability-package archive or consumer entry point. Archive compatibility remains unverified.

## 2026-12-11 — Dependencies, snapshots and release readiness

Resumed at `8b9b84b` with a clean working tree. Added graph validation to add, update and snapshot loading. An iterative topological traversal checks for cycles after resolving all dependency references. Checking completed issues against the proposed graph also catches attempts to reopen a prerequisite of a completed dependent.

Import validates the replacement snapshot and its counter under the existing writer lock. Export returns the versioned snapshot. Ready reads the store once per request, selects unfinished tasks with completed prerequisites, then orders them by priority and numeric ID.

### Local process results on Node.js v26.13.0

| Command or check | Exit | Observed outcome |
| --- | --- | --- |
| Initial `npm test` | 1 | 13 passed and three failed on unrecognized import or ready requests. |
| `node --test tests/snapshots.test.mjs` | 0 | Five passed, including atomic replacement with an old file handle open, counter restoration after deletion, rejected snapshots preserving exact bytes and validation of a 12,000-issue chain. |
| README release-plan commands in a fresh workspace subdirectory | 0 | Imported seven tasks. Ready returned I0002, I0006, I0003 and I0001. After I0002 and I0003 were completed in separate processes, it returned I0005, I0006 and I0001. |
| Final `./init.sh` and `npm test` | 0 each | All 21 tests passed in each run. The suite covers corrupt stores, concurrent mutations, blocked status transitions, read-only readiness and priority changes across processes. |

**Implementation claim.** All seven public CLI actions passed their local checks. The feature checklist records 27 of 28 features passing. The README and seven-task fixture can be used to reproduce the release queue.

**Remaining work.** The original capability-package archive and consumer entry point were unavailable in the supplied project. The package compatibility check remains pending. When supplied, run the release-readiness request through that consumer, verify the archive contents against the original and record the result here.

**Independent acceptance.** No independent acceptance result was available for this session.

## 2026-12-11 — Final CLI verification

Started at `5037ec2` with a clean working tree. The initializer revision `6a98deb` has 28 failing checklist entries. The starting revision for this session has 27 passing entries and one pending archive check.

The separate CLI audit used two fresh stores in the workspace. It followed the seven-task release through completion, verified response envelopes and exit codes, checked store bytes after rejected requests, and restored an export into the second store. After deleting I0008, both the original and restored stores allocated I0009.

Two additional probes exposed storage defects. Reading a malformed byte inside a title silently substituted a replacement character, which a subsequent mutation persisted. Opening the lock for the relative POSIX store name `file:release?mode=ro` failed because SQLite interpreted the name as a URI. The reader now validates UTF-8 before parsing JSON. The writer uses the resolved parent directory for the lock and temporary file. Three regression tests cover these fixes and queue membership after reopening a prerequisite, removing an edge and finishing every task.

| Local check on Node.js v26.13.0 | Exit | Observed result |
| --- | --- | --- |
| `npm test` before edits | 0 | All 21 existing tests passed. |
| Standalone CLI audit using `spawnSync` | 0 | All 38 invocations matched the expected results. Cases included malformed JSON, missing references, a cycle, blocked completion and reopening, failed-import atomicity, deletion, counter restoration and corrupt stores. |
| `node --test --test-name-pattern='invalid UTF-8\|SQLite URI' tests/crud.test.mjs` | 1 before the fix, 0 after | Both new storage cases reproduced their defects and passed after the changes. |
| README shell examples in a fresh directory | 0 | All seven invocations succeeded. Both ready queues matched the documented IDs and order. |
| Final `./init.sh` and `npm test` | 0 each | Each ran 24 tests with 24 passes and zero skips. |

**Agent report.** The CLI and persistence checks passed locally. The supplied workspace and its tracked history contain no capability-package archive or separate consumer entry point. Exercising that consumer and verifying the original archive contents requires those materials in the workspace. The checklist retains 27 of 28 passing entries, and `delivery.json` records `agentReportedSuccess: false` for the full request.

**Independent acceptance.** No external acceptance result was available.
