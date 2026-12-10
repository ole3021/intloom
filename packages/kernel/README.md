# @intloom/kernel

Kernel runs compiled `0.6` Looms on macOS and Linux. The host selects a package and submits a Run; Kernel supplies its Context, executes its entry and records what happened. The Loom decides what its business result means.

<a id="where-to-make-a-change"></a>

[Service and bindings](#service-and-bindings) · [Runs and History](#runs-and-history) · [Executions](#executions) · [Context and storage](#context-and-storage) · [Persistence and verification](#persistence-and-verification)

## Service and bindings

One host schedules Runs for a `dataDir` (default `~/.intloom`). `await startServer(options)` is the embedded API and does not open a listener. Its `stop()` cancels inspections and active Runs, waits for finalization and releases the directory. Independent clients use the HTTP service:

```ts
import { acquireKernel } from "@intloom/kernel/client";

const kernel = await acquireKernel({ dataDir: "/path/to/data" });
const { loom } = await kernel.call("loadLoom", { directory: "/path/to/build" });
const { runId } = await kernel.call("startRun", { loom, input: { nickname: "Ada" } });
// A later process can use the same directory and Run ID.
const read = await kernel.call("result", { runId });
```

`acquireKernel` starts or reuses a detached local Node host. `probeKernel` only inspects an existing directory; `undefined` means stopped, while incompatible or unreachable owners produce errors. `connectKernel(port)` connects directly without directory discovery. The scheduler publishes the port with its existing ownership claim. `GET /service` returns the canonical directory, instance ID, port, Kernel package version and `protocolVersion: "0.6"`. Clients check the protocol before sending any operation. An earlier development host advertising numeric `1` is incompatible, even if its package version matches. Direct callers can POST a JSON object to `/v0.6/<operation>` with no credentials. The optional `If-Match: "<instanceId>"` precondition targets one lifetime of the service. All operations, including stop, use `127.0.0.1`.

`KernelOperations` in `@intloom/kernel/protocol` defines requests and replies. `state` and `history` distinguish `found` and `not-found`; `result` uses the existing three-way read. Malformed cursors, invalid settings scopes and a `resume` targeting an unknown Run return HTTP 400 with `error.type: "validation"`. `question` locates a recorded question by its ID and `answer` accepts the SDK submission. `GET /v0.6/events?runId=…&cursor=…` streams `RunStateEvent` as JSON in SSE `data:` frames. `client.subscribeRunState` exposes the events; `observeRun` merges state updates and refreshes the snapshot after a gap. Closing a connection does not cancel work. `stop` checks the current instance's active Runs at acceptance and requires `force: true` to cancel them.

`src/client/` owns connection, discovery and subscriptions; `src/service/` dispatches only client operations. Run execution, persistence and the internal worker protocol remain in their capability modules.

### npm Loom discovery

To include global installations, set `globalModulesDir` to the path reported by `npm root -g`. `server.listLooms()` lists known global candidates; `server.loadLoom()` rescans that directory without importing entry modules. `listLooms({ projectDir })` lists the project's candidates. To inspect one package:

| Selection | Source |
| --- | --- |
| `loadLoom({ name })` | A globally installed standalone Loom |
| `loadLoom({ name, projectDir })` | An enabled project Loom, following the [project dependency rules](../../docs/loom-authoring/references/runtime.md#package-discovery-and-dependencies) |
| `loadLoom({ directory })` | A standalone local build |

Each selection reads only that package and returns its binding, input description, `requiredModels` and `missingModels`. A JSON Schema hint, when available, helps the host collect input. The two model lists contain purpose keys, not model IDs; a package with missing settings can still be inspected. Packages and dependencies stay where installed. `startRun` rechecks the selected binding; a later reload does not rewrite an earlier Run's binding.

The HTTP `acquireLoom({ name, version? })` operation is for standalone npm runs. It reuses a loadable installation for a bare name or matching exact version. Otherwise it invokes `npm install --global` in the verified prefix, then loads the actual installation and checks the requested version. A broken link, unreadable package or unloadable definition is an error even when the caller requested another version. Installation is not rolled back on a later failure. `loadLoom`, project selection and `startRun` have no install side effects.

If another client of the same host replaces the installation during submission checks, Kernel rejects the stale submission before creating a Run. Once a Run is accepted, an acquisition that would replace its installation returns a `load` error; a matching version can still be reused. The caller can request the replacement after the Run ends. This coordination applies to installs performed by this host.

### Settings and directories

The `getGlobalSettings` / `setGlobalSettings`, `getProjectSettings` / `setProjectSettings` and `getLoomSettings` / `setLoomSettings` pairs read and replace each owner's saved settings. A project and a standalone Loom each inherit missing model settings directly from the global settings. Saving `{}` clears that owner's settings. An npm installation retains its settings across an in-place upgrade; a same-name local build has its own. `startServer({ modelOverrides: { default: { id: "openai/gpt-4o" } } })` overrides that model purpose for this server only.

Before accepting a Run, Kernel compares the Agent entry or **every Agent Step** in a Workflow with those effective settings, including branches the input may skip. An Agent without `thinking` requires `default`; an explicit `low`, `medium` or `high` requires `thinkingLow`, `thinkingMedium` or `thinkingHigh` respectively. Each purpose is counted once. A high-only Loom therefore needs only `thinkingHigh`; a Code-only Loom needs none. Kernel checks configuration here, without contacting a provider.

A project Run uses the project root. A standalone Run uses its explicit `workDir`, then its saved Loom directory, then its own `runs/<runId>/` if automatic allocation is allowed. `requireWorkDir: true` requires a selected directory.

The selection's `effectiveModels` maps configured purposes to `{ model, source }`, including model capabilities. `source` is `global`, `project`, `loom` or the embedded host's `host` override. `workDir` describes the chosen path and its source, or just `run` / `required` before a directory is known. A selection may include a one-time `workDir` for this preview. Only a new submission creates the Run and applies its current settings.

**Source:** `src/index.ts` defines the public surface; `src/runtime.ts` owns the service lifetime. Binding, settings and path identity live in `src/installations/`, `src/settings.ts` and `src/paths.ts`.

**Tests:** `test/npm-loom.test.mjs` distinguishes a targeted reload from a global rescan; `test/settings.test.mjs` checks scope and precedence across upgrades and restarts.

## Runs and History

### Code Runs

`startRun` rejects an invalid request, unavailable binding, missing model purposes or missing required directory before creating a Run. Model requirements and settings are read again even if the caller already inspected the package. A `validation` error with `details.missingModels` lists every missing purpose; configure them and submit again. An accepted request returns `{ runId }`. Kernel then runs the Loom's executable public input schema during preparation. For example, Hello can reject a blank nickname and leave a failed Run with zero EXEs.

```ts
import { startServer } from "@intloom/kernel";

const server = await startServer();
try {
  const { loom } = await server.loadLoom({ directory: "./examples/hello-loom/dist" });
  const { runId } = await server.startRun({ loom, input: { nickname: "Ada" } });
  await server.waitRun(runId); // test helper
  const read = await server.getRunOutcome(runId);
  if (read.status === "ready") console.log(read.outcome.status, read.outcome.value);
} finally {
  await server.stop();
}
```

### Following the state of one Run

Read the snapshot and its cursor together, then subscribe from that cursor:

```ts
import { mergeRunStateUpdate } from "@intloom/kernel/protocol";

let snapshot = await server.getRunState(runId);
if (snapshot.state.status.kind === "open") {
  for await (const event of server.subscribeRunState(runId, { cursor: snapshot.cursor, fileDeltas: true })) {
    if (event.updateState) snapshot = mergeRunStateUpdate(snapshot, event.updateState);
    if (snapshot.state.status.kind === "ended") break;
  }
}
const current = await server.getRunOutcome(runId);
```

Only `event.updateState` changes the snapshot. Notifications such as a tool starting or ending can carry just `event.entry`; its `historyId` identifies the same fact on replay. Reconnect from the last applied cursor. `mergeRunStateUpdate` rejects a different Run, ignores old revisions and raises `RunStateGapError` on a revision or cursor gap. Read a fresh snapshot after a gap. A subscription can span failure and explicit continuation; passing an `AbortSignal` or ending the iterator stops observation and leaves the Run alone.

With `fileDeltas: true` (`fileDeltas=1` on the events URL), a delivery can arrive as `change.file`. Remove any earlier receipt for that path and append the new one. Older revisions can still supply the complete list in `change.set.files`. `mergeRunStateUpdate` handles both forms and `observeRun` requests individual receipts automatically. Subscribers that omit the option receive the full list on each file change, including when reconnecting between deliveries.

`observeRun` retries a lost initial read and resumes a broken stream from its last applied cursor. By default it checks the known port and can rediscover a restarted host in the same data directory without starting one. A stopping endpoint (HTTP 503) or a changed instance (HTTP 412) can also trigger reconnection. A caller may supply its own `reconnect` callback; further transport failures are retried until observation reconnects or its signal is aborted. The observer never resends a write.

### Reading history and results

| Question | Read |
| --- | --- |
| Which tasks exist? | `listRuns(options?)` pages through summaries in creation order by default; `order: "desc"` reads newest first. Direction and filters must match the cursor. `status` filters `open` or `ended`; the service's `runs` operation can additionally restrict results to this instance's active Runs. |
| What happened during this Run? | `listHistory(runId)` returns **all** committed summaries in order. Filter locally by `exeId` or Step `attempt`. `getHistoryEntry(historyId)` reads the detail recorded at that time, including an earlier failure after successful continuation. |
| How did this execution end? | `getRunOutcome(runId)` returns `{ status: "not-found" }`, `{ status: "not-ready" }`, or `{ status: "ready", outcome }`. No subscription or active scheduling process is needed to reconstruct it from the record. |

Public `status` is `{ kind: "open" }` until the current finalization commits, then `{ kind: "ended", reason }`. The reason is `completed`, `failed` or `cancelled`; requesting cancellation or discovering an interrupted host leaves the Run open until it is settled. Explicit continuation reopens the same Run ID. The last finalization is still in History.

`RunOutcome` carries the Run ID, `workDir`, ended `status`, the technical `error` on failure or cancellation, and the optional public `value`. Kernel unwraps its stored Agent or terminal Step envelope exactly once. Code objects and nested business data keep their shape. `files` reports confirmed writes; `outputs` reports the separate check of declared paths. Both survive failure or cancellation. The SDK owns the [optional Loom display format](../../docs/loom-authoring/references/components.md#returning-a-result-for-people-and-programs).

`locateRunFile({ runId, path })` checks a recorded delivery on the execution host. An `available` reply includes the current resolved path to a readable regular file under that Run's working directory. Other replies distinguish `not-found` (Run), `not-recorded` (path), `outside-work-dir` and `unavailable`. Clients check again when the user requests an open; the local CLI launches the system opener in the user's session. Looking up a path never opens a viewer or changes the Outcome.

The client entry `@intloom/kernel/protocol` exports the status and Outcome schemas and types, the read response, and the state event and merge contract without starting or loading the runtime. `src/protocol/` owns these contracts; `src/runs/outcome.ts` projects them from durable facts. Existing databases need no Outcome backfill. `getRunResult`, `waitRun` and finished History entries keep the stored `RunResult` shape (`execution`, entry-specific `value`, `files`, `outputs`).

### Interruption and continuation

`cancelRun(runId, reason?)` requests cancellation; the result becomes ready after cleanup. When a scheduling host dies, the next host records the interruption. The local HTTP service automatically checks the previous Run worker and each managed command group. It settles from durable facts once all are confirmed stopped: an accepted cancellation takes priority, a completed entry EXE or committed terminal Step can supply its recorded result, and an unfinished invocation fails without a value. Recovery does not execute Loom code.

Kernel reserves each launch before spawning and then records its PID. On macOS and Linux a managed command leads a separate process group; the leader exiting is insufficient evidence that the group has stopped. The service probes remaining PIDs and group IDs without sending termination signals, and rechecks while any are present. A missing PID registration, unavailable proof on a pre-upgrade Run, or an ID whose absence cannot be confirmed leaves the interruption and `not-ready` visible. Opening a page or querying a result does not trigger recovery.

New Code Runs save their output declaration at acceptance, including an explicitly empty declaration. Later changes to the package cannot change that check. If a legacy Code Run has neither a declaration snapshot nor a verifiable original registration, finalization leaves it interrupted and `not-ready`. Settling an independent Agent does not require its package or a new model response.

Explicit `resume` retries an eligible Workflow Step under the same Run ID. For an open interruption the service rechecks stop evidence itself. Before accepting a retry, Kernel verifies the original binding, the recorded Step in the current build, the entire Workflow's model requirements and the original canonical working directory. A missing or redirected directory, missing Step or missing prerequisite leaves the state, History and Outcome untouched. Reading records or settling an already committed terminal Step needs no model. Only `committed` advances a Step. For example, if the host dies after Meeting Notes saves its Markdown but before the Step commits, the file receipt survives. Resuming retries that Step; Meeting Notes chooses another name if the file already exists. Earlier KV writes also remain in effect.

Embedded `startServer` keeps its explicit recovery contract: after independently confirming the processes stopped, its host can call `finalizeInterruptedRun(runId, { processesStopped: true })` or, for an eligible interrupted Workflow, `resumeRun(runId, { processesStopped: true })`. The HTTP protocol has no `finalize` operation or caller-supplied stop confirmation.

**Source:** `src/runs/lifecycle.ts` advances one active Run; `src/runs/finalize.ts` settles it. `src/runs/records.ts` commits each fact and its projections together; `src/runs/rebuild.ts` reconstructs them from History. `src/runs/state/` and `src/runs/history/` own the reads.

**Tests:** `test/run-state.test.mjs` exercises replay and gaps; `test/finalization.test.mjs` checks which conclusions can be recovered. `test/recovery.test.mjs` tests service takeover, including a crash between spawn and PID registration, surviving group members and pre-upgrade Runs.

## Executions

An EXE records one invocation of a Code or Agent entry or a flat Workflow's Code or Agent Step. Workflow coordination and Step transforms create no EXEs. All model rounds and same-Loom Code tool calls belong to the invoking Agent EXE. Use `listExes({ runId })` to find invocations and `getExe(exeId)` to inspect an Agent's `toolCalls`.

An Agent uses the model selected for its [declared purpose](#settings-and-directories). An explicit incompatibility in `capabilities` (`json`, `tools`, `toolsWithJson`) records a `model-warning`; Kernel still tries the selected model. The host-side adapter uses the model credentials.

Kernel reads the selected export with the SDK's `readDefinition`. Code entries, Code Steps and Agent tools all require `kind: "code"`. It invokes author callbacks as ordinary functions: a dynamic `instructions(context)` gets the final prompt and execution context with no Agent bound as `this`. A thrown error or rejected promise fails preparation before model invocation, with error type `execution`, the original cause and `details.stage` set to `agent.instructions`.

For a structured result, Kernel decodes the final reply and checks it against the Loom's `resultSchema`. Each state revision reports token subtotals with the number of Agent EXEs that reported each count. An unreported count is unknown; a reported zero counts as a report.

**Source:** `execCode` in `src/executions/call.ts` and `execAgent` in `src/executions/agent/call.ts` serve both entries and Workflow Steps. `src/executions/agent/model.ts` adapts the model; `src/executions/process/` owns the Node worker and its protocol.

**Tests:** `test/agent-tools.test.mjs` checks tool calls against their parent EXE; `test/agent-responses.test.mjs` checks which reply becomes the business result.

## Context and storage

Local Looms have the user's filesystem and command access without approval prompts. Workers receive `PATH`, Run-specific temporary-directory variables and the explicit server/Run `env`. See the [author Context reference](../../docs/loom-authoring/references/components.md#context) for the SDK signatures.

Relative `path`, `directory` and `cwd` strings resolve against the Run's working directory. The worker checks the complete file or process arguments with the SDK schema, then omits top-level optional fields set to `undefined` when constructing the JSON request. The host checks the incoming request before performing the operation. Schema failures are `validation` errors; `details.tool` names the tool and `details.issues` locates the problem, including missing or non-string paths. Filesystem failures and invalid UTF-8 process output are `execution` errors; filesystem failures retain an available OS code in `details.code`. Cancellation preserves its own category.

- **File delivery:** `context.fs.save` resolves to `undefined` on success. An existing file raises a `LoomError` with `details.code === "EEXIST"` unless the caller passes `overwrite: true`. History records each successful delivery; the Run's `files` list keeps the last write per path.
- **Business KV:** `context.storage` defaults to the current Run. `{ scope: "loom" }` shares keys across Runs of the same Loom installation; for project Runs the project is part of that identity. A missing key does not fall back to the other scope.
- **Business questions:** `context.user.ask` creates a Question. `state.questions` is the pending/deferred list; fresh snapshots also carry `recordedQuestions` including answered, skipped and cancelled entries. The host answers by `questionId`. A value that fails the question's schema returns `pending` with the draft and issues; the user can correct it under the same ID. Once accepted, the Run record, question lookup, snapshot and replayed state updates omit the old draft and its issues, including for previously stored Runs. History retains the earlier attempt; rebuilding the Run from it yields the same current question. An unavailable skip or defer returns a validation error and leaves the question unchanged.

**Source:** `src/executions/context.ts` binds Context calls to the current EXE, `src/tools/` implements file, process and question handling, and `src/store/sqlite.ts` implements KV.

**Tests:** `test/context.test.mjs` checks conflicts, overwrites and file receipts; `test/runs.test.mjs` exercises correcting an answer in a running Loom.

## Persistence and verification

### Layout and retention

Under `dataDir`, `system.sqlite` holds Run and EXE records, History, state revisions and settings. Under `looms/<encoded-owner>/`, `store.sqlite` holds Loom-scoped KV, `storage/<runId>.sqlite` holds Run-scoped KV, and `runs/<runId>/temp/` holds scratch files. Finalization removes temporary files and retains the Run's working directory and persistent KV.

System format 13 upgrades formats 6–12 transactionally. New file revisions store one receipt; existing revisions and their cursors are preserved. Runs created before format 12 have no launch tracking; an empty legacy PID list is not a stop confirmation. New and explicitly continued executions start with tracking enabled. Old bindings, EXE associations (including `chat` and `patch`), file receipts and KV retain their ownership. Business questions keep their IDs; historical authorizations are read-only. After upgrading, replace a cached snapshot that has an old numeric cursor. Previously compiled `0.6` packages can still use their original Code definitions, `context.store` and `context.storage.save` with their installed dependencies.

**Source:** `src/data.ts` owns connections; `src/persistence/` owns transactions, system schemas and migrations.

**Tests:** `test/persistence.test.mjs` checks rollback when a fact cannot be committed; `test/questions-migration.test.mjs` checks historical IDs, drafts and answers after an upgrade.

From the repository root:

- `bun run --cwd packages/kernel test` builds Kernel and runs its capability tests. The state tests also consume the shared client examples in `test/fixtures/run-state-merge.json` at the repository root.
- `bun run verify` checks the workspace, then installs and runs the npm archive consumers in `test/e2e/npm/`. These exercise the installed SDK, Compiler and Kernel together using scripted model replies. See [development and verification](../../docs/maintainers/development.md#test-scope) for archive reuse, supported Node versions and the separate live-provider checks.
