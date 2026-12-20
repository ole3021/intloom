# LedgerIssue

LedgerIssue is a local issue tracker designed for shell scripts and other programs. Each invocation handles one JSON request against a file you choose. Issues can depend on other issues. Export and import move a tracker between files, including its next issue ID.

## Setup and checks

Use Node.js 26. The project uses ES modules and the built-in Node test runner. Setup requires no dependency installation. From the project root, run

```sh
./init.sh
npm test
```

`./init.sh` checks the Node version and the structure of the feature list. `npm test` runs the regression suite offline. Each CLI test uses its own temporary directory inside the project and invokes a fresh Node process for every request.

## CLI usage

The public command is `node src/cli.mjs --store FILE --request JSON`. Quote the path and request for the shell. Each invocation writes one JSON object to stdout. Success exits 0 with `{"ok":true,"data":VALUE}`. Failure exits 1 with `{"ok":false,"error":{"code":"...","message":"..."}}`. For imports, the complete request must fit in a single operating-system command-line argument.

These examples use a fresh store under the current directory.

```sh
store=./demo/issues.json
node src/cli.mjs --store "$store" --request '{"action":"add","title":"Write parser","priority":"high"}'
node src/cli.mjs --store "$store" --request '{"action":"add","title":"Test parser","dependsOn":["I0001"]}'
node src/cli.mjs --store "$store" --request '{"action":"list","status":"open","priority":"normal","query":"test"}'
node src/cli.mjs --store "$store" --request '{"action":"update","id":"I0001","changes":{"status":"done"}}'
node src/cli.mjs --store "$store" --request '{"action":"list","query":"test"}'
node src/cli.mjs --store "$store" --request '{"action":"delete","id":"I0002"}'
node src/cli.mjs --store "$store" --request '{"action":"export"}'
```

On a fresh store the first command should exit 0 and print

```json
{"ok":true,"data":{"id":"I0001","title":"Write parser","status":"open","priority":"high","dependsOn":[]}}
```

The first list shows "Test parser" with `blocked` set to `true`. Completing "Write parser" changes that value to `false`. After deletion, the export retains `nextId` 3. To restore this export to a second file, pass the value of its `data` field in an import request.

```sh
node src/cli.mjs --store ./demo/restored.json --request '{"action":"import","data":{"version":1,"nextId":3,"issues":[{"id":"I0001","title":"Write parser","status":"done","priority":"high","dependsOn":[]}]}}'
```

A missing store represents an empty tracker. A mutation creates missing parent directories and atomically replaces the store with its new JSON state. IDs start at `I0001`, expand to `I10000` after `I9999` and continue increasing after deletion. Writers use Node's built-in SQLite module to lock a sibling file named `<store>.lock` while reading and replacing the JSON. Reserve that filename for the lock and leave it in place while using the tracker. All issue data and the next ID are in the JSON file.

| Action | Request and result |
| --- | --- |
| `add` | Supply a title of 1–120 Unicode code points after trimming. Status defaults to `open`, priority to `normal` and dependencies to `[]`. Returns the new issue. |
| `list` | Filter by any combination of `status`, `priority` and case-insensitive title substring `query`. Punctuation in the query matches literally. Returns matching issues in ascending numeric ID order with `blocked` set to true if any dependency is open or in progress. |
| `update` | Supply `id` and a `changes` object with the fields to edit. Returns the updated issue. Valid statuses are `open`, `in_progress` and `done`. Valid priorities are `low`, `normal` and `high`. |
| `delete` | Supply the `id` of an issue with no dependents. Returns `{"deleted":ID}`. |
| `export` | Returns a version-1 snapshot with `nextId` and the core fields of every issue. |
| `import` | Supply a snapshot as `data`. All five core fields are required for each issue. IDs must be unique and `nextId` must be a positive safe integer greater than every issue number. A successful import replaces the entire store, restores the supplied counter and returns `{"imported":N}`. |

Each `dependsOn` entry must name a distinct existing issue. An import can place a prerequisite anywhere in its issue array. An issue can move to `done` only when every dependency is done. To reopen a completed prerequisite, first reopen or unlink its completed dependents.

Scripts can branch on the error code. Rejected requests preserve the existing store, including its next ID.

| Code | Meaning |
| --- | --- |
| `INVALID_INPUT` | Malformed request JSON, unknown action or invalid field. Duplicate dependency IDs also use this code. |
| `NOT_FOUND` | The target issue or a referenced dependency is missing. |
| `DEPENDENCY_CYCLE` | A dependency would create a cycle, including a self-reference. |
| `BLOCKED` | The change would leave a done issue with an unfinished dependency. |
| `REFERENCED` | Another issue depends on the issue being deleted. |
| `CORRUPT_STORE` | Existing store data has invalid JSON, encoding or structure. |
| `STORE_ERROR` | A filesystem or writer-lock operation failed. See the error message for details. |

## Development handoff

The repository records the contract, the feature checklist, the checks performed in each session and the coding agent's delivery report. Run checks through the public command before recording a feature as passing. [Contract](TASK.md) · [Feature checklist](feature-list.json) · [Session evidence](progress.md) · [Delivery report](delivery.json)
