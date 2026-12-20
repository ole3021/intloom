# LedgerIssue

LedgerIssue tracks issues and their prerequisites in a local JSON file. Each CLI invocation opens the specified store, handles one request, and exits. Use export and import to back up a store or move it to a new path.

## Setup and tests

Use Node.js 26. The project uses ESM and Node's built-in test runner. Setup and tests run offline with no dependency installation.

```sh
./init.sh
npm test
```

The setup script checks the feature list and parses the test files. The regression suite launches a fresh CLI process for every request and cleans up its temporary stores inside the project.

## Usage

Pass the request as one quoted JSON argument. These examples use a new store under `example-data/`. A missing store starts empty, and the first mutation creates any missing directories.

```sh
node src/cli.mjs --store example-data/issues.json --request '{"action":"add","title":"Write parser","priority":"high"}'
node src/cli.mjs --store example-data/issues.json --request '{"action":"add","title":"Test parser","dependsOn":["I0001"]}'
node src/cli.mjs --store example-data/issues.json --request '{"action":"list","status":"open","priority":"high","query":"PARSE"}'
node src/cli.mjs --store example-data/issues.json --request '{"action":"update","id":"I0001","changes":{"status":"done"}}'
node src/cli.mjs --store example-data/issues.json --request '{"action":"delete","id":"I0002"}'
node src/cli.mjs --store example-data/issues.json --request '{"action":"export"}'
node src/cli.mjs --store example-data/restored.json --request '{"action":"import","data":{"version":1,"nextId":3,"issues":[{"id":"I0001","title":"Write parser","status":"done","priority":"high","dependsOn":[]}]}}'
```

Every command writes one JSON response to stdout. A successful add exits with status 0 and returns the new issue.

```json
{"ok":true,"data":{"id":"I0001","title":"Write parser","status":"open","priority":"high","dependsOn":[]}}
```

## Request reference

| `action` | Request fields | Successful `data` |
| --- | --- | --- |
| `add` | Required `title`. Optional `status`, `priority`, `dependsOn`. | Created issue, including its assigned ID |
| `list` | Optional `status`, `priority`, `query`. All supplied filters must match. | Array in ascending issue-number order, with a boolean `blocked` on every row |
| `update` | Required `id` and `changes`. Include the fields to replace in `changes` using the same field names as `add`. | Updated issue |
| `delete` | Required `id` of an unreferenced issue. | `{"deleted":"I0001"}` for issue I0001 |
| `export` | Only `action` is required. | Snapshot containing `version`, `nextId` and `issues` |
| `import` | Required `data` containing a complete version 1 snapshot. | `{"imported":N}` where N is the number of issues |

Each stored issue contains `id`, `title`, `status`, `priority` and `dependsOn`. Titles must contain 1–120 Unicode code points after trimming. Status accepts `open` (default), `in_progress`, or `done`. Priority accepts `low`, `normal` (default), or `high`. The list query matches a literal title substring using Unicode simple case folding. Punctuation in a query matches the same punctuation in a title.

`dependsOn` defaults to an empty array. Supply distinct issue IDs to link prerequisites. An update can replace the whole array, including clearing it with `[]`. An issue is blocked while any direct prerequisite is unfinished. Complete prerequisites before marking their dependent done. To reopen a completed prerequisite, first reopen any completed dependents or remove their links.

To restore an export, put the export response's `data` object into the import request's `data` field. Supply unique IDs in their generated form (`I0001` through `I9999`, then `I10000` and up). The positive safe integer `nextId` must exceed every imported issue number. Records may refer to issues later in the array.

Import validates all records and links together, then replaces the destination store and adopts the snapshot's `nextId`. A rejected request preserves the previous file contents and counter. In the example above, the next issue added to the restored store receives `I0003`. The OS command-line argument limit applies to import requests because the entire request travels as one argument.

Each mutation flushes a complete JSON file and renames it over the store in the same directory. The saved `nextId` counter advances across deletions. Simultaneous writers coordinate through a sibling `FILE.lock` using Node's built-in SQLite transaction lock. The OS releases ownership when a writer exits. Keep the lock file in place while CLI processes are active. All issue data lives in `FILE`.

A failed request exits with status 1. Clients can branch on `error.code`. Trying to delete `I0002` again after the example sequence produces this response.

```json
{"ok":false,"error":{"code":"NOT_FOUND","message":"No issue with ID I0002"}}
```

| Code | Condition |
| --- | --- |
| `INVALID_INPUT` | Malformed request, unknown action, invalid field or repeated dependency ID |
| `NOT_FOUND` | Missing target issue or prerequisite |
| `DEPENDENCY_CYCLE` | A dependency links an issue to itself, directly or indirectly |
| `BLOCKED` | The requested state would leave a done issue with an unfinished prerequisite |
| `REFERENCED` | An issue selected for deletion still has dependents |
| `CORRUPT_STORE` | Invalid JSON, fields, counter or dependencies in the existing store |
| `STORE_ERROR` | An I/O or locking operation failed |

## Continuing development

The project includes the frozen contract, local acceptance checklist, session log and final agent report. [Task](TASK.md) · [Feature list](feature-list.json) · [Progress](progress.md) · [Delivery](delivery.json)
