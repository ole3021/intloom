# LedgerIssue

LedgerIssue stores issues and their dependencies in a local JSON file. Each CLI process handles one request and prints one JSON response. Use `list` to find blocked work and `export` and `import` to move a ledger between stores.

## Setup and tests

Use Node.js 26 and run these commands from the project root. All runtime modules and the test runner ship with Node.

```sh
./init.sh
npm test
```

The initializer checks the Node version and feature checklist. The regression suite runs the CLI in separate processes and cleans up its stores inside the workspace.

## Usage

Supply a store path and one JSON request. These examples assume a fresh store.

```sh
store=./ledger-example/issues.json
node src/cli.mjs --store "$store" --request '{"action":"add","title":"Write parser","priority":"high"}'
node src/cli.mjs --store "$store" --request '{"action":"add","title":"Document parser","dependsOn":["I0001"]}'
node src/cli.mjs --store "$store" --request '{"action":"list","status":"open","priority":"normal","query":"PARSER"}'
node src/cli.mjs --store "$store" --request '{"action":"update","id":"I0001","changes":{"status":"done"}}'
node src/cli.mjs --store "$store" --request '{"action":"delete","id":"I0002"}'
node src/cli.mjs --store "$store" --request '{"action":"export"}'
```

A successful request exits 0. The first add prints this JSON object to stdout.

```json
{"ok":true,"data":{"id":"I0001","title":"Write parser","status":"open","priority":"high","dependsOn":[]}}
```

- **Add** takes a title of 1–120 Unicode code points after trimming. Status defaults to `open` and accepts `open`, `in_progress` or `done`. Priority defaults to `normal` and accepts `low`, `normal` or `high`. Supply distinct existing IDs in `dependsOn` or omit it for an empty list.
- **List** returns issues in ascending numeric ID order. The optional `status`, `priority` and `query` filters apply together. A query matches a literal substring using Unicode case-insensitive matching, so punctuation such as `.` matches itself. The example returns only `I0002`, with `blocked: true` because `I0001` is open. Completing `I0001` clears that flag on the next list.
- **Update** takes an ID and a `changes` object. Supply only the fields to edit. A supplied `dependsOn` array replaces the previous dependencies. The response contains the complete updated issue. To complete an issue, first complete its dependencies. To reopen a prerequisite, first reopen any completed issues that depend on it.
- **Delete** returns the removed ID under `deleted`. Remove incoming references before deleting an issue. After the example deletes `I0002`, the next add receives `I0003`.

**Export** returns a snapshot in the response's `data` field. **Import** takes that snapshot as its `data` field and replaces the whole destination, including its next ID counter. Each imported row must contain all five core fields, with a trimmed title. Rows can reference later rows. This request restores the snapshot produced by the example above into a second store.

```sh
node src/cli.mjs --store ./ledger-example/restored.json --request '{"action":"import","data":{"version":1,"nextId":3,"issues":[{"id":"I0001","title":"Write parser","status":"done","priority":"high","dependsOn":[]}]}}'
```

The import returns `{"ok":true,"data":{"imported":1}}`. A rejected import preserves the previous store and its counter. The request, including the whole snapshot, must fit in one operating-system command-line argument.

Errors exit 1 and print one JSON object to stdout, for example `{"ok":false,"error":{"code":"NOT_FOUND","message":"Issue I0002 does not exist"}}`. Use the code to identify the error.

| Code | Meaning |
| --- | --- |
| `INVALID_INPUT` | Malformed request, unsupported action, or invalid field |
| `NOT_FOUND` | A target or dependency ID is absent |
| `DEPENDENCY_CYCLE` | An issue depends on itself, directly or indirectly |
| `BLOCKED` | The requested state would give a done issue an unfinished dependency |
| `REFERENCED` | Another issue depends on the issue being deleted |
| `CORRUPT_STORE` | The existing file cannot be decoded as a supported ledger |
| `STORE_IO` | A filesystem or write-lock operation failed |

## Persistence

Listing a missing store returns an empty array. Mutations create missing parent directories. The JSON file contains the version, the next ID counter and the issues. IDs start at `I0001` and grow past four digits when needed. The counter is a positive JavaScript safe integer. An add requires room to increment it. A writer flushes a temporary file in the same directory, renames it over the destination and syncs the directory on POSIX. Readers see a complete snapshot.

Writers coordinate through a sibling lock file. For `issues.json` the file is `.issues.json.lock`. When the derived lock name would exceed 255 bytes, writers use `.ledgerissue.lock` in the same directory. Keep the lock file in place while the store is in use. Node's built-in SQLite module takes an OS lock on this file for the duration of a mutation. All issue data lives in the JSON file.

## Continuing development

The full contract is in [TASK.md](TASK.md). The [feature checklist](feature-list.json) gives the acceptance checks. Local results are recorded in the [session log](progress.md) and the [delivery report](delivery.json).
