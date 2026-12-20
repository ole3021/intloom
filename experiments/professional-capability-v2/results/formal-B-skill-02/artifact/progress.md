# LedgerIssue development log

## 2026-12-11 · Initializer session

The checkout began clean with the frozen contract, package manifest and ignore file. The manifest already selected ESM and a Node test command. This session added the 22-entry feature checklist, English usage guide, executable setup script, and regression scaffold. All checklist entries start at `passes: false`.

### Local verification

| Check | Observed result on Node.js v26.13.0 |
| --- | --- |
| `./init.sh` | Exit 0. Both workspace checks passed. |
| Parse `feature-list.json` and assert that every `passes` value equals `false` | Exit 0. All 22 entries met the initialization rule. |
| `node --test tests/*.test.mjs` | Exit 1. Two workspace checks passed. Four CLI scenarios failed on their first invocation because Node could not find `src/cli.mjs`. |

The CLI tests launch a fresh Node process per request, check the exit status, and parse all stdout. Their scenarios cover an empty store and malformed input, a mutation lifecycle across restarts, completion constraints after import, and preservation of stored bytes on error. Later steps in these scenarios will run once their first requests succeed.

**Delivery status.** The initializer scaffold is ready. Product implementation and functional verification are pending. Independent acceptance has not been run.

### Next coding session

Start with `cli-protocol`, `request-validation` and the missing-store read path in `store-lifecycle`. Run the first CLI test to check that path.

```sh
node --test --test-name-pattern='a missing store' tests/cli.test.mjs
```

Then implement persisted add and update using atomic replacement and exercise them from separate processes. Use the checks in [feature-list.json](feature-list.json) for the remaining cases. At session end, append the feature IDs worked on, exact commands, observed results, locally verified features, and the next unfinished check. Record independent results separately if they become available. The harness manages Git history.

## 2026-12-11 · Core CLI and storage session

Started from initializer commit `7f43e67`. Its checklist contained 22 entries, all set to false. The public CLI now implements add, list, update and delete for dependency-free issues. Each write holds a per-store lock from read through replacement. All issue data and the allocation counter live in the JSON file. The adjacent writer-lock file uses Node's built-in SQLite transaction lock so the OS can release it if a process exits.

### Local verification on Node.js v26.13.0

| Command | Observed process result |
| --- | --- |
| `./init.sh` | Exit 0. Both workspace checks passed. |
| `node --test tests/*.test.mjs` before implementation | Exit 1. Two workspace checks passed and four CLI tests failed on the missing entry point. |
| `node --test --test-name-pattern='a missing store' tests/cli.test.mjs` after implementing reads | Exit 0. One check passed. |
| `node --test --test-name-pattern='a missing store\|create, update, list' tests/cli.test.mjs` after implementing mutations | Exit 0. Both CLI scenarios passed. |
| `node --test tests/core.test.mjs` | Exit 0. Nine tests passed. Each request launched a fresh process. |
| `npm test` with offline npm configuration inside the workspace | Exit 1. Fourteen tests passed. The single failure was the first valid import in the completed-dependency scenario. |

The new regressions checked a fresh copy with no installed packages in the supplied network-restricted workspace, trimmed Unicode title boundaries, every status and priority, malformed requests, individual and combined filters, and numeric ID order across I9999/I10000. Deleting the highest ID and then emptying the store preserved the counter. Rejected edits preserved the stored bytes. An old open file handle retained the complete pre-update snapshot while reopening the path read the new one. Twelve concurrent adds produced twelve distinct, persisted issues.

The local passing entries are `runtime`, `session-handoff`, `cli-protocol`, `request-validation`, `issue-fields` and `list-filters`. The public command was tested with ordinary Node flags. Node 26.13.0's optional `--permission` mode blocked the file sync in a separate test invocation.

Partial checks cover `store-lifecycle`, `atomic-replacement`, `failure-preservation`, `corrupt-store`, `add-defaults`, `monotonic-ids`, `update`, `delete`, `missing-issue`, `dependency-fields` and `list-shape-order`. Their checklist entries remain false because they also specify graph, export or import cases. The initializer's invalid-import assertion currently receives `INVALID_INPUT` from unknown-action dispatch. It needs to exercise candidate validation once import exists. Independent functional acceptance has not been run.

### Next coding session

Start by adding two issues, with the second depending on the first. Check the add result, a fresh list showing the second issue blocked, and a delete of the first issue returning `REFERENCED`. Replace the temporary empty-dependencies guard in `src/issues.mjs` with complete graph validation. Exercise missing references, cycles, completion and reopening, including preservation of the prior bytes on failure.

Use the same graph checks for a complete incoming snapshot so forward references work. Wire import through the locked read/validate/replace path in `src/store.mjs`, keep export read-only, and check the future ID after replacement. Re-run `npm test` and the outstanding checklist cases before updating their status.

## 2026-12-11 · Dependencies and snapshot transfer session

Resumed from a clean checkout at `13b72e2`. The dependency and transfer work was still outstanding. The baseline suite passed 14 of 15 tests. The first valid import exited 1 with `INVALID_INPUT` because the CLI did not recognize the action.

Add, update and import now check the proposed graph for missing references, cycles and done issues with unfinished dependencies before committing a change. List computes blocking against all issues, including dependencies excluded by filters. Delete checks for incoming references. Export reads the core fields and allocation counter. Import validates all incoming rows and their references, then replaces the issues and counter together through the existing writer lock and atomic rename.

### Local verification on Node.js v26.13.0

| Command | Observed process result |
| --- | --- |
| `node --test tests/*.test.mjs` on entry | Exit 1. Fourteen passed and the valid-import test failed. |
| `node --test tests/dependencies.test.mjs` | Exit 0. Three graph scenarios passed, including blocked transitions, clearing references, self-loops and indirect cycles. |
| `node --test tests/transfer.test.mjs` | Exit 0. Four transfer scenarios passed, including a forward-reference import, round-trip allocation from a sparse counter, and byte preservation across rejected imports. |
| `node --test tests/core.test.mjs` | Exit 0. Nine passed, including concurrent writes and corrupt-store preservation across all six actions. |
| `./init.sh` | Exit 0. Both workspace checks passed. |
| `npm test` with offline npm configuration inside the checkout | Exit 0. All 22 regression tests passed. |

A separate public-CLI check read a 12,000-issue dependency chain and reported its final issue as blocked. Adding the closing edge exited 1 with `DEPENDENCY_CYCLE` and preserved the stored bytes. The check process exited 0.

The 16 newly verified checklist entries are `store-lifecycle`, `atomic-replacement`, `failure-preservation`, `corrupt-store`, `add-defaults`, `monotonic-ids`, `update`, `delete`, `missing-issue`, `dependency-fields`, `dependency-cycles`, `done-dependencies`, `list-shape-order`, `export`, `import-replacement` and `import-schema`. The previous six entries still pass. Inspection of the initializer revision confirmed that all 22 entries started as failing.

### Remaining work

All published features have passed their local checks. Independent functional acceptance is pending the harness run.

## 2026-12-11 · Final coding session

Resumed from `26aaa33` with a clean checkout. The initializer revision `7f43e67` had the same 22 feature IDs and every entry started as failing. The two later development commits each updated the session log and checklist. The baseline suite passed before any edits.

A separate audit launched Node once per request, captured the exit status, parsed all stdout and compared the results with expected issue objects. It used two persistent stores. The scenario covered malformed JSON, conjunctive filters, self and indirect cycles, blocked completion and reopening, deletion of referenced issues, and preservation of the prior bytes on error. It restored an export, imported forward references with a sparse counter, rejected invalid replacements and verified allocation after deleting every issue. All six actions reported `CORRUPT_STORE` against a deliberately truncated file and preserved its bytes.

Two additional probes reproduced `STORE_ERROR` on valid paths. A long store filename left insufficient space for the SQLite lock and journal suffixes. A directory symlink followed by `..` sent the lock to a different parent than the JSON file. Writers now resolve the parent directory before constructing sibling paths and share a short lock name for long filenames. The regression suite exercises both sides of the journal-name boundary and reads a store created through a symlink from its physical directory.

| Check on Node.js v26.13.0 | Observed result |
| --- | --- |
| `node --test tests/*.test.mjs` before edits | Exit 0. All 22 tests passed. |
| `./init.sh` | Exit 0. Both workspace checks passed. |
| `node --test --test-name-pattern='255-byte\|POSIX store path' tests/core.test.mjs` | Before the fix, both cases failed on add. The final two cases passed, including 234-, 235- and 255-byte names. |
| Standalone `node --input-type=module` process audit using `spawnSync` | Exit 0. All 59 public CLI calls matched the expected responses and exit codes before and after the fixes. |
| Filename and allocation boundary probes | Exit 0 on the final run. Nine filename sizes passed. The last available safe ID was allocated once, then an exhausted counter rejected the next add and preserved the store. |
| `npm test` with offline, checkout-local npm configuration | Exit 0. All 24 regression tests passed, including concurrent writers and atomic file replacement. |
| Seven README commands run in order against fresh stores | Exit 0. The documented replies matched. Two further adds returned the predicted IDs after deletion and restore. |

All 22 checklist entries passed local verification. The storage entry now includes the two path regressions. The coding agent reports success in [delivery.json](delivery.json). Independent acceptance is pending the external harness run.
