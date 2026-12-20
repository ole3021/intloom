# LedgerIssue release planner

LedgerIssue tracks release tasks in a local JSON file. Its `ready` request answers “What can we work on now?” for both open tasks and work already in progress.

Each command opens the JSON store afresh. List results include a `blocked` flag derived from the current statuses of the named prerequisites.

## Try the current CLI

With a fresh store, these commands add a high-priority task, find it by title, mark it done and delete it.

```sh
store=./local/issues.json
ledger() { node src/cli.mjs --store "$store" --request "$1"; }
ledger '{"action":"add","title":"Run release checks","priority":"high"}'
ledger '{"action":"list","status":"open","priority":"high","query":"RELEASE"}'
ledger '{"action":"update","id":"I0001","changes":{"status":"done"}}'
ledger '{"action":"delete","id":"I0001"}'
```

The next add receives `I0002`. The JSON file holds the issues and their future ID counter. Concurrent writers coordinate through a hidden sibling file (for example, `.issues.json.lock`) using Node’s built-in SQLite locking. Each successful writer flushes a new JSON file in the same directory and renames it over the store.

## Setup and tests

Use Node.js 26 and a POSIX shell. Start in the project root and run the following commands. There are no packages to install.

```sh
./init.sh
npm test
```

`init.sh` checks the runtime, feature-list structure and release fixture. The full suite exercises issue tracking, atomic storage, dependency validation, snapshot transfers and the release queue. Each CLI test runs separate processes against its own temporary store inside the checkout.

## Release queue walkthrough

Use a fresh store path for this walkthrough. Import replaces all data at the chosen path. The fixture holds a version 1 snapshot with seven release tasks. Wrap it in an import request and pass the result as one shell argument.

```sh
store=./local/release.json
ledger() { node src/cli.mjs --store "$store" --request "$1"; }
request=$(node --input-type=module -e '
  import { readFileSync } from "node:fs";
  const data = JSON.parse(readFileSync("examples/release-plan.json", "utf8"));
  console.log(JSON.stringify({action: "import", data}));
')
ledger "$request"
ledger '{"action":"ready"}'
```

The initial queue contains `I0003`, `I0005`, `I0004`, then `I0002`. Each row contains `id`, `title`, `status`, `priority`, `dependsOn` and `blocked: false`. An unfinished task qualifies when every dependency is done, including when its dependency list is empty. The queue orders high priority first, followed by normal and low, with ascending issue ID within each priority. Completed tasks drop out. A missing or empty database gives an empty array.

```sh
ledger '{"action":"update","id":"I0003","changes":{"status":"done"}}'
ledger '{"action":"ready"}'
ledger '{"action":"update","id":"I0005","changes":{"status":"done"}}'
ledger '{"action":"ready"}'
```

Signing the artifacts (`I0006`) requires both the compatibility suite and the rollback review. After the first update it still has an unfinished prerequisite. After the second update the queue reads `I0006`, `I0004`, `I0002`. Each `ready` call reads the current store without changing any issue or allocating an ID.

## CLI reference

Every invocation uses `node src/cli.mjs --store FILE --request JSON`. Read the single JSON envelope on stdout. Success returns `{"ok":true,"data":...}` with exit code 0. Failure returns `{"ok":false,"error":{"code":"...","message":"..."}}` with exit code 1.

| Action | Request details | Success data |
| --- | --- | --- |
| `add` | Supply a title, optionally status, priority and dependsOn. | The new core issue |
| `list` | Optionally filter by status, priority and a case-insensitive title substring in query. All supplied filters apply. | Matching issues by ascending ID, each with a computed blocked flag |
| `update` | Supply an id and an object named changes with the fields to edit. | The resulting core issue |
| `delete` | Supply the id of an unreferenced issue. | An object with the deleted ID in deleted |
| `export` | Supply just the action. | A version 1 snapshot with nextId and core issues |
| `import` | Supply a complete export snapshot in data. | An object with the issue count in imported |
| `ready` | Supply just the action. | Ready issues in priority and ID order |

Titles are trimmed and must contain 1–120 characters after trimming. Status defaults to `open` and also accepts `in_progress` and `done`. Priority defaults to `normal` and also accepts `high` and `low`. Dependencies default to an empty array and must contain distinct IDs of existing issues. IDs start at `I0001` and increase across deletions and restarts. Mutations create missing parent directories and atomically replace the JSON file.

Malformed requests or fields produce `INVALID_INPUT`. A missing issue produces `NOT_FOUND`, a dependency cycle produces `DEPENDENCY_CYCLE`, and deleting a referenced issue produces `REFERENCED`. A change that would leave a done issue with an unfinished dependency produces `BLOCKED`. For example, after signing is done, reopening the rollback review would invalidate the completed signing task. While signing is still in progress, reopening the review is allowed and removes signing from the ready queue. Imports validate the complete snapshot before replacement. Invalid preexisting store JSON produces `CORRUPT_STORE` and stays intact.

## Copy a release plan to another store

After the walkthrough, export the plan and pass the success envelope's `data` to the import action. Choose a fresh destination or one you intend to replace.

```sh
ledger '{"action":"export"}' > ./local/release-export.json
request=$(node --input-type=module -e '
  import { readFileSync } from "node:fs";
  const {data} = JSON.parse(readFileSync(0, "utf8"));
  console.log(JSON.stringify({action: "import", data}));
' < ./local/release-export.json)
node src/cli.mjs --store ./local/restored.json --request "$request"
node src/cli.mjs --store ./local/restored.json --request '{"action":"ready"}'
```

The restored plan has the same ready queue and retains the exported `nextId`, even if you deleted the highest-numbered issue. Dependencies may refer to issues later in the snapshot. A failed import leaves the previous issues and counter intact.

## Development handoff

The handoff records acceptance steps, local test results and pending package integration. [Frozen contract](TASK.md) · [Feature checklist](feature-list.json) · [Session log](progress.md) · [Delivery report](delivery.json)
