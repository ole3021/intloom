# LedgerIssue

LedgerIssue tracks release tasks and their prerequisites in a local JSON file. Each command starts a new Node.js process with a path to the store and a single JSON request.

## Getting started

Use Node.js 26. The project uses ES modules and Node's built-in test runner. No package installation or network connection is required.

```sh
./init.sh
```

The script checks the Node version and runs the regression suite from the project directory. Use `npm test` to run the suite directly. Tests create and clean up their own stores in the workspace.

These commands create and find a release task in a fresh store.

```sh
node src/cli.mjs --store ./work/issues.json --request '{"action":"add","title":"Write release notes","priority":"high"}'
node src/cli.mjs --store ./work/issues.json --request '{"action":"list","priority":"high","query":"notes"}'
```

Each mutation writes and syncs a temporary JSON file in the store directory, then renames it over the store. Concurrent writers coordinate through a sibling `FILE.lock` using Node's built-in SQLite module. The JSON file contains all tracker data.

## Try the release plan

Run these commands from the project root. Use a fresh store path for this example because `import` replaces the entire store. The example file holds the versioned snapshot that goes in the request's `data` field.

```sh
store=./work/release.json
plan=$(node --input-type=module -e '
  import { readFileSync } from "node:fs";
  const data = JSON.parse(readFileSync("examples/release-plan.json", "utf8"));
  process.stdout.write(JSON.stringify({ action: "import", data }));
')
node src/cli.mjs --store "$store" --request "$plan"
node src/cli.mjs --store "$store" --request '{"action":"ready"}'
```

The expected import response is `{"ok":true,"data":{"imported":7}}`. The ready queue includes open and in-progress tasks whose prerequisites are all done, including tasks with no prerequisites. Completed tasks leave the queue. Each returned row has the same fields as a list row, with `blocked:false`. Reading the queue preserves the store and its next ID.

The example queue starts with these tasks, in order.

| ID | Task | Priority |
| --- | --- | --- |
| I0002 | Run packaging checks | high |
| I0006 | Verify rollback procedure | high |
| I0003 | Build candidate artifacts | normal |
| I0001 | Draft release notes | low |

High priority comes first, followed by normal and low. IDs ascend within each priority. Signing the artifacts requires both packaging checks and the candidate build to finish.

```sh
node src/cli.mjs --store "$store" --request '{"action":"update","id":"I0002","changes":{"status":"done"}}'
node src/cli.mjs --store "$store" --request '{"action":"update","id":"I0003","changes":{"status":"done"}}'
node src/cli.mjs --store "$store" --request '{"action":"ready"}'
```

The next queue contains I0005 (sign release artifacts), I0006 and I0001. Each query reads the state saved by previous commands. If packaging checks reopen while signing is unfinished, signing drops out of the queue until the checks finish again. Once every task is done, the queue is empty.

## CLI reference

```sh
node src/cli.mjs --store FILE --request JSON
```

Quote the JSON as one shell argument. A successful command prints a single `{"ok":true,"data":...}` object to stdout and exits with status 0. A failed command prints `{"ok":false,"error":{"code":"...","message":"..."}}` and exits with status 1.

| Request example | Expected result |
| --- | --- |
| `{"action":"add","title":"Write release notes","priority":"high","dependsOn":[]}` | The created issue with its allocated ID. |
| `{"action":"list","status":"open","priority":"high","query":"notes"}` | Matching issues in ascending ID order, each with a computed `blocked` boolean. Filters combine, query matches a case-insensitive title substring, and omitted filters match all values. |
| `{"action":"update","id":"I0001","changes":{"title":"Publish notes","status":"in_progress","priority":"normal","dependsOn":[]}}` | The issue after applying the changes. |
| `{"action":"delete","id":"I0001"}` | `{"deleted":"I0001"}` when no issue references the target. |
| `{"action":"export"}` | A snapshot with `version:1`, the future allocation counter `nextId` and the core issues. |
| `{"action":"import","data":{"version":1,"nextId":1,"issues":[]}}` | Replaces the database with an empty snapshot and returns `{"imported":0}`. |
| `{"action":"ready"}` | The ordered queue described above. Missing and empty stores yield `[]`. |

| Issue field | Accepted values |
| --- | --- |
| `id` | Assigned on add. IDs start at `I0001` and increase across deletions. |
| `title` | A string of 1–120 Unicode code points after trimming. |
| `status` | `open` (default), `in_progress` or `done`. |
| `priority` | `low`, `normal` (default) or `high`. |
| `dependsOn` | An array of distinct existing issue IDs. Defaults to `[]`. |

Send only the fields you want to change inside `update.changes`. Use `"dependsOn":[]` to clear prerequisites. A missing store starts empty. The first successful mutation creates the JSON file and any missing parent directories.

| Error code | Cause |
| --- | --- |
| `INVALID_INPUT` | Malformed request JSON, unknown action, invalid field or import shape, or duplicate dependency IDs. |
| `NOT_FOUND` | A target or referenced issue is missing. |
| `DEPENDENCY_CYCLE` | An issue depends on itself or a dependency path leads back to it. |
| `BLOCKED` | The change would leave a done issue with an unfinished dependency. This also covers reopening a prerequisite of a done issue. |
| `REFERENCED` | Another issue depends on the deletion target. |
| `CORRUPT_STORE` | The existing file contains invalid UTF-8, malformed JSON or an invalid tracker snapshot. Its original bytes are preserved. |
| `STORE_IO` | A storage operation failed, for example because the store directory is unwritable. |

To restore an export, pass its `data` object as the import request's `data` field. Prerequisites can appear anywhere in the snapshot. Every issue ID must be unique and its number must be less than `nextId`. Import checks references, cycles and the status of completed tasks' prerequisites before replacing any data. The next add uses the restored counter. Failed requests preserve the previous store.

## Continuing development

Read the frozen specification, then use the feature checks and session log to select and verify the next change. [Task contract](TASK.md) · [Feature checklist](feature-list.json) · [Session log](progress.md)
