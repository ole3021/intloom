# LedgerIssue

LedgerIssue is a file-backed issue tracker for shell scripts and other programs. Each invocation reads one JSON request and exits. The store path identifies the tracker across processes.

## Setup and tests

Use Node.js 26. Run setup and tests from the project root without installing packages.

```sh
./init.sh
npm test
```

The setup script checks the runtime, package manifest and feature list. The tests run the public CLI in separate OS processes against disposable stores inside the checkout.

## CLI usage

Run `node src/cli.mjs --store FILE --request JSON`. Quote the JSON as one shell argument. The CLI prints one JSON object to stdout. Success exits 0 with `{"ok":true,"data":...}`. An error exits 1 with `{"ok":false,"error":{"code":"...","message":"..."}}`.

| Action | Request fields | Success data |
| --- | --- | --- |
| `add` | Required `title`. Optional `status`, `priority`, `dependsOn`. | The new issue with its generated ID. |
| `list` | Optional `status`, `priority`, `query`. | Matching issues in ascending numeric ID order, each with a boolean `blocked`. |
| `update` | `id` and a `changes` object containing the fields to set. | The updated issue. Omitted fields keep their values. |
| `delete` | `id` | `{"deleted":"I0001"}` for a deletion of I0001. |
| `export` | Only `action` is needed. | A snapshot containing `version`, `nextId` and `issues`. |
| `import` | A complete snapshot in `data`. | `{"imported":N}`, where N is the issue count. |

Starting with a fresh store, create two issues and find the high-priority one.

```sh
store=./data/issues.json
node src/cli.mjs --store "$store" --request '{"action":"add","title":"Write parser"}'
node src/cli.mjs --store "$store" --request '{"action":"add","title":"Test parser","priority":"high","dependsOn":["I0001"]}'
node src/cli.mjs --store "$store" --request '{"action":"list","status":"open","priority":"high","query":"PARSER"}'
```

The list request exits 0 and prints this response.

```json
{"ok":true,"data":[{"id":"I0002","title":"Test parser","status":"open","priority":"high","dependsOn":["I0001"],"blocked":true}]}
```

Titles are trimmed and must contain 1–120 Unicode code points. Status accepts `open` (default), `in_progress` and `done`. Priority accepts `low`, `normal` (default) and `high`. IDs start at `I0001` and increase with each successful add, including after a deletion. Every supplied list filter must match. A query is a literal, case-insensitive title substring.

The core issue fields are `id`, `title`, `status`, `priority` and `dependsOn`. Dependencies default to `[]`. Supply each ID once. Updating `dependsOn` replaces the entire array, so passing `[]` clears it.

The list computes `blocked` from each issue's direct dependencies. Finish the parser first, then finish and delete its tests.

```sh
node src/cli.mjs --store "$store" --request '{"action":"update","id":"I0001","changes":{"status":"done"}}'
node src/cli.mjs --store "$store" --request '{"action":"update","id":"I0002","changes":{"status":"done"}}'
node src/cli.mjs --store "$store" --request '{"action":"delete","id":"I0002"}'
```

An issue can be done only when all its dependencies are done. Completing a blocked issue or reopening a prerequisite of a done issue returns `BLOCKED`. A referenced issue can be deleted once every dependent has been deleted or updated to remove its reference. Until then, deletion returns `REFERENCED`. A dependency loop returns `DEPENDENCY_CYCLE`.

Errors exit 1. For example, repeating the delete prints the following response.

```json
{"ok":false,"error":{"code":"NOT_FOUND","message":"Issue I0002 does not exist."}}
```

## Export and import

Export returns a snapshot in the response's `data` field. Pass that snapshot as the `data` field of an import to restore the issues and their future ID counter. These commands export the tracker from the example above and restore it to a second file.

```sh
node src/cli.mjs --store "$store" --request '{"action":"export"}'
node src/cli.mjs --store ./data/restored.json --request '{"action":"import","data":{"version":1,"nextId":3,"issues":[{"id":"I0001","title":"Write parser","status":"done","priority":"normal","dependsOn":[]}]}}'
```

Import replaces the entire tracker after validating all issues and their references. References may point to issues later in the snapshot. The integer `nextId` must be positive and greater than every imported issue number, and it determines the next generated ID even when the snapshot has gaps.

## Error codes

| Code | When it occurs |
| --- | --- |
| `INVALID_INPUT` | Malformed request JSON, unknown action, invalid field, duplicate dependency or invalid snapshot shape. |
| `NOT_FOUND` | A well-formed target or dependency ID is missing. Import resolves references within the incoming snapshot. |
| `DEPENDENCY_CYCLE` | An issue refers to itself or a chain of dependencies leads back to it. |
| `BLOCKED` | The change would leave a done issue with an unfinished dependency. |
| `REFERENCED` | Another issue still depends on the issue selected for deletion. |
| `CORRUPT_STORE` | The existing file contains malformed JSON or an invalid tracker snapshot. Its bytes are preserved, including when the request is an import. |
| `STORAGE_ERROR` | A filesystem or locking operation failed. The message describes the underlying error. |

## Storage

A missing file starts empty. Mutations create parent directories and persist the version, next ID and core issue fields together as JSON. Each mutation writes and syncs a temporary file in the same directory, then renames it over the store. On POSIX the CLI also syncs the directory. Validation failures preserve the existing file and counter.

Concurrent writers coordinate through a persistent file named `.<store filename>.lock` beside the JSON. For names that exceed SQLite's path limits, writers share a shorter `.ledgerissue.lock` in the nearest directory where that name fits. With a deeply nested store this can be an ancestor directory, where the writer needs permission to open or create the lock. Node's built-in SQLite module holds the lock across the read and replacement. The operating system releases it when the writer exits. Leave lock files in place while the tracker is in use.

Snapshots pass through one command-line argument, so the operating system's argument-size limit applies to imports. Issue numbers and `nextId` use JavaScript safe integers.

## Development handoff

[TASK.md](TASK.md) contains the frozen public contract. [feature-list.json](feature-list.json) breaks it into checkable behaviors with stable IDs. At the start of a session, read [progress.md](progress.md) for the latest test result and next step. At the end, append the changes, commands, outcomes and remaining work. Set a feature's `passes` flag only after checking all its steps. Independent acceptance is recorded separately when available.

The final coding-agent assessment includes the tests run and known operating limits. [Delivery report](delivery.json)
