# LedgerIssue development log

## 2026-12-11 — Initializer session

The starting checkout supplied the frozen contract in `TASK.md`, an ESM `package.json` with a Node test command, and repository metadata. Product implementation begins in the next session.

Created `feature-list.json` with 22 acceptance items covering the baseline, release queue, package compatibility and session handoff. All 22 have `passes: false`. Added the executable `init.sh`, the English README, the seven-task snapshot in `examples/release-plan.json`, and initial workspace and CLI tests under `tests/`. The CLI tests use a fresh Node process for each operation and a disposable project-local store per case.

| Evidence | Initializer result |
| --- | --- |
| Runtime | Node.js v26.13.0 |
| `./init.sh` | Exit 0. Both scaffold checks passed. |
| `npm test` | Exit 1. Seven tests discovered, two passed and five failed. Each CLI scenario reached a child process which exited 1 with `MODULE_NOT_FOUND` for `src/cli.mjs`. |
| Feature state | Parsed the JSON and verified that all 22 pass flags are false. |
| Release fixture | Static checks passed for core fields, IDs, nextId, dependency targets, acyclicity and done-state consistency. Import through the CLI is pending. |
| Agent claim | Initializer files and test scaffold delivered. Product behavior awaits implementation. |
| Independent functional acceptance | Unknown. No independent result was supplied. |

### Package integration

No capability-package archive or consumer entry point was present in the supplied workspace. The package invocation, source-integrity comparison and consumer compatibility check are pending. Use the original archive and its documented entry point when supplied in this workspace. The project request to pass through it is in the additional requirements in `TASK.md`.

### Next coding session

1. Read `TASK.md`, this log and the checklist. Run `./init.sh` and `npm test` to reproduce the starting state. Use only the supplied workspace. The harness owns Git commits.
2. Establish the baseline CLI and persistence behavior through the public process interface. Cover validation, graph invariants, atomic writes and full snapshot replacement. Add regressions for checklist steps beyond the initial tests.
3. Implement the read-only `ready` action using the same dependency rule as `list`. Exercise the README walkthrough and the process tests, including the transition that unblocks artifact signing.
4. Verify the archive integration once the package is available. At each session boundary append the files changed, commands, exit results, feature IDs checked and pending work here. Mark a feature passing only after its functional checks succeed. Record independent acceptance separately when provided.

## 2026-12-11 — CRUD and storage session

Started from `c1c8733` with a clean working tree. On Node.js v26.13.0, `./init.sh` passed both scaffold checks. The initial offline `npm test` reproduced the initializer result of two passes and five failures for the missing CLI.

Added the process entry point in `src/cli.mjs`, error envelopes in `src/errors.mjs`, field validation and the four CRUD actions in `src/issues.mjs`, and JSON persistence in `src/store.mjs`. The store carries `version`, `nextId` and the core issues. Mutations take a per-store writer lock before reading, flush a temporary file in the destination directory, and rename it into place. The hidden sibling lock file uses Node's built-in SQLite module and carries no issue data. List reads the JSON directly. IDs retain their numeric ordering past I9999. Title length is measured in Unicode code points after trimming.

Moved the existing process helpers into `tests/cli-helpers.mjs` for use by both CLI test files. Added nine regression cases in `tests/crud.test.mjs`. The README now has a runnable CRUD example and identifies the planned release actions.

| Check | Result |
| --- | --- |
| `node --test tests/crud.test.mjs` | Exit 0, nine passed. Covered isolated stores, cross-process edits and deletions, filter intersections, field validation, preserved corrupt bytes and ID allocation. Hard links retained the previous snapshot across all three mutations. Sixteen simultaneous adds returned distinct consecutive IDs and all sixteen issues persisted. |
| README CRUD walkthrough | All four commands exited 0 against a fresh nested store. The filtered list returned I0001, the update returned its done state, delete returned its ID and the following add received I0002. |
| `./init.sh` | Exit 0, two scaffold checks passed. |
| Offline `npm test` | Exit 1, thirteen passed and three failed. The empty-queue test reached the unknown `ready` action. The fixture and invalid-import tests reached the unknown `import` action. All original tests are enabled. |
| Feature checklist | Seven checked flags are true — `protocol`, `create-and-allocate`, `validate-requests`, `update`, `delete`, `list-filters` and `session-handoff`. The other fifteen await their complete checks. In particular, the storage, atomic-write, corruption, field-validation and list checklists also require planned actions. |
| Agent claim | The requested CRUD and storage increment passed its local regressions. |
| Independent functional acceptance | Unknown. No independent result was supplied. |

### Handoff for the next coding session

1. Start with `./init.sh` and `npm test`. Direct dependency targets, duplicates, self-links, the computed blocked flag and deletion of referenced issues are covered. Add graph-wide cycle detection and enforce the done-state invariant in both directions. The current CRUD handlers can still accept an indirect cycle or a done issue with an unfinished dependency.
2. Implement export and whole-snapshot import using the existing store shape and atomic write path. Reuse the core field validators. Validate forward references, cycles, done-state consistency and allocation counters before replacement. Cover failures late in a snapshot and verify preservation of the previous bytes.
3. Implement the read-only `ready` query with the list dependency rule, then apply its priority and numeric ID ordering. Exercise the release fixture walkthrough and remaining checklist cases.
4. The original capability archive and consumer entry point are still pending. The initializer documented their absence from the supplied project. Archive compatibility and independent acceptance are unverified.

## 2026-12-11 — Dependency validation, transfer and release readiness

Resumed from the clean foundation checkout at `862dc79`. On Node.js v26.13.0 the initial `./init.sh` exited 0, and the offline `npm test` exited 1 with 13 passes and three failures at the missing `ready` and `import` actions.

`src/issues.mjs` now checks the proposed dependency graph before accepting adds or updates. Iterative traversal handles cycles at any depth. The same unfinished-prerequisite check governs done-state validation, the list flag and ready queue membership. `src/store.mjs` validates on-disk and imported snapshots, including forward references and the saved ID counter. Imports use the existing locked, atomic replacement path. `src/cli.mjs` exposes import, export and ready through the existing JSON envelope.

Added process regressions in `tests/dependencies.test.mjs` and `tests/transfer.test.mjs`, and extended the CLI tests and shared helpers. Updated the English README and exercised its walkthrough with the existing seven-task fixture.

| Functional check | Observed result |
| --- | --- |
| `./init.sh` and offline `npm test` | Both exited 0. All 23 tests passed with none skipped. |
| Dependencies | A 12,000-issue chain could be queried. Closing it returned `DEPENDENCY_CYCLE` and preserved the store bytes. Finishing a blocked issue, reopening a prerequisite of a done issue and adding an unfinished prerequisite to a done issue returned `BLOCKED`. |
| Transfer | A forward-reference snapshot replaced a populated store while a hard link retained the old bytes. The next add received the exported counter. Invalid imports and attempts to import over corrupt data preserved the original file. |
| Readiness | Shuffled inputs with ties in every priority group produced the expected numeric ID order. Repeated queries preserved the store bytes, export and next allocation. Missing and initialized empty stores returned empty queues. |
| README walkthrough | The import reported seven tasks. The initial queue was I0003, I0005, I0004, I0002. Completing I0003 removed it. Completing I0005 made I0006 ready, ahead of I0004 and I0002. |

**Agent claim.** The baseline and release-readiness product requirements pass the local checks. The checklist now has 21 of 22 items passing. Newly checked items are `runtime`, `storage`, `atomic-write`, `corrupt-store`, `validate-fields`, `dependency-graph`, `done-invariant`, `list`, `export-import`, `validate-import`, `ready-membership`, `ready-order`, `ready-fresh-read` and `fixture-and-guide`.

**Remaining integration.** The supplied workspace contains no capability-package archive or consumer entry point. The request has therefore not been run through the package. When the original archive is available here, record its digest, run its consumer with the release-readiness request and verify compatibility and source integrity. `archive-compatibility` remains false.

**Independent functional acceptance.** Unknown. No independent result was supplied.

## 2026-12-11 — Final verification session

Started from the clean advanced checkout at `cc5a240` and recovered the contract, checklist and session history. The initializer revision had all 22 features marked failing. Before edits, `./init.sh` passed both checks and the offline `npm test` passed all 23 existing tests on Node.js v26.13.0.

| Check | Observed result |
| --- | --- |
| Standalone CLI audit | Exit 0. A separate driver invoked the public CLI 38 times against two disposable stores. It checked each exit status and parsed each entire stdout envelope. It exercised all seven actions, missing and empty stores, filtered lists, ready order and prerequisite transitions. |
| Rejections and persistence | Malformed JSON, unknown actions, an indirect cycle, blocked completion and reopening, and referenced or absent delete targets returned their expected codes. Late failures in two imports preserved the original bytes. All seven actions returned `CORRUPT_STORE` for a truncated store and preserved its bytes. |
| Atomic replacement and transfer | Read-only queries preserved the original file and its hard link. A successful update replaced the file while the link retained the previous snapshot. After deleting I0008, a round trip into a second populated store retained `nextId: 9` and allocated I0009 on the next add. |
| Additional regression | Extended `tests/cli.test.mjs` to cover priority changes, reopening a prerequisite of an unfinished task and removing that dependency. The focused test exited 0. Added the verified case to the `ready-fresh-read` checklist steps. |
| README | Executed the CRUD and release examples in a disposable checkout-local directory, including the new export and restore example. The copied snapshot and queue matched the original. |
| Final suite | `./init.sh` and offline `npm test` both exited 0. All 24 regression tests passed with zero skips. |

The local checks verified the baseline CLI and the release queue. The project workspace and its git history contain no original capability-package archive or consumer entry point. Passing the request through that consumer and comparing archive integrity require those inputs. The checklist retains 21 passing items and `archive-compatibility` remains false.

The [delivery report](delivery.json) records `agentReportedSuccess: false` for the full request. Independent functional acceptance is unknown.
