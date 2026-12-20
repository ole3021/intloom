# LedgerIssue development log

## Session 1 · Initializer · 2026-12-11

The clean checkout supplied the frozen contract in `TASK.md` and an ESM package manifest with an existing test command. This session added the feature checklist, setup and usage instructions, a seven-task release fixture, an executable setup script and regression scaffolding. All 26 feature entries start with `passes: false`.

### Local checks

| Command or check | Observed result on Node.js v26.13.0 |
| --- | --- |
| `./init.sh` | Exit 0. The example passed checks for snapshot fields, unique IDs, task fields, dependency references, cycles and the done invariant. |
| `npm test` | Exit 1. Six tests ran. The fixture check passed. All five process-level tests failed because Node could not load `src/cli.mjs`. |
| Checklist inspection with Node | Exit 0. Parsed 26 entries, all with unique IDs, descriptions, acceptance steps and a false pass flag. |

The initializer deliverables are in place. Product implementation and independent functional acceptance are pending. The passing fixture check verifies the example in isolation. Its round trip through the CLI is still an open check.

### Next coding session

1. Read `TASK.md`, then use the acceptance steps in `feature-list.json` to choose a slice. Start with the CLI envelope, reading an absent store, adding an issue and listing it from a new process.
2. Implement snapshot validation and atomic persistence for the baseline actions. Extend the process tests for missing references, cycles, deletion protection, the done invariant and rejected imports. Use `node --test tests/cli.test.mjs` for focused feedback.
3. Use the dependency state computed for `list` to build the read-only `ready` queue. Run `node --test tests/ready.test.mjs` and the README's import and update example.
4. The archive reuse requirement is tracked under `capability-compatibility`. The tracked starter files contain no capability-package archive or consumer entry point. When the existing archive is supplied for this project, pass the project request in `TASK.md` through its consumer and record the archive identity and result. Archive reuse is unverified.
5. Run `npm test` before handoff. Mark a feature passing only after checking its listed behavior. Append the commands, results, features verified and remaining work to this log after each session. Record independent acceptance separately when available. The harness manages Git commits.

## Session 2 · Persistent CRUD and release queue · 2026-12-11

The CLI now implements `add`, `list`, `update`, `delete` and the read-only `ready` action. Missing stores read as empty. The JSON file holds the version, monotonic counter and core issues. Mutations lock before reading, validate in memory, flush a temporary file in the destination directory, rename it over the destination, and sync the directory on POSIX. A persistent sibling `.lock` file uses Node's built-in SQLite writer lock so overlapping processes cannot lose an update. Reads require only the JSON snapshot.

### Local checks on Node.js 26.13.0

| Command or check | Observed result |
| --- | --- |
| Initial `./init.sh` and `npm test` | Setup exited 0. The suite exited 1 with one pass and five failures due to the missing CLI. |
| `node --test tests/crud.test.mjs` | Exit 0, eight passed. Tests cover JSON envelopes on paths with spaces, field validation, ID gaps, independent and combined filters, numeric sorting across I9999/I10000, referenced deletion, corrupt stores and byte preservation. Old open handles saw the previous JSON after each mutation. All 12 concurrent adds persisted. |
| `node --test --test-name-pattern='ready reflects\|ready preserves' tests/ready.test.mjs` | Exit 0, two passed. The fixture's seven tasks were created through separate adds. After I0002 completed, I0003 entered the queue and I0007 still waited. Additional checks covered missing and empty stores, ties at all three priorities, reversed storage order and byte-identical snapshots after reads. |
| README CRUD commands against a disposable store | Exit 0. I0001 appeared in the filtered list and ready queue. After completion the queue was empty and nextId was 2. |
| Final `./init.sh` and `npm test` | Setup exited 0. The suite exited 1 with 13 passes and three failures out of 16. The baseline round-trip reaches the pending export action. Two readiness integration tests reach the pending import action. The existing negative import test receives INVALID_INPUT for an unsupported action, so its pass supplies no evidence of import validation. |

The eight passing feature entries are `cli-protocol`, `request-validation`, `issue-fields`, `title`, `id-counter`, `list-filters`, `delete` and `ready-process-updates`. Entries with acceptance steps requiring import or export remain open even where their CRUD or queue checks passed. These results are local engineering checks. Independent acceptance is pending.

### Next coding session

1. Complete dependency graph validation. The CRUD path already validates dependency types, duplicates, direct references and self-dependency. It protects referenced issues and checks direct completion and reopening constraints. In `src/issues.mjs`, `updateIssue` currently rejects a newly added dependency with `NOT_IMPLEMENTED` while transitive cycle validation is pending. Replace that guard, test valid rewiring, and verify that a multi-issue cycle yields `DEPENDENCY_CYCLE` without changing the file.
2. Add `export` through the read path and `import` under the same writer lock as CRUD. Validate the entire candidate before replacing the snapshot, including forward references, cycles and done dependencies. `src/model.mjs` contains field and stored snapshot checks. A missing dependency in an import must produce `NOT_FOUND`; malformed contents read from disk produce `CORRUPT_STORE`.
3. Run the README release-plan import walkthrough and the full suite. Check the remaining acceptance steps against the public CLI. The archive and its consumer were unavailable in the supplied workspace. Capability-package reuse and independent acceptance remain unverified.

## Session 3 · Dependencies and snapshots · 2026-12-11

Resumed from foundation commit `0ee3f06` with a clean working tree. The first `./init.sh` succeeded. The first `npm test` reproduced the recorded baseline on Node.js 26.13.0 with 13 passes and three failures at the missing import and export actions.

Add, update, import and store loading now validate references, dependency cycles and the completion invariant against the entire proposed graph. The iterative traversal accepts forward references and shared prerequisites. Updating dependencies can replace or clear existing links in one request. Export reads the snapshot through the existing read path. Import validates every record and the ID counter before committing the replacement under the existing writer lock.

### Local functional checks

| Check | Observed result |
| --- | --- |
| `./init.sh` and `npm test` | Both exited 0. All 21 regressions passed in the project and in a fresh workspace-local copy without installed dependencies. |
| Dependency changes through separate CLI processes | Valid rewiring succeeded. Self-links and a three-issue cycle returned `DEPENDENCY_CYCLE`. Forward completion, reopening protection, missing references and byte preservation passed. |
| Import and export through separate CLI processes | Valid replacement accepted forward references, gaps and an explicit future counter. Malformed final records and invalid graphs preserved the previous file. An old open file handle retained the original bytes after import. A valid import into a corrupt store returned `CORRUPT_STORE`. |
| README walkthrough using the seven-task fixture | Imported seven issues. The ready IDs were I0002, I0005, I0004 and I0006. Completing I0002 brought I0003 to the front in the next process. |
| Disposable 20,000-issue chain | Ready returned its single eligible prerequisite. An update closing the full chain returned `DEPENDENCY_CYCLE` and preserved every byte. |

The feature list now records 25 locally verified entries out of 26. All seven public CLI actions passed the local checks.

### Package evidence and remaining work

The project-local runtime record identifies `@professional-v2/long-running-agent-loom@1.0.0` and contains the exact additional release-readiness requirements in the input for all three sessions. It records `succeeded` for the initializer and foundation process results. The current invocation had no terminal result at the time of inspection. This session changed only product code, tests and project documentation.

`capability-compatibility` remains open for archive identity verification. The runtime record supplies the package name and version. The workspace lacks archive bytes or a digest for comparison with the original archive. Independent functional acceptance is also pending.

## Session 4 · Final CLI verification · 2026-12-11

Resumed from commit `c818140` and reviewed the task, feature list and three earlier session entries. Before editing, `./init.sh` and all 21 existing regressions passed on Node.js 26.13.0.

A separate CLI probe found that a malformed UTF-8 byte inside a title could survive JSON parsing as a replacement character. An add then silently rewrote the damaged store. Store loading now checks UTF-8 before decoding. The regression accepts a legitimate Unicode replacement character and checks that reads and mutations preserve a file with damaged bytes.

| Final check | Observed result |
| --- | --- |
| `node --test --test-name-pattern='invalid UTF-8' tests/crud.test.mjs` | Failed on the inherited implementation and passed after the fix. Ready, add and a valid import now return `CORRUPT_STORE` for the damaged file. |
| Standalone exercise of `node src/cli.mjs --store FILE --request JSON` | 43 separate processes ran against two disposable stores inside the workspace. Checked all seven actions, 27 successes and 16 expected errors. The exercise covered malformed JSON, corrupt-store protection, cycles, blocked reopening, referenced deletion, atomic import rejection and export/import after deletion. Both stores allocated I0009 after deleting I0008. |
| Release queue across restarts | Finishing the last of three prerequisites made I0007 eligible. Reopening a prerequisite removed I0007 in the next process. The extended regression compares all row fields and store bytes at each step. Its first run exposed a stale expected status in the test, which was corrected before rerunning. |
| `./init.sh` and `npm test` | Both exited 0. All 22 regressions passed. |
| README shell blocks in a fresh workspace-local copy | Setup, the full suite and all eight CLI requests succeeded without an install. The seven-task fixture imported successfully, and the documented change at the head of the ready queue matched the output. |

The project-local workflow record shows that entry validation succeeded and that the exact release-readiness requirements reached all four sessions of `@professional-v2/long-running-agent-loom@1.0.0` through its workflow input. The first three process results were `succeeded`. The final session was running when inspected. All edits in this session were confined to this product workspace.

25 of 26 features have passing local checks. The remaining item is `capability-compatibility`. The workflow record identifies a local build by name and version. Verifying that it came from the original archive requires archive provenance unavailable in this workspace. The final agent report in `delivery.json` therefore records `agentReportedSuccess: false`. Independent functional acceptance remains pending.
