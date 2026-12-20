# LedgerIssue

LedgerIssue tracks release work in a local JSON file. Run `ready` to see which unfinished tasks someone can work on now. Use `export` to take a snapshot and `import` to restore it, including the counter for the next issue ID.

## Setup and tests

Use Node.js 26. The project uses ESM and the built-in Node test runner. Setup and tests run offline without a package install. From the project root, run these commands.

```sh
./init.sh
npm test
```

`init.sh` prints the Node version and checks the example fixture. `npm test` runs the regression suite. The CLI tests launch a separate process per request and keep their disposable stores inside the checkout.

## Track an issue

With a fresh store, these commands create I0001, find it with two filters, and mark it done.

```sh
node src/cli.mjs --store .local/work.json --request '{"action":"add","title":"Review release notes","priority":"high"}'
node src/cli.mjs --store .local/work.json --request '{"action":"list","priority":"high","query":"notes"}'
node src/cli.mjs --store .local/work.json --request '{"action":"ready"}'
node src/cli.mjs --store .local/work.json --request '{"action":"update","id":"I0001","changes":{"status":"done"}}'
```

The first mutation creates missing directories. Writers use a sibling `.lock` file to serialize changes across processes and atomically replace the JSON snapshot. Node's built-in SQLite module manages the lock. All issues and the next ID live in the JSON file. Leave the lock file in place while processes use the store.

## Release plan walkthrough

Choose a store path for the example. Import replaces the entire store, including its future ID counter. The example file contains the snapshot to put in the request's `data` field.

```sh
store=.local/release.json
request=$(node --input-type=module -e '
  import { readFileSync } from "node:fs";
  const data = JSON.parse(readFileSync("examples/release-plan.json", "utf8"));
  console.log(JSON.stringify({ action: "import", data }));
')
node src/cli.mjs --store "$store" --request "$request"
node src/cli.mjs --store "$store" --request '{"action":"ready"}'
```

The seven-task fixture has four eligible tasks at import time.

| Position | ID | Task | Priority |
| --- | --- | --- | --- |
| 1 | I0002 | Build release candidate | high |
| 2 | I0005 | Review rollback plan | high |
| 3 | I0004 | Draft release notes | normal |
| 4 | I0006 | Prepare support handoff | low |

Both open and in-progress tasks qualify when every prerequisite is done. Unfinished tasks with no prerequisites qualify immediately. Each row has the same fields as a `list` row, including `blocked: false`. The queue orders high priority first, then normal, then low. Within a priority, the lower ID comes first. Asking for the queue leaves the store and ID counter intact. A missing or empty store yields an empty queue.

```sh
node src/cli.mjs --store "$store" --request '{"action":"update","id":"I0002","changes":{"status":"done"}}'
node src/cli.mjs --store "$store" --request '{"action":"ready"}'
```

After the build completes, I0003 (“Run upgrade checks”) takes its place at the head of the queue. I0007 (“Publish release”) enters the queue once I0003, I0004 and I0005 are all done. Reopening any of those three while I0007 is open makes I0007 wait again.

## CLI reference

Pass one JSON object per invocation of `node src/cli.mjs --store FILE --request JSON`. Parse the whole of stdout as JSON. Success exits with status 0 and returns `{"ok":true,"data":VALUE}`. Failure exits with status 1 and returns `{"ok":false,"error":{"code":"...","message":"..."}}`.

| Action | Request fields | Success data |
| --- | --- | --- |
| `add` | `title`, optional `status`, `priority`, `dependsOn` | New issue with allocated ID |
| `update` | `id`, `changes` object with fields to edit | Updated issue |
| `delete` | `id` | `{"deleted":"I0001"}` for deletion of I0001 |
| `list` | Optional `status`, `priority`, `query` | Issues in ascending ID order, each with computed `blocked` |
| `ready` | Action alone | Eligible issues ordered by priority and ID |
| `export` | Action alone | Version 1 snapshot with `nextId` and core issues |
| `import` | `data` containing a complete export | `{"imported":7}` for a seven-issue snapshot |

Each issue has five stored fields.

| Field | Accepted values |
| --- | --- |
| `id` | Assigned on add, starting at `I0001`. Deletion preserves the counter. |
| `title` | A string of 1–120 Unicode code points after trimming. |
| `status` | `open` (default), `in_progress`, or `done`. |
| `priority` | `low`, `normal` (default), or `high`. |
| `dependsOn` | An array of distinct existing issue IDs. Defaults to `[]`. |

List filters apply together, and `query` matches a case-insensitive substring of the title. An update preserves omitted fields. Supplying `dependsOn` replaces the dependency array, so use `[]` to clear it. Dependencies must form an acyclic graph. A done issue requires all of its dependencies to stay done. Remove references to an issue before deleting it.

To restore a CLI export, pass its `data` object as the `data` field of an import request. The snapshot must contain `version: 1`, a positive integer `nextId` greater than every issue number, and an `issues` array with all five core fields on each record. Records may refer to issues later in the array. A failed validation preserves the previous snapshot.

| Error code | Cause |
| --- | --- |
| `INVALID_INPUT` | Malformed request or snapshot, invalid field, or duplicate dependency |
| `NOT_FOUND` | Missing target issue or prerequisite |
| `DEPENDENCY_CYCLE` | An issue would depend on itself, directly or indirectly |
| `BLOCKED` | A done issue would have an unfinished prerequisite |
| `REFERENCED` | Another issue depends on the issue being deleted |
| `CORRUPT_STORE` | The snapshot contains invalid UTF-8, malformed JSON, or invalid ledger data |
| `IO_ERROR` | An underlying operation such as opening a file or acquiring the writer lock failed |

The public contract is in [TASK.md](TASK.md). For development across sessions, check the acceptance steps in [feature-list.json](feature-list.json) and the latest results and next steps in [progress.md](progress.md).
