# LedgerIssue

LedgerIssue tracks issues and their dependencies in a local JSON file. Each CLI invocation handles one JSON request, writes one JSON response to stdout and exits. Success returns `{"ok":true,"data":...}` with exit code 0. Errors return `{"ok":false,"error":{"code":"...","message":"..."}}` with exit code 1.

## Setup and tests

Use Node.js 26 and npm. From the project root, run these commands. There are no packages to install.

```sh
./init.sh
npm test
```

`init.sh` checks the runtime, package metadata and feature-list structure. The regression suite launches the public CLI in fresh processes using disposable stores inside the workspace.

## CLI usage

From the project root, start with a new store. The test issue below depends on the parser.

```sh
node src/cli.mjs --store ./var/issues.json --request '{"action":"add","title":"Write parser"}'
node src/cli.mjs --store ./var/issues.json --request '{"action":"add","title":"Test parser","priority":"high","dependsOn":["I0001"]}'
node src/cli.mjs --store ./var/issues.json --request '{"action":"list","status":"open","priority":"high","query":"PARSER"}'
node src/cli.mjs --store ./var/issues.json --request '{"action":"update","id":"I0001","changes":{"status":"done"}}'
node src/cli.mjs --store ./var/issues.json --request '{"action":"export"}'
node src/cli.mjs --store ./var/issues.json --request '{"action":"delete","id":"I0002"}'
```

The filtered list prints this response and exits 0. Completing the parser in the next command unblocks the test issue.

```json
{"ok":true,"data":[{"id":"I0002","title":"Test parser","status":"open","priority":"high","dependsOn":["I0001"],"blocked":true}]}
```

Repeating the delete exits 1 and prints the following response.

```json
{"ok":false,"error":{"code":"NOT_FOUND","message":"Issue I0002 does not exist."}}
```

## Request reference

| Action | Request fields | Success value in `data` |
| --- | --- | --- |
| `add` | Required `title`. Optional `status`, `priority`, `dependsOn`. | The new issue with its assigned ID. |
| `list` | Optional `status`, `priority`, `query`. | An array in ascending numeric ID order. Each issue includes a boolean `blocked`. |
| `update` | Required `id` and `changes` object containing the fields to edit. | The complete updated issue. |
| `delete` | Required `id`. | `{"deleted":"I0002"}` for issue I0002. |
| `export` | Only the action is needed. | A snapshot with `version`, `nextId` and `issues`. |
| `import` | Required `data` containing a version 1 snapshot. | `{"imported":2}` for a two-issue replacement. |

Each issue stores `id`, `title`, `status`, `priority` and `dependsOn`. IDs start at `I0001` and grow beyond four digits as needed. Deleting an issue preserves the next ID. Titles are trimmed and must contain 1–120 Unicode code points. Status accepts `open` (default), `in_progress` or `done`. Priority accepts `low`, `normal` (default) or `high`. Dependencies default to `[]`.

Updates preserve omitted fields. Supply `changes.dependsOn` to replace the dependency array, or `[]` to clear it. List applies all supplied filters together. Its `query` matches a literal, case-insensitive substring of the title using Unicode simple case folding. An issue is blocked if any direct dependency has a status other than `done`.

Each dependency ID must be unique and refer to an existing issue. Cycles, including self-references, return `DEPENDENCY_CYCLE`. An issue can be marked done once all its dependencies are done. Reopening a prerequisite of a done issue returns `BLOCKED`. Reopen its done dependents first. To delete a referenced issue, first remove its incoming references or delete the issues that depend on it.

## Export and import

Use the `data` object from an export as the `data` field of an import request. The snapshot includes the next ID counter even when the highest allocated issue has been deleted. The following import replaces the destination with one completed issue. The next add to that store receives `I0008`.

```sh
node src/cli.mjs --store ./var/restored.json --request '{"action":"import","data":{"version":1,"nextId":8,"issues":[{"id":"I0003","title":"Review","status":"done","priority":"normal","dependsOn":[]}]}}'
```

Import checks the complete snapshot before replacement. Each issue must have all five core fields, including a trimmed title. Dependencies may point to issues later in the array. The imported counter must be a positive safe integer greater than every imported ID number. Once the counter reaches JavaScript's maximum safe integer (`9007199254740991`), a further add returns `INVALID_INPUT`.

## Storage

Listing a missing store returns an empty array. Mutations create parent directories, flush a temporary file and rename it over the store. On POSIX systems they also sync the directory. A companion file named `.<store filename>.lock` uses Node's built-in SQLite locking to serialize writers. Store filenames longer than 240 UTF-8 bytes share `.ledgerissue-long-names.lock` in their directory. Leave these files in place while the stores are in use. The JSON file holds all issues and the next ID.

## Errors

Read `error.code` to handle a failed request. Rejected requests and imports preserve the previous issues and counter.

| Code | Cause |
| --- | --- |
| `INVALID_INPUT` | Invalid arguments, request JSON, action, fields or snapshot structure. Includes duplicate dependency IDs. |
| `NOT_FOUND` | A correctly formatted target or dependency ID is absent. |
| `DEPENDENCY_CYCLE` | Dependencies contain a cycle, including an issue depending on itself. |
| `BLOCKED` | A proposed change or import would leave a done issue with an unfinished dependency. |
| `REFERENCED` | Another issue depends on the issue being deleted. |
| `CORRUPT_STORE` | The existing file contains invalid JSON or an invalid snapshot. The CLI preserves that file. |
| `STORE_ERROR` | A storage operation failed, for example because the store directory is unwritable. |

## Continuing development

The public contract is in [TASK.md](TASK.md). Each feature has an ID, acceptance checks and a local pass flag in [feature-list.json](feature-list.json). Run the relevant checks through the public CLI before changing a flag. Record the commands and observed results after each session in [progress.md](progress.md). The final coding agent's report is in [delivery.json](delivery.json). The harness manages Git history and independent acceptance.
