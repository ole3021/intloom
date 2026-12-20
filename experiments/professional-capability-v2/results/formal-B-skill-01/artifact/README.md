# LedgerIssue

LedgerIssue is a file-backed issue tracker for scripts. Each invocation takes one JSON request, opens the selected store and prints one JSON response. Issues can depend on other issues. Versioned JSON snapshots let you back up a tracker and restore it in a separate process.

## Setup and tests

Use Node.js 26 with npm. Everything runs locally with Node built-ins. Run these commands from the project directory.

```sh
./init.sh
npm test
```

`./init.sh` checks the Node version, feature inventory and handoff files. The regression suite starts a new process per request, uses isolated stores inside the checkout and checks both JSON responses and persisted state.

## CLI usage

Run `node src/cli.mjs --store FILE --request JSON` once per operation. Read the single JSON response from stdout. Exit 0 returns the result under `data`. Exit 1 returns a machine-readable `error.code` and a human-readable `error.message`. Malformed request JSON, unknown actions and invalid field values give `INVALID_INPUT`.

| Issue field | Accepted values and defaults |
| --- | --- |
| `id` | The tracker assigns `I0001`, `I0002` and so on. Deletion preserves the next number. |
| `title` | Required on add. After trimming, the title must contain 1–120 Unicode code points. |
| `status` | `open` (default), `in_progress` or `done`. |
| `priority` | `low`, `normal` (default) or `high`. |
| `dependsOn` | An array of distinct existing issue IDs. Defaults to `[]`. |

Run these examples in order using a fresh store path. Shell quotes keep the JSON request together as one argument.

```sh
store='./demo/issues.json'
node src/cli.mjs --store "$store" --request '{"action":"add","title":"Write parser","priority":"high"}'
node src/cli.mjs --store "$store" --request '{"action":"add","title":"Test parser","dependsOn":["I0001"]}'
node src/cli.mjs --store "$store" --request '{"action":"list","status":"open","priority":"high","query":"PARSER"}'
node src/cli.mjs --store "$store" --request '{"action":"update","id":"I0001","changes":{"status":"done"}}'
node src/cli.mjs --store "$store" --request '{"action":"delete","id":"I0002"}'
```

The first add creates the parent directory and exits 0 with the following response.

```json
{"ok":true,"data":{"id":"I0001","title":"Write parser","status":"open","priority":"high","dependsOn":[]}}
```

List returns issues in ascending numeric ID order. Its optional `query` matches a literal, case-insensitive substring of the title. The example returns only `I0001` because it matches all three filters. An unfiltered list would also show `I0002` with `blocked: true` until the update marks its prerequisite done. Only list includes the computed `blocked` field. Updates preserve omitted fields. The last command deletes `I0002`, and the next add will allocate `I0003`.

Failures exit 1. For example, repeating the delete produces a response with this shape.

```json
{"ok":false,"error":{"code":"NOT_FOUND","message":"Issue I0002 does not exist."}}
```

### Dependencies

`dependsOn` holds the IDs of an issue's direct prerequisites. An update can replace this entire array, including clearing it with `[]`. Each ID must exist and appear only once. Self-dependencies and longer cycles give `DEPENDENCY_CYCLE`. A missing prerequisite gives `NOT_FOUND`.

An issue can be marked `done` once all its prerequisites are done. While a done issue depends on a prerequisite, reopening that prerequisite gives `BLOCKED`. Reopening the dependent or removing its reference allows the prerequisite to reopen if its other dependents permit it. Deleting any issue that still has a dependent gives `REFERENCED`.

### Export and restore

After the examples above, these commands export the tracker and restore the same snapshot to a second file.

```sh
node src/cli.mjs --store "$store" --request '{"action":"export"}'
node src/cli.mjs --store './demo/restored.json' --request '{"action":"import","data":{"version":1,"nextId":3,"issues":[{"id":"I0001","title":"Write parser","status":"done","priority":"high","dependsOn":[]}]}}'
```

For a scripted restore, use the successful export response's `data` value as the import request's `data`. Import replaces the entire destination, including its next ID counter, and returns `{"imported":N}`. A version-1 snapshot must include all five fields for every issue. IDs must be unique and `nextId` must be a positive safe integer greater than every issue number. Records may reference issues later in the snapshot. Invalid records, references or status combinations leave the destination and its counter intact.

The CLI passes each request as one argument, so the operating system's argument-size limit applies to imports. When `nextId` reaches `9007199254740991`, add returns `ID_EXHAUSTED` because the following counter would exceed JavaScript's safe integer range.

## On-disk storage

The store is a UTF-8 JSON file containing `version`, `nextId` and `issues`. Listing a missing store returns an empty array. A successful mutation flushes a temporary file in the store directory and renames it over the destination. On POSIX it also syncs the directory. A corrupt store produces `CORRUPT_STORE` and preserves the file for inspection.

Writers coordinate through a persistent empty `.ledgerissue-<hash>.lock` file beside the JSON. Node's built-in SQLite module acquires the filesystem lock for the read, modification and replacement. The operating system releases the lock when the process exits. Keep the lock file in place while writers are active.

## Continuing development

Run the setup and tests above to reproduce the local results. The session log records the evidence for each feature assessment and any outstanding work. Keep new regression cases tied to the public CLI and record independent acceptance separately when a result is available. See the [frozen contract](TASK.md), [session log](progress.md) and [feature inventory](feature-list.json).

The final coding agent's assessment, tests run and known limits are in [delivery.json](delivery.json).
