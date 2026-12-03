# @intloom/kernel

Kernel runs compiled `0.6` Looms on macOS and Linux. The host selects a package and submits a Run; Kernel supplies its Context, executes its entry and records what happened. The Loom decides what its business result means.

<a id="where-to-make-a-change"></a>

[Service and bindings](#service-and-bindings) · [Runs and History](#runs-and-history) · [Executions](#executions) · [Context and storage](#context-and-storage) · [Persistence and verification](#persistence-and-verification)

## Service and bindings

`await startServer(options)` returns a ready local service. One server schedules Runs for a `dataDir` (default `~/.intloom`). The host calls it in-process; there is no network listener. `await server.stop()` cancels pending package inspections and active Runs, waits for finalization and releases the directory. Reopening the same directory makes its records available again.

### npm Loom discovery

To include global installations, set `globalModulesDir` to the path reported by `npm root -g`. `server.listLooms()` lists known global candidates; `server.loadLoom()` rescans that directory without importing entry modules. `listLooms({ projectDir })` lists the project's candidates. To inspect one package:

| Selection | Source |
| --- | --- |
| `loadLoom({ name })` | A globally installed standalone Loom |
| `loadLoom({ name, projectDir })` | An enabled project Loom, following the [project dependency rules](../../docs/loom-authoring/references/runtime.md#package-discovery-and-dependencies) |
| `loadLoom({ directory })` | A standalone local build |

Each selection reads only that package and returns its binding and input description. A JSON Schema hint, when available, helps the host collect input. Packages and dependencies stay where installed. `startRun` rechecks the selected binding; a later reload does not rewrite an earlier Run's binding.

### Settings and directories

The `getGlobalSettings` / `setGlobalSettings`, `getProjectSettings` / `setProjectSettings` and `getLoomSettings` / `setLoomSettings` pairs read and replace each owner's saved settings. A project and a standalone Loom each inherit missing model settings directly from the global settings. Saving `{}` clears that owner's settings. An npm installation retains its settings across an in-place upgrade; a same-name local build has its own. `startServer({ modelOverrides: { default: { id: "openai/gpt-4o" } } })` overrides that model purpose for this server only.

A project Run uses the project root. A standalone Run uses its explicit `workDir`, then its saved Loom directory, then its own `runs/<runId>/` if automatic allocation is allowed. `requireWorkDir: true` requires a selected directory.

**Source:** `src/index.ts` defines the public surface; `src/runtime.ts` owns the service lifetime. Binding, settings and path identity live in `src/installations/`, `src/settings.ts` and `src/paths.ts`.

**Tests:** `test/npm-loom.test.mjs` distinguishes a targeted reload from a global rescan; `test/settings.test.mjs` checks scope and precedence across upgrades and restarts.

## Runs and History

### Code Runs

`startRun` rejects an invalid request, unavailable binding or missing required directory before creating a Run. An accepted request returns `{ runId }`. Kernel then runs the Loom's executable public input schema during preparation. For example, Hello can reject a blank nickname and leave a failed Run with zero EXEs.

```ts
import { startServer } from "@intloom/kernel";

const server = await startServer();
try {
  const { loom } = await server.loadLoom({ directory: "./examples/hello-loom/dist" });
  const { runId } = await server.startRun({ loom, input: { nickname: "Ada" } });
  const result = await server.waitRun(runId); // test helper
  console.log(result.execution.status, result.value);
} finally {
  await server.stop();
}
```

### Following the state of one Run

Read the snapshot and its cursor together, then subscribe from that cursor:

```ts
import { mergeRunStateUpdate } from "@intloom/kernel";

let snapshot = await server.getRunState(runId);
if (!snapshot.state.resultReady) {
  for await (const event of server.subscribeRunState(runId, { cursor: snapshot.cursor })) {
    if (event.updateState) snapshot = mergeRunStateUpdate(snapshot, event.updateState);
    if (snapshot.state.resultReady) break;
  }
}
const current = await server.getRunResult(runId);
```

Only `event.updateState` changes the snapshot. Notifications such as a tool starting or ending can carry just `event.entry`; its `historyId` identifies the same fact on replay. Reconnect from the last applied cursor. `mergeRunStateUpdate` rejects a different Run, ignores old revisions and raises `RunStateGapError` on a revision or cursor gap. Read a fresh snapshot after a gap. A subscription can span failure and explicit continuation; passing an `AbortSignal` or ending the iterator stops observation and leaves the Run alone.

### Reading history and results

| Question | Read |
| --- | --- |
| Which tasks exist? | `listRuns(options?)` pages through summaries; `getRun(runId)` reads the full record. |
| What happened during this Run? | `listHistory(runId)` returns **all** committed summaries in order. Filter locally by `exeId` or Step `attempt`. `getHistoryEntry(historyId)` reads the detail recorded at that time, including an earlier failure after successful continuation. |
| What can I deliver now? | `getRunResult(runId)` returns `not-found`, `not-ready`, or `ready` with the current `RunResult`. Continuation clears the previous current result until the next finalization. |

`RunResult.execution` is the technical conclusion. `value` is the optional business result: the direct Code return, the Agent entry's `{ data }`, or the terminal committed Workflow Step's `{ data }` / `{ error }`. `files` reports confirmed deliveries, including after failure or cancellation. `outputs` separately checks a Code entry's static declarations; finding an existing file does not establish who wrote it.

### Interruption and continuation

`cancelRun(runId, reason?)` requests cancellation; the result becomes ready after cleanup. If a scheduling host dies, reopening records the interruption. After confirming the previous processes stopped, call `finalizeInterruptedRun(runId, { processesStopped: true })` to settle from durable facts. A completed entry EXE or a committed terminal Step can supply its recorded value. An open invocation cannot supply one. An accepted cancellation is preserved.

New Code Runs save their output declaration at acceptance, including an explicitly empty declaration. Later changes to the package cannot change that check. If a legacy Code Run has neither a declaration snapshot nor a verifiable original registration, finalization leaves it interrupted and `not-ready`. Settling an independent Agent does not require its package or a new model response.

`resumeRun(runId)` retries a failed Workflow Step under the same Run ID and requires its original binding for further execution. An interrupted Workflow also needs `{ processesStopped: true }`. Only `committed` advances a Step. For example, if the host dies after Meeting Notes saves its Markdown but before the Step commits, the file receipt survives. Resuming retries that Step; Meeting Notes chooses another name if the file already exists. Earlier KV writes also remain in effect.

**Source:** `src/runs/lifecycle.ts` advances one active Run; `src/runs/finalize.ts` settles it. `src/runs/records.ts` commits each fact and its projections together; `src/runs/rebuild.ts` reconstructs them from History. `src/runs/state/` and `src/runs/history/` own the reads.

**Tests:** `test/run-state.test.mjs` exercises replay and gaps; `test/finalization.test.mjs` interrupts Runs and checks which conclusions can be recovered.

## Executions

An EXE records one invocation of a Code or Agent entry or a flat Workflow's Code or Agent Step. Workflow coordination and Step transforms create no EXEs. All model rounds and same-Loom Code tool calls belong to the invoking Agent EXE. Use `listExes({ runId })` to find invocations and `getExe(exeId)` to inspect an Agent's `toolCalls`.

An Agent uses the `default` model or, for `thinking: "low" | "medium" | "high"`, the corresponding `thinkingLow`, `thinkingMedium` or `thinkingHigh` model. An explicit incompatibility in `capabilities` (`json`, `tools`, `toolsWithJson`) records a `model-warning`; Kernel still tries the selected model. The host-side adapter uses the model credentials. Code-only Runs need no model.

Kernel reads the selected export with the SDK's `readDefinition`. Code entries, Code Steps and Agent tools all require `kind: "code"`. It invokes author callbacks as ordinary functions: a dynamic `instructions(context)` gets the final prompt and execution context with no Agent bound as `this`. A thrown error or rejected promise fails preparation before model invocation, with error type `execution`, the original cause and `details.stage` set to `agent.instructions`.

For a structured result, Kernel decodes the final reply and checks it against the Loom's `resultSchema`. Each state revision reports token subtotals with the number of Agent EXEs that reported each count. An unreported count is unknown; a reported zero counts as a report.

**Source:** `execCode` in `src/executions/call.ts` and `execAgent` in `src/executions/agent/call.ts` serve both entries and Workflow Steps. `src/executions/agent/model.ts` adapts the model; `src/executions/process/` owns the Node worker and its protocol.

**Tests:** `test/agent-tools.test.mjs` checks tool calls against their parent EXE; `test/agent-responses.test.mjs` checks which reply becomes the business result.

## Context and storage

Local Looms have the user's filesystem and command access without approval prompts. Workers receive `PATH`, Run-specific temporary-directory variables and the explicit server/Run `env`. See the [author Context reference](../../docs/loom-authoring/references/components.md#context) for the SDK signatures.

Relative `path`, `directory` and `cwd` strings resolve against the Run's working directory. The worker checks the complete file or process arguments with the SDK schema, then omits top-level optional fields set to `undefined` when constructing the JSON request. The host checks the incoming request before performing the operation. Schema failures are `validation` errors; `details.tool` names the tool and `details.issues` locates the problem, including missing or non-string paths. Filesystem failures and invalid UTF-8 process output are `execution` errors; filesystem failures retain an available OS code in `details.code`. Cancellation preserves its own category.

- **File delivery:** `context.fs.save` resolves to `undefined` on success. An existing file raises a `LoomError` with `details.code === "EEXIST"` unless the caller passes `overwrite: true`. History records each successful delivery; the Run's `files` list keeps the last write per path.
- **Business KV:** `context.storage` defaults to the current Run. `{ scope: "loom" }` shares keys across Runs of the same Loom installation; for project Runs the project is part of that identity. A missing key does not fall back to the other scope.
- **Business questions:** `context.user.ask` creates a Question. The host answers a pending item in `state.questions` with `server.submitAnswer(questionId, answer)`. If the value fails the question's schema, the reply is `pending` with the draft and issues; the host can correct it and submit again.

**Source:** `src/executions/context.ts` binds Context calls to the current EXE, `src/tools/` implements file, process and question handling, and `src/store/sqlite.ts` implements KV.

**Tests:** `test/context.test.mjs` checks conflicts, overwrites and file receipts; `test/runs.test.mjs` exercises correcting an answer in a running Loom.

## Persistence and verification

### Layout and retention

Under `dataDir`, `system.sqlite` holds Run and EXE records, History, state revisions and settings. Under `looms/<encoded-owner>/`, `store.sqlite` holds Loom-scoped KV, `storage/<runId>.sqlite` holds Run-scoped KV, and `runs/<runId>/temp/` holds scratch files. Finalization removes temporary files and retains the Run's working directory and persistent KV.

System format 11 upgrades formats 6–10 transactionally. Old bindings, EXE associations (including `chat` and `patch`), file receipts and KV retain their ownership. Business questions keep their IDs; historical authorizations are read-only. After upgrading, replace a cached snapshot that has an old numeric cursor. Previously compiled `0.6` packages can still use their original Code definitions, `context.store` and `context.storage.save` with their installed dependencies.

**Source:** `src/data.ts` owns connections; `src/persistence/` owns transactions, system schemas and migrations.

**Tests:** `test/persistence.test.mjs` checks rollback when a fact cannot be committed; `test/questions-migration.test.mjs` checks historical IDs, drafts and answers after an upgrade.

From the repository root:

- `bun run --cwd packages/kernel test` builds Kernel and runs its capability tests. The state tests also consume the shared client examples in `test/fixtures/run-state-merge.json` at the repository root.
- `bun run verify` checks the workspace, then installs and runs the npm archive consumers in `test/e2e/npm/`. These exercise the installed SDK, Compiler and Kernel together using scripted model replies. See [development and verification](../../docs/maintainers/development.md#test-scope) for archive reuse, supported Node versions and the separate live-provider checks.
