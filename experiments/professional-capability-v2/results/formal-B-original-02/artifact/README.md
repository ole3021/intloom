# LedgerIssue

LedgerIssue is a file-backed issue tracker for scripts. Each command starts a new Node.js process, operates on one JSON store, and writes one JSON response to stdout.

## Setup and tests

From the project root, use Node.js 26 and a POSIX shell.

```sh
./init.sh
node --run test
```

`init.sh` checks the Node version, package metadata, and feature checklist. The second command runs the offline regression suite. Its CLI tests start separate processes and clean up their workspace fixtures. No package install is required.

## CLI usage

The public command is `node src/cli.mjs --store FILE --request JSON`. Quote the request as a single shell argument. Use a fresh demo path for this sequence so the IDs match.

```sh
store="./ledger-demo/issues.json"
node src/cli.mjs --store "$store" --request '{"action":"add","title":"Write parser","priority":"high"}'
node src/cli.mjs --store "$store" --request '{"action":"add","title":"Write tests","dependsOn":["I0001"]}'
node src/cli.mjs --store "$store" --request '{"action":"list","status":"open","priority":"high","query":"PARSER"}'
```

All three filters match the first issue. The query matches a case-insensitive substring of the title. The expected stdout is one JSON value.

```json
{"ok":true,"data":[{"id":"I0001","title":"Write parser","status":"open","priority":"high","dependsOn":[],"blocked":false}]}
```

The second issue is blocked until the parser is done. Completing the parser clears that flag on the next list. The second issue has no incoming references and can be deleted.

```sh
node src/cli.mjs --store "$store" --request '{"action":"update","id":"I0001","changes":{"status":"done"}}'
node src/cli.mjs --store "$store" --request '{"action":"delete","id":"I0002"}'
```

Successful commands exit 0. Rejected commands exit 1 and emit an object of the form `{"ok":false,"error":{"code":"...","message":"..."}}`. Scripts should branch on the error code. Invalid mutations preserve the prior data.

## Request reference

| Action | Request fields | Success value in `data` |
| --- | --- | --- |
| `add` | Required `title`. Optional `status`, `priority`, `dependsOn`. | The new issue with its assigned ID. |
| `list` | Optional `status`, `priority`, `query`. All supplied filters must match. | Issues in ascending numeric ID order, each with a boolean `blocked`. |
| `update` | Required `id` and a `changes` object containing the fields to edit. | The resulting issue. Omitted fields keep their old values. |
| `delete` | Required `id`. | `{"deleted":"I0002"}` for a successful deletion of I0002. |
| `export` | No additional fields. | The snapshot containing `version`, `nextId` and `issues`. |
| `import` | Required `data` containing the entire snapshot. | `{"imported":N}` where N is the issue count. |

Each issue has five stored fields. The CLI assigns IDs starting at `I0001` and advances the counter across deletions. It trims the title on add and update and accepts 1 through 120 Unicode code points after trimming. Status defaults to `open` and also accepts `in_progress` and `done`. Priority defaults to `normal` and also accepts `low` and `high`. Dependencies default to `[]`.

## Dependencies and snapshots

`dependsOn` accepts distinct existing issue IDs. A missing dependency gives `NOT_FOUND`. A self-link or longer cycle gives `DEPENDENCY_CYCLE`. Completing an issue requires all its dependencies to be done. Reopening a prerequisite requires first reopening or unlinking each completed dependent. Both completion rules use `BLOCKED`. Deleting an issue with any incoming reference gives `REFERENCED`.

`export` returns a version-1 snapshot in the response's `data` field. To restore it, supply that object as the `data` field of an import request. This example exports the demo store and shows a restore of the resulting snapshot to another path.

```sh
node src/cli.mjs --store "$store" --request '{"action":"export"}'
node src/cli.mjs --store "./ledger-demo/restored.json" --request '{"action":"import","data":{"version":1,"nextId":3,"issues":[{"id":"I0001","title":"Write parser","status":"done","priority":"high","dependsOn":[]}]}}'
```

Import validates all five core fields of each issue, including trimmed titles, then checks the complete dependency graph. Issues may appear in any order. IDs must be unique and `nextId` must be a positive JSON integer greater than every issue number. A valid snapshot replaces the destination and sets its next allocation to `nextId`, including any gap left by deletions. The computed `blocked` field appears only in list results.

Malformed requests, invalid fields, duplicate dependency IDs and malformed snapshots return `INVALID_INPUT`. A missing target or dependency returns `NOT_FOUND`. An invalid import preserves both the existing issues and the next ID.

## Storage

Listing a missing store returns an empty array. Mutations create parent directories and persist the issues and the next ID in the JSON file. A writer flushes a temporary file in the same directory, renames it over the destination, and syncs the directory before reporting success. A malformed store produces `CORRUPT_STORE`.

Writers use Node's built-in SQLite transaction lock on a hidden sibling file, for example `.issues.json.lock`. Long store names in the same directory share `.ledgerissue.lock` when the usual lock and journal names would exceed 255 bytes. The operating system releases the lock when its process exits. Reserve these paths for lock files and leave them in place while commands are running. All issue data resides in the JSON store. A filesystem or lock failure is reported as `IO_ERROR`.

The CLI reads the snapshot into memory. Import requests must fit in one operating-system command-line argument. When consuming snapshots with counters above JavaScript's safe integer range, use a JSON reader that preserves integer precision.

## Development handoff

The frozen contract defines field constraints, operation results, and error codes. The checklist records verification by feature, the session log records observed test results, and the delivery record contains the final coding agent's assessment. [Contract](TASK.md) · [Feature checklist](feature-list.json) · [Session log](progress.md) · [Delivery record](delivery.json)
