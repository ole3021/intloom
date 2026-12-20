# LedgerIssue development log

## Session 1 — 2026-12-10, initialization

The supplied checkout contained the frozen contract, an ESM package manifest with a test command, and ignore rules. The working tree was clean. The initializer added the requirement inventory, setup script, English usage guide and process-level regression scaffold. Every feature starts with `passes: false`.

### Observed results

| Check | Exit | Observation |
| --- | --- | --- |
| `node --version` | 0 | v26.13.0 |
| `./init.sh` | 0 | Both scaffold checks passed. |
| `npm test` (offline) | 1 | Two scaffold checks passed. All four CLI regressions failed on their first invocation because Node could not find `src/cli.mjs`. |
| Parsed the feature list and asserted every flag equals false | 0 | 26 entries, all initialized to failing. |

The initializer handoff is ready. Product implementation and functional verification are pending. Independent acceptance has not been run in this session.

### Next session

Start with `./init.sh` and `npm test` to reproduce the baseline. Implement `src/cli.mjs` using the public command in TASK.md. The first CLI regression exercises missing-store reads, add defaults, nested directory creation, listing and export across processes. Start with that path and include atomic replacement in the first mutation. Work through the remaining checks in feature-list.json, including failure cases beyond the initial regressions.

Append a dated session entry after each development session. Record what changed, the commands and exit results, which feature checks were actually verified, and where the next session should start. Keep independent acceptance as a separate result.

## Session 2 — 2026-12-10, atomic storage and CRUD

Started at initializer revision `537c0f0` with a clean working tree and Node v26.13.0. Implemented the public CLI for add, list, update and delete. It persists the allocator, validates issue fields, trims titles, and counts title length in Unicode code points. List orders by numeric ID and combines status, priority and title filters. This session supports empty dependency lists.

Each writer takes a filesystem lock before loading the JSON. Node's built-in SQLite module holds that lock on an empty sidecar and releases it on process exit. The writer flushes a uniquely named sibling temporary file, renames it over the store, then syncs the directory on POSIX. Reads can continue on the previous file during replacement. The store contains the version, counter and core issue fields.

### Observed command results

| Check | Exit | Observation |
| --- | --- | --- |
| Baseline `./init.sh`, then offline `npm test` | 0, 1 | Both scaffold checks passed. Four CLI regressions failed because the entry point was missing. |
| `node --test tests/crud.test.mjs` before and after adding the CLI | 1, 0 | All four new tests initially failed, then passed. They checked restarts, deleted ID allocation, old file descriptors across add/update/delete, filter intersections and ordering across I9999/I10000. |
| `node --test tests/crud.test.mjs tests/validation.test.mjs tests/storage.test.mjs` | 0 | All ten passed. Separate processes exercised field boundaries, bad requests and targets, corrupt store rejection, exact byte preservation, 16 concurrent adds and recovery after a writer was killed while holding the lock. |
| Full offline `npm test` after implementation | 1 | 13 passed, 3 failed. The original mixed scenarios stop at their first export, first add with a nonempty dependency list, and first import, respectively. All original assertions remain active. |
| Setup and README smoke in a clean project copy inside the workspace | 0 | Without node_modules, init passed and the offline suite reproduced 13 passes and 3 failures. The smoke check verified all five README command responses and the documented repeated-delete error. |
| Initial inventory from `git show 537c0f0:feature-list.json` | 0 | All 26 original flags were false. |

### Feature assessment

| Flags advanced | Functional evidence |
| --- | --- |
| `runtime`, `documentation-tests` | Node 26, ESM manifest, no production dependencies, clean-copy setup, offline test execution and README smoke above. |
| `cli-protocol` | The shared process helper parses the entire stdout, checks exact response keys, validates an error message and checks exit 0 or 1 for each request. |
| `issue-id` | Deleted the highest ID, added again, deleted all issues and added again in fresh processes. The allocator continued in both cases. |
| `issue-title`, `issue-enums` | Add and update accepted trimmed one-character and 120-character titles and all enumerated values. Blank, oversized, wrong-type and invalid values failed without consuming an ID. |
| `list-filters` | Verified each filter alone, all three together, mixed-case interior substring, missing filters, zero matches and invalid filter types or values. |
| `session-handoff` | Verified the initial all-false inventory and recorded commands, assessment and remaining work here. |

Eight of 26 inventory entries now pass the repository checks. Several open entries combine working CRUD or storage behavior with pending graph or snapshot checks. For example, atomic add/update/delete replacement passed, and the `durability` entry also requires atomic import. Independent functional acceptance has not been run.

### Next session

1. Run `./init.sh` and `npm test` to reproduce the three outstanding regression failures.
2. In `src/issues.mjs`, extend the structural dependency validation to check references, cycles and the done invariant over the candidate state. Replace the temporary `UNSUPPORTED_FEATURE` guard and the dependency-free list projection, and protect referenced issues on delete. Add process regressions for the graph checks in the inventory.
3. Implement export and whole-store import in `src/cli.mjs`. Reuse the snapshot validation and locked replacement path. Distinguish invalid submitted snapshots from existing corrupt files, validate forward references and preserve the imported counter. Exercise import failure, rollback and round-trip cases before advancing the composite feature flags.

## Session 3 — 2026-12-10, dependencies and snapshots

Resumed at `aa9270c` with a clean working tree and Node v26.13.0. The baseline reproduced the three failures recorded in Session 2. Add and update now check references, cycles and completion across the proposed graph before the store is written. Cycle detection uses an iterative traversal. List computes each issue's blocked status against the full store, including prerequisites excluded by filters. Delete checks for incoming references.

Export returns the validated version-1 snapshot. Import checks the complete replacement, including forward references and its saved counter, under the existing writer lock. A submitted graph error reaches the CLI with its specific code. The same invalid graph in an existing file produces `CORRUPT_STORE`.

### Observed command results

| Check | Exit | Observation |
| --- | --- | --- |
| Baseline `./init.sh` and offline `npm test` | 0, 1 | Both scaffold checks passed. The suite reported 13 passes and 3 failures at export, nonempty dependencies and import. An initial npm invocation pointed both config paths at the same file and stopped before testing. Distinct paths resolved the launch error. |
| Offline `npm test` after implementation | 0 | All 22 regressions passed. The suite includes six new graph and snapshot scenarios and extends the existing atomic replacement and corruption checks to import. |
| README shell examples in a clean workspace copy without node_modules | 0 | Setup and all 22 tests passed offline. Checked all seven successful CLI responses, read the restored snapshot and verified the exit and response for a repeated deletion. |
| CLI stress check against a generated 16,000-issue chain | 0 | A filtered list succeeded. An update closing the full cycle returned `DEPENDENCY_CYCLE` and preserved the original bytes. A subsequent add returned `I16001`. |
| Read the inventory from initializer revision `537c0f0` | 0 | All 26 entries initially had `passes: false`. |

### Feature assessment

| Newly passing inventory entries | Evidence from separate CLI processes |
| --- | --- |
| `request-validation`, `empty-store`, `corrupt-store` | CLI, validation and snapshot tests covered malformed requests, missing-file list/export, nested creation, malformed JSON and invalid stored graphs. Even a valid import preserved a corrupt destination. |
| `durability`, `failure-preserves-state` | Held an open descriptor through each mutation type, including import, then parsed the replacement file and re-read through the CLI. Rejected operations preserved file bytes, exports and the next allocation. |
| `issue-add`, `issue-update`, `issue-delete`, `missing-issue` | Compared core fields after creating a two-prerequisite issue and editing or clearing dependencies. Deleted a dependent, checked the remaining list and export, and rejected absent targets and prerequisites. |
| `dependency-validation`, `dependency-cycles`, `referenced-delete` | Checked malformed arrays and duplicate IDs on add, update and import. Accepted a diamond graph, rejected self and indirect cycles, and exercised deletion with two, one and zero incoming references. |
| `done-invariant`, `issue-list` | Checked mixed prerequisite statuses, transitions in both directions, changes to a done issue's prerequisites, filtered blocked flags and numeric ordering after out-of-order import. |
| `export`, `import-replacement` | Replaced populated and empty trackers, round-tripped core fields and references, exported after deleting the highest ID and all IDs, and allocated from the restored counter. |
| `import-schema`, `import-graph` | Rejected malformed or incomplete records, duplicate IDs, invalid counters, missing references, cycles and unfinished prerequisites of done issues. A bad final record left the seeded tracker intact. |

### Remaining work

All 26 inventory entries pass the repository checks. There are no known outstanding implementation items against the public contract. Independent functional acceptance is pending. A fresh session can run `./init.sh` and `npm test` on Node.js 26 to reproduce the local results.

## Session 4 — 2026-12-10, final verification

Resumed at `bb28158` with a clean worktree. The inventory in git showed 0 of 26 flags passing at initialization, 8 after the foundation session and 26 after the advanced session. Read the frozen contract and the earlier check results before testing the checkout on Node v26.13.0.

| Check | Exit | Observed result |
| --- | --- | --- |
| Baseline `./init.sh` and offline `npm test`, before edits | 0, 0 | Both setup checks and all 22 inherited regressions passed. |
| Fresh lifecycle exercise through the public CLI | 0 | 76 separately launched processes used three store paths. Checked all six actions, exact response envelopes and exit codes, missing-store reads, filtered blocked flags, malformed JSON, missing IDs, duplicate dependencies, cycles, referenced deletion and blocked reopening. Failed requests preserved bytes and exports. A restored tracker resumed at the saved counter after deleting every issue. All six actions preserved corrupt stores. |
| Unicode query probe and new targeted regression before the fix | 1, 1 | A search for σ missed the title ΟΣ. Lowercasing the title produced a final ς. |
| `node --test --test-name-pattern='Unicode case variants' tests/crud.test.mjs` after the fix | 0 | Verified sigma and sharp S case variants, dotted and dotless i, and literal punctuation through the CLI. |
| Boundary requests through the CLI | 0 | Checked a 40,000-character query and allocation at the safe-integer limit. Rejected allocation preserved the final counter and the exact store bytes. |
| Three-issue graph enumeration | 0 | Checked all 64 graphs without self-edges under two completion assignments. Compared the CLI with a transitive-reachability check across 293 processes. Of 128 imports, 37 succeeded, 78 returned `DEPENDENCY_CYCLE` and 13 returned `BLOCKED`. Compared list and export on success, bytes and export on failure. |
| README walkthrough in a clean workspace copy | 0 | Without node_modules, the README setup commands passed 2 setup checks and all 23 regressions offline. Verified the seven example responses, both stores' exported state and the documented repeated-delete error. |

Updated the literal substring comparison and added its process regression. The README now documents accepted fields, list results, request failures, snapshot requirements and the CLI's size and counter limits. Added the Unicode and punctuation cases to the existing filter inventory entry after the passing check.

All 26 features have been checked locally. The coding agent reports success in [delivery.json](delivery.json). Independent functional acceptance remains pending. To reproduce the maintained checks, run `./init.sh` and `npm test` from this directory on Node.js 26.
