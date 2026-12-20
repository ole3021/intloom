# LedgerIssue

LedgerIssue stores issues and their dependencies in a local JSON file. Each CLI invocation handles one request. Use `list` to see which issues are blocked and `export` to take a snapshot that another store can import.

## Setup and tests

Use Node.js 26. The project uses ES modules and Node built-ins and runs offline without a package installation.

```sh
./init.sh
npm test
```

The setup script checks the Node version and the feature checklist. Tests create temporary stores in the checkout and run CLI requests in separate processes.

## Usage

From the project root, pass the request JSON as one argument. These examples assume a fresh store.

```sh
node src/cli.mjs --store ./data/issues.json --request '{"action":"add","title":"Write parser","priority":"high"}'
node src/cli.mjs --store ./data/issues.json --request '{"action":"list","status":"open","priority":"high","query":"PARS"}'
```

The list command returns this response.

```json
{"ok":true,"data":[{"id":"I0001","title":"Write parser","status":"open","priority":"high","dependsOn":[],"blocked":false}]}
```

Make shipping depend on the parser. The first list below reports `blocked: true` for “Ship parser”. Completing the parser clears that flag. Use `changes` to update selected fields, including the entire dependency list.

```sh
node src/cli.mjs --store ./data/issues.json --request '{"action":"add","title":"Ship parser","dependsOn":["I0001"]}'
node src/cli.mjs --store ./data/issues.json --request '{"action":"list","query":"ship"}'
node src/cli.mjs --store ./data/issues.json --request '{"action":"update","id":"I0001","changes":{"status":"done"}}'
node src/cli.mjs --store ./data/issues.json --request '{"action":"list","query":"ship"}'
node src/cli.mjs --store ./data/issues.json --request '{"action":"delete","id":"I0002"}'
node src/cli.mjs --store ./data/issues.json --request '{"action":"export"}'
```

To restore a snapshot, pass the export response’s `data` object as the import request’s `data`. A successful import replaces the destination and restores the snapshot’s future ID counter. The example below returns `{"ok":true,"data":{"imported":1}}`. The next add in the restored store gets `I0003`.

```sh
node src/cli.mjs --store ./restored/issues.json --request '{"action":"import","data":{"version":1,"nextId":3,"issues":[{"id":"I0001","title":"Write parser","status":"done","priority":"high","dependsOn":[]}]}}'
```

## Request and storage rules

- Add and update return the ID, trimmed title (1–120 Unicode code points), status, priority and dependency list. A new issue defaults to status `open`, priority `normal` and `dependsOn: []`.
- Status accepts `open`, `in_progress` or `done`. Priority accepts `low`, `normal` or `high`. List returns matches in ascending numeric ID order. An issue must match every supplied filter. The query is a case-insensitive title substring.
- Dependencies must form an acyclic graph. Each dependency ID must exist and appear only once per issue. List computes `blocked` from the current status of each direct dependency. Completing an issue requires all of its dependencies to be done. To reopen a prerequisite, first reopen or unlink each completed dependent.
- Delete returns `{"deleted":ID}`. Remove all incoming dependency links before deleting an issue. Import accepts forward references and validates every record, dependency and status before writing. Version 1 snapshots require all five core issue fields, trimmed titles, unique canonical IDs and a positive safe-integer `nextId` greater than every numeric ID.
- A missing file represents an empty tracker. Mutations create the parent directories, flush a complete replacement file and rename it over the store. The JSON includes the next ID, so deleting an issue never frees its ID for reuse.
- Run concurrent writers on the same host using the same CLI version. Each writer briefly holds a directory lock beside the JSON file, from reading the current snapshot through publishing its replacement. Readers can continue during a write. A later writer can reclaim an interrupted writer’s lock once its process ID is gone. If that ID has already been reassigned, a writer can time out after ten seconds with `STORE_ERROR`.
- The CLI writes one JSON response to stdout. Success exits 0 with `{"ok":true,"data":...}`. Failure exits 1 with `{"ok":false,"error":{"code":"...","message":"..."}}`. A rejected request preserves the stored data.

| Error code | When it occurs |
| --- | --- |
| `INVALID_INPUT` | Malformed request JSON, unknown action, invalid field or snapshot structure, or duplicate dependency ID |
| `NOT_FOUND` | A target or dependency ID is missing from the tracker or imported snapshot |
| `DEPENDENCY_CYCLE` | A dependency would create a cycle, including a self-reference |
| `BLOCKED` | A done issue would have an unfinished dependency |
| `REFERENCED` | Another issue still depends on the deletion target |
| `CORRUPT_STORE` | The existing store contains malformed JSON or inconsistent issue records |
| `STORE_ERROR` | A filesystem or lock operation fails |

The full contract, including dependency and snapshot rules, is in [TASK.md](TASK.md).

## Development handoff

The [feature checklist](feature-list.json) records each requirement and its functional check. Mark a feature passing after its full check succeeds. The [development log](progress.md) records session changes, process results, completion claims and any independent acceptance result.
