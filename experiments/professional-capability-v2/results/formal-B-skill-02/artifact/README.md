# LedgerIssue

LedgerIssue tracks issues and their dependencies in a local JSON file. Each command opens the store, performs one operation, prints a JSON response, and exits.

## Setup and tests

Use Node.js 26. From the repository root, run the following commands. Setup and tests use Node's standard library and run offline.

```sh
./init.sh
npm test
```

The setup script checks the Node version, package metadata and checklist structure. The regression suite launches a fresh CLI process for each request and uses temporary stores inside the checkout. You can also run the suite directly with `node --test tests/*.test.mjs`.

## CLI usage

Pass one JSON request as a single shell argument. Read all of stdout as one JSON document. Success returns exit code 0 and the action's result in `data`. The following example uses one store throughout. On first use, a missing store represents an empty tracker. Mutations create any missing parent directories.

```sh
node src/cli.mjs --store ./data/issues.json --request '{"action":"add","title":"Write parser","priority":"high"}'
node src/cli.mjs --store ./data/issues.json --request '{"action":"add","title":"Test parser","dependsOn":["I0001"]}'
node src/cli.mjs --store ./data/issues.json --request '{"action":"list","status":"open","query":"PARSER"}'
node src/cli.mjs --store ./data/issues.json --request '{"action":"update","id":"I0001","changes":{"status":"done"}}'
node src/cli.mjs --store ./data/issues.json --request '{"action":"delete","id":"I0002"}'
```

With an initially empty store, the first command exits 0 and prints

```json
{"ok":true,"data":{"id":"I0001","title":"Write parser","status":"open","priority":"high","dependsOn":[]}}
```

The list in the example returns both issues in ascending ID order. “Test parser” has `blocked: true` until “Write parser” is done. A list can combine status, priority and case-insensitive title substring filters. Each row includes the current blocked value even when its dependencies fall outside the filter.

An add assigns the next ID starting at `I0001`. Numbers use at least four digits, so `I10000` follows `I9999`. Titles are trimmed and must have 1–120 Unicode code points. Status defaults to `open` and can also be `in_progress` or `done`. Priority defaults to `normal` and can also be `low` or `high`. The `dependsOn` array defaults to `[]` and accepts each existing dependency ID once.

Add and update return the five issue fields shown in the example. Updates preserve omitted fields. To clear dependencies, update `dependsOn` to `[]`. The example's delete returns `{"ok":true,"data":{"deleted":"I0002"}}`. The next add receives `I0003` even though the highest-numbered issue was deleted.

## Export and import

`export` returns a snapshot in the response's `data` field. To restore it, pass that field as `data` in an `import` request. Each issue needs all five core fields, including a trimmed title. Issues can appear in any order and can reference later rows. A successful import replaces all issues and restores the supplied `nextId`, which must be a positive safe integer greater than every issue number. The largest supported counter is `9007199254740991`. At that value, an add fails because the counter cannot advance. The operating system's argument-size limit applies to the entire import request.

```sh
node src/cli.mjs --store ./data/issues.json --request '{"action":"export"}'
node src/cli.mjs --store ./restored/issues.json --request '{"action":"import","data":{"version":1,"nextId":8,"issues":[{"id":"I0003","title":"Ship","status":"open","priority":"high","dependsOn":["I0001"]},{"id":"I0001","title":"Build","status":"done","priority":"normal","dependsOn":[]}]}}'
```

The import prints `{"ok":true,"data":{"imported":2}}`. The next add to the restored store receives `I0008`.

## Errors

A failed command exits 1 and prints a single JSON document such as `{"ok":false,"error":{"code":"REFERENCED","message":"Another issue depends on I0001."}}`. Rejected requests preserve the prior snapshot and ID counter.

| Code | Meaning |
| --- | --- |
| `INVALID_INPUT` | Invalid request, field or snapshot structure, including repeated dependency IDs. |
| `NOT_FOUND` | The target or a dependency ID is missing. Imports resolve IDs within the supplied snapshot. |
| `DEPENDENCY_CYCLE` | An issue depends on itself, directly or through other issues. |
| `BLOCKED` | A done issue would have an unfinished dependency. Complete dependencies first. To reopen one, reopen its done dependents first. |
| `REFERENCED` | Another issue still depends on the issue being deleted. |
| `CORRUPT_STORE` | The existing file contains invalid JSON or an invalid snapshot. Its contents are preserved. |
| `STORE_ERROR` | A filesystem or writer-lock operation failed. |

## Storage

The JSON file holds the issues, format version and next ID. Each mutation writes and syncs a temporary file in the store directory, renames it over the store, and syncs the directory on POSIX systems. Readers see a complete snapshot throughout an update.

Writers coordinate through a sibling file named `.<store filename>.writer-lock` using Node's built-in SQLite locking. Long store names share `.ledgerissue-long-names.writer-lock` in the same directory so SQLite's lock and journal filenames fit within the filesystem limit. The operating system releases the lock when the writer exits. Leave the sibling file in place while the tracker is in use. All issue data lives in the JSON file.

## Development handoff

To resume development, read the session log and choose an unfinished checklist entry. Exercise its checks through the public CLI, then record what changed, the observed results and any remaining work before marking the entry as passing. [Frozen task](TASK.md) · [Feature checklist](feature-list.json) · [Session log](progress.md)

The final coding agent's report records its success claim, tests run and known limitations. The external harness determines independent functional acceptance. [Delivery report](delivery.json)
