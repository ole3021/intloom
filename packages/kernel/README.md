# @intloom/kernel

Kernel runs compiled `0.6` and `0.7` Looms on macOS and Linux. The host selects a package and submits a Run. Kernel supplies its Context, executes its entry and records what happened. The Loom owns its business result and shared data compatibility.

<a id="where-to-make-a-change"></a>

[Service and bindings](#service-and-bindings) · [Runs and History](#runs-and-history) · [Executions](#executions) · [Context and storage](#context-and-storage) · [Persistence and verification](#persistence-and-verification)

## Service and bindings

One host schedules Runs for each `dataDir` (default `~/.intloom`). `openKernel(options)` opens the embedded host. Its `call` and `subscribeRunState` use the same operations as the HTTP client. The owner calls `close()` to cancel work, finish cleanup and release the directory. `@intloom/kernel/diagnostics` exposes the lower-level `startServer`, `KernelServer` and record types used for maintenance, tests and recovery.

Independent processes share one local service.

```ts
import { acquireKernel } from "@intloom/kernel/client";

const kernel = await acquireKernel({ dataDir: "/path/to/data" });
const { loom } = await kernel.call("loadLoom", { directory: "/path/to/build" });
const { runId } = await kernel.call("startRun", { loom, input: { nickname: "Ada" } });
// A later process can use the same directory and Run ID.
const read = await kernel.call("result", { runId });
```

`acquireKernel` starts or reuses a detached local Node host. `probeKernel` only inspects an existing directory; `undefined` means stopped, while incompatible or unreachable owners produce errors. `connectKernel(port)` connects directly without directory discovery. The SQLite `runtime_owner` claim determines which host can schedule Runs.

After claiming the directory, an HTTP host publishes `runtime.json` by renaming a private file containing only `instanceId`, `pid` and `port`. It removes its own hint before releasing the claim. Clients verify the live endpoint against the instance ID and canonical data directory. A healthy service can be discovered without opening SQLite. A missing, stale or unusable hint falls back to a read-only claim lookup, including for embedded hosts and earlier services.

If a live endpoint times out, discovery refreshes the hint and tries the readiness GET up to three times in total. Each GET has a three-second deadline. A persistent timeout surfaces as a connection error. This keeps a slow host from driving clients back to the same locked database.

The SQLite fallback retries only a busy read, closing the connection between attempts. The wait budget is 2.5 seconds. Exhaustion raises a `LoomError` with `details.stage` set to `discovery` and `details.sqliteCode` set to `SQLITE_BUSY`. Clients never treat a busy database as permission to start a host or replay an operation. The diagnostic records `waitedMs` and `attempts`. Busy failures during HTTP host startup, service requests and Loom KV access use `startup`, `operation` and `store` respectively. These record total phase time in `elapsedMs` and a single attempt. The retry policy applies only to discovery. `probeKernel`, `acquireKernel` and `connectKernel` accept an optional `AbortSignal` as their second argument for discovery and readiness checks. See `test/discovery.test.mjs` for lock, cancellation and stale endpoint coverage.

`GET /service` returns the canonical directory, instance ID, port, Kernel package version, `protocolVersion: "0.16"` and `controlVersion: 1`. `discoverKernel` reads the endpoint across versions. `probeKernel` and `connectKernel` require matching business protocols. Direct callers POST JSON objects to `/v0.16/<operation>` on `127.0.0.1` without credentials. The optional `If-Match: "<instanceId>"` precondition targets one lifetime of the service.

`KernelOperations` in `@intloom/kernel/protocol` defines request and reply types. `src/operations.ts` implements them once for both entry points. `src/service/http.ts` binds HTTP and SSE to the host. `src/client/` handles discovery, instance checks, calls and reconnection. `src/protocol/` validates incoming replies and events without opening a database or importing the scheduler.

An ordinary `stop` returns `confirmation-required` immediately if a Run is being admitted, executed or finalized. A forced stop closes admission and cancels active work. During shutdown `GET /service` reports `accepting: false`. Already connected clients can check state and request shutdown again until the listener closes. A stale instance precondition fails with HTTP 412. Disconnecting never cancels a Run.

### Switching the local service

Use `planKernelUpgrade` on the discovered endpoint to inspect version changes and affected Runs. `src/client/control.ts` uses `/control/v1/` for `impact`, `upgrade` and `stop`. The bridge to `0.6.x` on `0.13` uses only `runs` and `stop`. That host cannot pause. Wait for active Runs to finish or explicitly approve their termination.

`acquireKernel` reuses the current build, a compatible newer host or, with `readOnly: true`, a compatible active service. A risky change requires `confirmUpgrade(plan)` to return `true` or `"wait"`. Declining or omitting confirmation raises `KernelUpgradeRequiredError`. Review `plan.busy` and every affected Run's `action`, `step` and `needsEnvironment`. New work outside the approval can cause `upgrade-plan-changed`. Wait for busy operations to finish.

`src/client/runtime.ts` verifies the Kernel package (`buildId`) and its resolved graph (`runtimeId`). The candidate loads from a private copy and reports readiness over IPC. The current host stops admission, records the handoff, pauses eligible Workflows and terminates standalone invocations before releasing ownership. Only then does the candidate open SQLite. `src/runs/upgrade.ts` continues eligible Runs paused for that `upgradeId`. Check `info.upgrade.resumed` and `info.upgrade.paused`. User pauses and dedicated question waits survive the switch.

If activation fails, the client can restart a verified previous runtime when the database still permits it. `upgrade-rolled-back` reports a successful restart. For an incomplete handoff retry with the target client. A stored newer release blocks automatic downgrade. A previous runtime cannot undo an incompatible database migration. Back up the data directory before a version change.

### Verified builds

Each Loom needs a Compiler-generated `loom.json`. Declaration `0.6` uses `artifact.formatVersion: 1`; `0.7` uses `artifact.formatVersion: 2` for `entry` or `artifact.formatVersion: 3` for `entries`. Historical reads do not require a loadable package.

- `src/installations/compiled.ts` checks the manifest identity. `buildId` covers the canonical manifest and the ordered hashes of delivered files. A preview reads the stored input hint, permissions, required model purposes and Step routes. A custom schema can have no JSON Schema hint.
- `src/installations/snapshot.ts` resolves the installed dependency graph, including optional and peer dependencies, and verifies the inventory. `installationId` additionally covers dependency contents, graph edges and executable modes. `artifacts.ts` stages a private copy under `builds/<installationId>` and switches only after verification. Subsequent selections reuse that copy while the source and dependency file metadata match. Unsupported links inside a dependency are rejected. This is a local execution boundary, not a sandbox or an authenticity signature.
- `src/installations/binding.ts` rechecks the selected logical source, build and installation. Changing code or dependencies requires a fresh selection even if the version is unchanged. Settings and Loom KV follow the logical source. Earlier Runs retain their original copies for recovery. Disk use grows with distinct installed graphs. There is no automatic collection of retained builds.
- No business module runs during preview or admission. The single execution process imports the pinned entry and checks its actual description against the build before invoking an author function, schema transformation or model.

### npm Loom discovery

`server.listLooms()` lists managed defaults and global candidates. Set `globalModulesDir` to the path reported by `npm root -g` to select a global source. The diagnostic `server.refreshLooms()` rescans it without importing entry modules. `listLooms({ projectDir })` lists project candidates.

`project` accepts `{ action, projectDir }` for `init` and `status`, plus `name` for `remove`. In `src/installations/project.ts` initialization creates `intloom.json` only at the selected root. For `add`, pass a `name` with optional `range`, or an absolute `directory` for a project build. Either form accepts `confirm` and returns `confirmation-required` for unreviewed existing paths. See [project configuration](../../docs/reference/intloom-json.md) and `test/project.test.mjs`.

An explicit directory becomes a relative `file:` source. `src/installations/npm.ts` checks the build identity, project usage and dependency version constraints. `project-file` shares the Store with npm sources for the same real root and package name. A failed file lookup stops selection. A name alone rechecks the saved source. An explicit range selects npm, preferring a local installation to a global one. With neither present, a service using the npm global root can run `npm install -g` with lifecycle scripts disabled.

| Selection | Source |
| --- | --- |
| `loadLoom({ name })` | A managed default, falling back to a global standalone package |
| `loadLoom({ name, version })` | An existing installation at that exact version |
| `loadLoom({ name, projectDir })` | An enabled project Loom, following the [project dependency rules](../../docs/loom-authoring/references/runtime.md#package-discovery-and-dependencies) |
| `loadLoom({ directory })` | A standalone local build |
| `loadLoom({ directory, inspectOnly: true })` | Also accepts a project build for static inspection. No project settings or Store are loaded for that build |

For a runnable binding, the preview includes settings, model availability and work directory choice. Missing configuration appears in `missingModels`. A build with several entries returns `entries` without a top-level `input`, `entryId` or `entryKind` until callers choose one. Pass `entryId` to `loadLoom` or `acquireLoom` and again with `loom` in `startRun`. A sole entry is selected automatically. A missing or unknown selection on submission returns the available IDs before creating a Run.

`src/installations/acquire.ts` serializes managed installations and migrations. `acquireLoom({name, version?})` reuses an installed version. A bare name without a default first tries to import an existing global package. Otherwise npm installs into a staging directory with `--ignore-scripts`. An exact request keeps the current default, even if there is none. `installLoom` sets the first default and accepts `fromGlobal: true`. Kernel verifies the package and its dependencies before registration. Global files stay in place.

Use `listInstallations({ name? })` for managed versions and `useLoom({ name, version })` to change the default. `removeLoom` preserves shared data and retained Run builds. `upgradeLoom({ name })` checks npm's `latest` tag, activates a newer or compatible replacement and returns `name`, `previousVersion`, `version` and `status` (`upgraded` or `current`). None of these operations submits a Run.

`src/installations/npm.ts` recognizes older global packages by a root `loom.yaml` when `package.json` lacks the `loom` field. An explicit lookup can also diagnose a matching package without either marker. Both report `details.reason: "incompatible-loom"`. Managed installation permission errors carry `details.reason: "npm-permission"`. `src/installations/catalog.ts` records the default and the imported origin. `source: "managed"` retains that origin's settings and Store identity across npm prefix changes. Historical `installed` bindings keep their own identity.

### Settings and directories

`getSettings` reads one owner's saved settings. `setSettings` replaces them and `{}` clears them. The embedded equivalents are `getGlobalSettings` / `setGlobalSettings`, `getProjectSettings` / `setProjectSettings` and `getLoomSettings` / `setLoomSettings`. Use `setModel` to change just one purpose or pass `model: null` to clear that choice. A project and a standalone Loom each inherit missing purposes directly from global settings. Each override replaces the entire reference, including its options. An embedded host's `modelOverrides` take precedence for that process only.

An Agent's `modelPurpose` selects `default` (also used when omitted), `reasoning` or `coding`. Each purpose needs its own choice. A `ModelRef` contains a template `type`, stable `instance`, exact `model` ID and optional `options.reasoningEffort`. Omit effort to accept a supported author suggestion, use a string to request a fixed level, or set the effort field to `null` to leave it up to the service. A literal `"none"` requests a model level. Legacy `{ id, capabilities? }` choices retain their host adapter and environment contract.

`getSettings` and `setSettings` use a flat purpose map. Global and standalone files use `schemaVersion: 1` with the map under `models`. Standalone files may also save `workDir`. Managed versions share settings. A local build with the same name has separate settings. Project settings require an existing `intloom.json`. Project `models` can reference local `providers`; the Provider worker reads `apiKeyEnv` from the root `.env`. Inherited global purposes retain their global connection. An absent global or standalone settings file or missing project model map falls back to that owner's legacy SQLite row until an explicit save retires it.

The SDK and `setModel` offer these three purposes. The reader also accepts older builds and settings. For a recorded `reasoning_low`, `reasoning_medium` or `reasoning_high`, `selectPurpose` checks its original binding, including the corresponding `thinkingLow`, `thinkingMedium` or `thinkingHigh` alias. Only an absent binding falls back to `reasoning`. An invalid binding stays visible. New Agents never infer their choice or effort from old bindings.

Preview checks local configuration and any in-memory account list for the current login without making a network request. Before starting or executing a continuation, Kernel checks each required model purpose once across all entries and conditional Agent Steps, even for a Code selection. For those Provider references it also checks authorization status and subscription account visibility. A shared catalog cannot establish account access. A broken reference blocks Runs requiring it without switching models. Only the selected entry contributes to the effort plan and executes.

A project Run uses the project root. A standalone Run uses its explicit `workDir`, then its saved Loom directory, then its own `runs/<runId>/` if automatic allocation is allowed. `requireWorkDir: true` requires a selected directory. Preview shows the saved path even if it has moved, so a client can replace or clear it. Admission validates the selected directory and rejects an unavailable path without falling back to automatic allocation.

The selection's `effectiveModels` maps configured purposes to `{ model, source, issue? }`, where an issue describes a local resolution failure. `source` is `global`, `project`, `loom` or the embedded host's `host` override. `workDir` describes the chosen path and its source, or just `run` / `required` before a directory is known. A selection may include a one-time `workDir` for this preview. Only a new submission creates the Run and applies its current settings.

### Reasoning effort

`loadLoom` and `acquireLoom` accept a temporary `reasoningEffort` selection and return an `effortPlan` for Agent positions. Pass the same selection to `startRun` alongside the binding and business input. A preview never saves choices. For example, the following selection requests low effort for all Agents except the final check in Meeting Notes.

```ts
const reasoningEffort = {
  all: { mode: "fixed", value: "low" },
  steps: { recheck: { mode: "fixed", value: "high" } }
} as const
const preview = await kernel.call("loadLoom", { directory, reasoningEffort })
const { runId } = await kernel.call("startRun", {
  loom: preview.loom,
  input: { prompt: "Alex will deliver the report on Friday." },
  reasoningEffort
})
```

1. The binding selects an account and model. `src/runs/effort.ts` applies the first applicable choice at each position, in order of Step override, whole Run override, saved selection, Step suggestion, Agent suggestion and service default.
2. The `author` mode skips any remaining user choices. The `service_default` mode omits the parameter. The `fixed` mode uses an exact model level. Only the final level is checked at admission. An override can replace a stale saved level but cannot bypass authorization, availability or disabled models.
3. Unknown or incompatible suggestions produce a warning and omit the parameter. A known incompatible explicit choice blocks admission. An explicit choice with unknown levels is attempted with a warning. Legacy host adapters cannot accept an explicit level. Code positions and unknown Step names are invalid targets.
4. `effortPlan` records the suggestion, saved setting, temporary choice, effective selection, available levels and any warning or issue. Each `agent-receipt` for a Provider records the execution decision in `effort` and the actual request options in `modelRef`. Usage remains a separate observation. Older artifacts without position metadata support whole Run choices and require a rebuild for Step overrides.
5. `previewResume` uses the pinned Workflow build. On both preview and `resume`, omit `reasoningEffort` to retain this Run's choices, pass a new selection to replace the entire set, or pass `null` to clear it. A successful continuation records the accepted choice, rechecks the current settings and keeps prior receipts. Changes to Settings or answers to questions do not change an active attempt.

See `test/effort.test.mjs` for loopback requests, history reconstruction, a restart without the original package and compatibility with older artifacts.

### Providers

**Providers** use bundled templates and model descriptions from `src/providers/provider-catalog.json`. `providerCatalog` returns form rules. `listProviders` returns connections, authorization status, candidates and enabled models. Pass `refresh: true` to load subscription account models. `saveProvider` creates or replaces a connection. `removeProvider` only deletes its configuration. Updates and removals can supply `previous` for conflict detection. Omit `models` to follow the source, or specify exactly the enabled IDs. The mutually exclusive `modelHints` only enriches existing IDs. Private gateways use `models` to supply IDs.

`catalogSource` is `shared`, `manual` or `account`. Only account connections report `catalogStatus`. A fresh session starts as `not_loaded`. A successful refresh replaces the whole visible set, including an empty result (`synced`). An error leaves the last result marked `stale` or reports `error` if no result exists. Refreshes never edit user files or the shared catalog. The Kernel keeps this list in memory per instance and login. Run admission refreshes once per required account instance and fails if that check fails.

For account models, the service controls visibility and any capabilities, limits and parameter choices it reports. The instance can narrow the enabled list, supply a display name and fill missing fields. Shared descriptions supply any remaining defaults. `src/providers/openai/` owns OpenAI authorization, account discovery and protocol-specific behavior. The common store consumes `Model` and `ModelRef` from `src/providers/contracts.ts`.

OpenAI subscription discovery preserves the order of visible models. It maps `context_window` to `limits.contextWindowTokens` and omits `max_context_window`, which describes an optional larger window. The ordered `supported_reasoning_levels` supply `parameters.reasoningEffort.choices`. An empty list permits no explicit level. A missing list leaves support unknown unless an instance or catalog supplies it. Only a listed `default_reasoning_level` becomes catalog metadata. Omitting effort leaves the actual choice to the service. Subscription templates can supplement verified tool and JSON capabilities independently of API key templates.

Call `authorizeProvider` from `@intloom/kernel/client` for local login or logout. A Provider child process handles the API key or browser sign-in, checks the authorized destination and uses system credential storage. Credentials stay outside the HTTP settings operations. Sign out before removing a connection to clear authorization. Use a trusted local environment. Process separation cannot protect against malicious code running as the same user. See `test/provider-settings.test.mjs` and `test/provider-runtime.test.mjs`.

**Tests** in `test/inspection.test.mjs` count worker launches, replace dependencies, damage a pinned build and resume after the original disappears. `test/npm-loom.test.mjs` covers global and project selection. `test/admission.test.mjs` covers input snapshots, rollback and durable receipts.

## Runs and History

### Code Runs

`startRun` takes a snapshot of finite JSON input before asynchronous preparation. `src/runs/admission.ts` verifies the binding, model purposes and work directory outside SQLite. `src/runs/records.ts` commits the request receipt, creation fact, initial projection and any shared work directory notice together. Execution and business input parsing follow acceptance. For example, an invalid nickname can produce a failed Run with zero EXEs.

```ts
import { randomUUID } from "node:crypto";
import { openKernel } from "@intloom/kernel";

const kernel = await openKernel({ dataDir: "/path/to/data" });
try {
  const { loom } = await kernel.call("loadLoom", { directory: "/path/to/build" });
  const requestId = randomUUID();
  const { runId } = await kernel.call("startRun", { requestId, loom, input: { nickname: "Ada" } });
  const read = await kernel.call("state", { runId });
  if (read.status === "found" && read.snapshot.state.status.kind === "open") {
    for await (const event of kernel.subscribeRunState(runId, { cursor: read.snapshot.cursor })) {
      if (event.updateState?.change.set.status?.kind === "ended") break;
    }
  }
  console.log(await kernel.call("result", { runId }));
} finally {
  await kernel.close();
}
```

A client that needs recovery should save a UUID before submission. The HTTP client also generates one when omitted. A transport failure with uncertain acceptance exposes `SubmissionUnknownError.requestId`. Query `receipt({requestId})` in the same data directory. A found receipt identifies the original Run. `not-found` only means no commit was visible at the time of the read. A second submission with the same ID is rejected with both IDs in the error details. No write is automatically replayed.

### Following the state of one Run

Use `observeRun(client, runId, {signal})` for state alone or `observeRunHistory` for state, ordered history and the terminal outcome. The latter reads pages through the initial snapshot's cursor. Both functions handle gaps and reconnect to the same data directory.

`GET /v0.16/events?runId=…&cursor=…` streams `RunStateEvent`. For a custom reader, retain `event.cursor` even when an event has no state change. Apply `mergeRunStateUpdate` only to `event.updateState`. On reconnect set the starting snapshot cursor to the last consumed event cursor. A gap requires a fresh snapshot and history cut. `change.question` upserts one recorded question and removes a closed question from the pending list.

With `fileDeltas: true` (`fileDeltas=1` on the events URL), a delivery can arrive as `change.file`. Remove any earlier receipt for that path and append the new one. Older revisions can still supply the complete list in `change.set.files`. `mergeRunStateUpdate` handles both forms and `observeRun` requests individual receipts automatically. Subscribers that omit the option receive the full list on each file change, including when reconnecting between deliveries.

`observeRun` retries a lost initial read and resumes a broken stream from its last applied cursor. By default it checks the known port and can rediscover a restarted host in the same data directory without starting one. A stopping endpoint (HTTP 503) or a changed instance (HTTP 412) raises `KernelEndpointUnavailableError` from `@intloom/kernel/protocol` and can also trigger reconnection. A caller may supply its own `reconnect` callback; further transport failures are retried until observation reconnects or its signal is aborted. The observer never resends a write.

### Reading history and results

Persisted RunState includes the original binding, actual inputs, committed results, retry position, execution settings and accepted answers. Clients read a smaller view. A `phase` filter can select paused Runs. Inspect `RunPage.issues` for incompatible records and `unavailable` history items for unreadable facts. Preserve the remaining entries. Earlier results remain readable without reopening the original build.

| Question | Read |
| --- | --- |
| Which tasks exist? | `listRuns(options?)` pages through summaries in creation order by default; `order: "desc"` reads newest first. Direction and filters must match the cursor. `status` filters `open` or `ended`; the service's `runs` operation can additionally restrict results to this instance's active Runs. |
| What happened during this Run? | `history({runId, limit?, cursor?, through?})` reads 100 summaries by default, up to 1000 per page. The next cursor preserves the upper bound. `readRunHistory` reads all pages. Filter locally by `exeId` or Step `attempt`. `getHistoryEntry(historyId)` reads the detail recorded at that time, including an earlier failure after successful continuation. |
| How did this execution end? | `getRunOutcome(runId)` returns `{ status: "not-found" }`, `{ status: "not-ready" }`, or `{ status: "ready", outcome }`. No subscription or active scheduling process is needed to reconstruct it from the record. |

New Runs retain `entryId`, `entryKind` and the pinned build through execution, history, results and continuation. `runs({ entryId: "main" })` includes single-entry records created before IDs were stored. Summaries, state and creation details retain the manifest's `displayName` at submission. Creation details also record `workDirSource` as `request`, `project`, `loom` or `run`. Older records can omit these fields. A missing directory source cannot establish an explicit user selection.

The service's `historyDetail` takes `runId` with exactly one of `historyId` (positive safe integer) or `exeId` (UUID). A `found` reply contains either `entry` or `execution`. A missing record, an ID from another Run or a non-Run execution returns `not-found`. The service omits host internals from creation details and hides paths, commands and environments from historical authorization requests. Explicit details can still contain business inputs, rejected answers, errors and model output. The embedded host retains its full record access.

`runs` and `listRuns` accept an optional `text` filter. A nonblank query uses a case-insensitive literal substring and attaches `hits` to matching summaries. Pages count Runs. All direct question and receipt matches include their question IDs, with pending and deferred questions first. Answer text and selected labels come from accepted submissions and the original question. Otherwise the first match comes from file paths or declared output references, the current public value, then Run and package identity, display name or project path. Search excludes input, drafts, raw errors and file contents. Excerpts can contain sensitive business text. Reuse a cursor only with the same normalized query and filters. Blank queries follow the ordinary summary path without reading answer history.

`src/runs/search.ts` matches candidates in batches. General searches yield between batches to let the runtime process answers. Concurrent changes can appear during a search, so refresh a previous result after writing. `src/runs/history/view.ts` controls the service projection. `test/search.test.mjs` covers cursors, receipts and excerpts. `test/history-detail.test.mjs` checks ownership, legacy authorizations and continuation.

Public `status` is `{ kind: "open" }` until the current finalization commits, then `{ kind: "ended", reason }`. The reason is `completed`, `failed` or `cancelled`; requesting cancellation or discovering an interrupted host leaves the Run open until it is settled. Explicit continuation reopens the same Run ID. The last finalization is still in History.

`RunOutcome` carries the Run ID, `workDir`, ended `status`, the technical `error` on failure or cancellation, and the optional public `value`. Kernel unwraps its stored Agent or terminal Step envelope exactly once. Code objects and nested business data keep their shape. `files` reports confirmed writes; `outputs` reports the separate check of declared paths. Both survive failure or cancellation. The SDK owns the [optional Loom display format](../../docs/loom-authoring/references/components.md#returning-a-result-for-people-and-programs).

`locateRunFile({ runId, path })` checks a recorded delivery on the execution host. An `available` reply includes the current resolved path to a readable regular file under that Run's working directory. Other replies distinguish `not-found` (Run), `not-recorded` (path), `outside-work-dir` and `unavailable`. Clients check again when the user requests an open; the local CLI launches the system opener in the user's session. Looking up a path never opens a viewer or changes the Outcome.

The client entry `@intloom/kernel/protocol` exports the status and Outcome schemas and types, the read response, and the state event and merge contract without starting or loading the runtime. `src/protocol/` owns these contracts; `src/runs/outcome.ts` projects them from durable facts. Existing databases need no Outcome backfill. `getRunResult`, `waitRun` and finished History entries keep the stored `RunResult` shape (`execution`, entry-specific `value`, `files`, `outputs`).

### Interruption and continuation

`pause({ runId })` stops a Workflow attempt. `pausing` and `paused` are open phases. Kernel waits for the worker and managed commands to stop, retains temporary material and skips finalization. Cancellation takes priority. Standalone Code and Agent Runs cannot pause. `abandonResume({ runId, confirmed: true })` permanently relinquishes continuation of an eligible failed Workflow and preserves history.

For Code and Agent entries with `toEntryOutput`, `executions/call.ts` records the successful component EXE before the `entry.output.transform` History boundary. `runs/finalize.ts` saves the delivery result when the Run enters finalization. Recovery uses that recorded result. If delivery was interrupted before this write, the Run fails or retains its cancellation and exposes no business value. The completed EXE remains available for diagnostics. `test/entry-output.test.mjs` covers cancellation, both interruption points and History replay.

`cancelRun(runId, reason?)` requests cancellation; the result becomes ready after cleanup. When a scheduling host dies, the next host records the interruption. The local HTTP service automatically checks the previous Run worker and each managed command group. It settles from durable facts once all are confirmed stopped: an accepted cancellation takes priority, a completed entry EXE or committed terminal Step can supply its recorded result, and an unfinished invocation fails without a value. Recovery does not execute Loom code.

Kernel reserves each launch before spawning and then records its PID. On macOS and Linux a managed command leads a separate process group; the leader exiting is insufficient evidence that the group has stopped. The service probes remaining PIDs and group IDs without sending termination signals, and rechecks while any are present. A missing PID registration, unavailable proof on a pre-upgrade Run, or an ID whose absence cannot be confirmed leaves the interruption and `not-ready` visible. Opening a page or querying a result does not trigger recovery.

New Code Runs save their output declaration at acceptance, including an explicitly empty declaration. Later changes to the package cannot change that check. If a legacy Code Run has neither a declaration snapshot nor a verifiable original registration, finalization leaves it interrupted and `not-ready`. Settling an independent Agent does not require its package or a new model response.

The service accepts `resume({ runId, env? })` and returns `{ runId }` on admission. Paused and waiting Workflows retain their model references and environment variable names. Supply the values again after restart. Kernel keeps credentials outside RunState. Loom code can still include values in business outputs.

Explicit `resume` continues the same Run. Kernel verifies stop evidence, the pinned build, remaining inputs, shared Store compatibility, model access and the original canonical working directory. An uncommitted component Step starts a new attempt and EXE, using the retained Step input when available. Only `step.commit` advances the Workflow. A retry can repeat file writes, KV changes, charges and external calls. Reading records or settling a committed terminal Step needs no model.

`retryFinalization({runId})` retries a failed terminal write after the worker has stopped. It cannot run business code. An embedded host can call `confirmStopped(runId, {processesStopped:true})` after independently confirming that interrupted processes are gone. No remote operation accepts such confirmation. A retry after an external effect but before a Step commit can repeat that effect. Use `runId` and `stepName` for a stable business key and `exeId` for the individual Code attempt.

**Source:** `src/runtime.ts` owns scheduling and shutdown. `src/runs/recovery.ts` owns interrupted Runs and retries. `src/runs/lifecycle.ts` advances one active Run. `src/executions/process/host.ts` dispatches worker tool calls and `src/runs/finalize.ts` settles it. `src/runs/records.ts` commits each fact and its projections together; `src/runs/rebuild.ts` reconstructs them from History. `src/runs/state/` and `src/runs/history/` own the reads.

**Tests:** `test/run-state.test.mjs` exercises replay and gaps; `test/finalization.test.mjs` checks which conclusions can be recovered. `test/recovery.test.mjs` tests service takeover, including a crash between spawn and PID registration, surviving group members and pre-upgrade Runs.

## Executions

An EXE records one invocation of a Code or Agent entry or a flat Workflow's Code or Agent Step. Workflow coordination and Step transforms create no EXEs. All model rounds and same-Loom Code tool calls belong to the invoking Agent EXE. Use `listExes({ runId })` to find invocations and `getExe(exeId)` to inspect an Agent's `toolCalls`.

An Agent uses the model selected for its [declared purpose](#settings-and-directories). An explicit incompatibility in `capabilities` (`json`, `tools`, `toolsWithJson`) records a `model-warning`; Kernel still tries the selected model. A Provider receipt records the model reported by the service together with the chosen reference and purpose.

An `agent-receipt` History summary exposes the same observations as `data.facts` in the detail and `completion.agent` in the execution. The preview still describes the selection before the call.

| Optional receipt field | Meaning |
| --- | --- |
| `effort.requested` | Explicit level sent to the Provider. Using the service default omits this field. Older receipts can still describe the selection in `effort.effective` or `modelRef.options.reasoningEffort`. |
| `effort.reported` | Level returned by the service, even if different from the request. No value is inferred from model defaults or usage. |
| `usage.reasoningTokens` | Reported reasoning token count within output tokens. Never add it to `outputTokens` or `totalTokens`. |

For OpenAI-compatible responses, `src/providers/openai/metadata.ts` reads `reasoning.effort` or `reasoning_effort` and the `reasoning_tokens` count inside `usage.output_tokens_details` or `usage.completion_tokens_details`. An Agent with multiple tool rounds reports one level only if all recorded responses report the same level. It reports the sum of reasoning tokens only if each response supplies a valid count. The two observations are independent. History keeps older receipts as recorded. In Run state, `usage.reasoningTokens.known` sums the counts supplied by `reportedBy` Agent executions. Compare that number of reports with `agentExes` to assess coverage.

Kernel reads the selected export with the SDK's `readDefinition`. Code entries, Code Steps and Agent tools all require `kind: "code"`. It invokes author callbacks as ordinary functions: a dynamic `instructions(context)` gets the final prompt and execution context with no Agent bound as `this`. A thrown error or rejected promise fails preparation before model invocation, with error type `execution`, the original cause and `details.stage` set to `agent.instructions`.

For a structured result, Kernel decodes the final reply and checks it against the Loom's `resultSchema`. Each state revision reports token subtotals with the number of Agent EXEs that reported each count. An unreported count is unknown; a reported zero counts as a report.

**Source:** `execCode` in `src/executions/call.ts` and `execAgent` in `src/executions/agent/call.ts` serve both entries and Workflow Steps. `src/providers/adapter.ts` handles references and `src/executions/agent/model.ts` handles legacy IDs. `src/executions/process/` owns the Node worker and its protocol.

**Tests:** `test/agent-tools.test.mjs` checks tool calls against their parent EXE; `test/agent-responses.test.mjs` checks which reply becomes the business result.

## Context and storage

Local Looms have the user's filesystem and command access without approval prompts. Workers receive `PATH`, Run-specific temporary-directory variables and the explicit server/Run `env`. See the [author Context reference](../../docs/loom-authoring/references/components.md#context) for the SDK signatures.

Relative `path`, `directory` and `cwd` strings resolve against the Run's working directory. The worker checks the complete file or process arguments with the SDK schema, then omits top-level optional fields set to `undefined` when constructing the JSON request. The host checks the incoming request before performing the operation. Schema failures are `validation` errors; `details.tool` names the tool and `details.issues` locates the problem, including missing or non-string paths. Filesystem failures and invalid UTF-8 process output are `execution` errors; filesystem failures retain an available OS code in `details.code`. Cancellation preserves its own category.

- **File delivery:** `context.fs.write` creates parents and resolves to `undefined`. An existing file raises a `LoomError` with `details.code === "EEXIST"` unless the caller passes `overwrite: true`. `deliver: true` records eligible writes. History records each delivery; `files` keeps the last delivery per path. Legacy `fs.save` remains available to older packages at runtime.
- **Business KV:** `context.storage` defaults to the current Run. `{ scope: "loom" }` shares keys across Runs. Project data uses the real project root and package name across installation changes. A missing key does not fall back to the other scope.
- **Business questions:** `context.user.ask` creates a Question. `state.questions` is the pending/deferred list; fresh snapshots also carry `recordedQuestions` including answered, skipped and cancelled entries. The host answers by `questionId`. A value that fails the question's schema returns `pending` with the draft and issues; the user can correct it under the same ID. Once accepted, the Run record, question lookup, snapshot and replayed state updates omit the old draft and its issues, including for previously stored Runs. History retains the earlier attempt; rebuilding the Run from it yields the same current question. An unavailable skip or defer returns a validation error and leaves the question unchanged.

Workflow preparation retains references to standard files under the working directory or an explicitly selected folder and copies other selected files into the Run. Standalone Code keeps its original file paths. Arbitrary path strings in business JSON do not declare resources.

Kernel commits the original submission, validated answer, question, Run state and History together before continuing. A Code Step can reuse a matching `key` after revalidation. Agent `ask: true` exposes `askUser` and supplies earlier accepted answers for that Step on retry. An `ask` Step stores `workflow.waitingFor` and releases the worker. Its question belongs to the Step attempt without an EXE. `src/runs/questions.ts` can reload a static Zod validator from the pinned build. If the answer is accepted but continuation fails, `resumeRequired: true` tells clients to resume using the saved answer.

`src/store/migrations.ts` checks the applied SemVer list against the declared prefix. A selection reports `ready`, `migration-required` or `incompatible`. Use `migrateLoom({ loom })` for unmanaged sources. Activating a managed default performs required migrations. Open and resumable Runs sharing the Store block conversion. A fresh Store starts at the declared baseline. For an existing Store, Kernel backs it up to a new generation, runs each pending `up` with optional read-only `validate`, then commits the generation and managed selection together. Failure leaves the previous generation active. Run-specific stores and external effects are outside this transaction.

**Source:** `src/executions/context.ts` binds Context calls to the current EXE, `src/tools/` implements file, process and question handling, and `src/store/sqlite.ts` implements KV.

**Tests:** `test/context.test.mjs` checks conflicts, overwrites and file receipts; `test/runs.test.mjs` exercises correcting an answer in a running Loom.

## Persistence and verification

### Layout and retention

The host owns the system database and upgrades it during startup. Read-only access requires an existing database at the current schema version. Opening a current database skips the migration write lock. SQLite still runs on the host thread, so a competing writer can delay control requests during a busy wait.

| Under `dataDir` | Contents |
| --- | --- |
| `providers.json` | Named connections and model preferences |
| `settings.json`, `looms/<encoded-owner>/settings.json` | Global and standalone settings |
| `system.sqlite` | Host ownership, release and handoff, package catalog, active Store generations, legacy settings, receipts, Run and EXE projections, History, revisions and indexes |
| `runtimes/<runtimeId>/` | Verified service `kernel/` and `deps/` |
| `packages/<encoded-name>/<version>/` | Managed standalone installation and dependencies |
| `builds/<installationId>/` | The managed build and dependencies used for execution and continuation |
| `looms/<encoded-owner>/store.sqlite`, `store-<generation>.sqlite` | Initial shared Store and migrated generations |
| `looms/<encoded-owner>/storage/<runId>.sqlite` | Run-scoped key-value storage |
| `looms/<encoded-owner>/runs/<runId>/temp/` | Scratch files removed at finalization |

Finalization keeps the working directory and persistent key-value storage. System format 15 upgrades formats 6–14 transactionally. It preserves earlier revisions and logs. Continuation requires the original verified build and evidence that earlier processes stopped. Before format 12 an empty process list could also mean that launch tracking was unavailable.

### Transactions and replay

- `src/data.ts` owns connection and Store lifetimes. `src/persistence/` owns schema upgrades, transactions and the scheduling claim.
- `src/runs/records.ts` commits the unique request receipt, initial Run, creation fact and any shared-directory warning together. Later mutations commit their History facts, projections and state revisions together. Local subscribers wake after commit.
- `src/runs/queries.ts` reads current projections. Each question has one indexed row. State updates carry the changed question, file or execution. `src/runs/rebuild.ts` reconstructs the Run, EXEs and state from History and migration baselines without invoking Loom code.
- `src/runs/state/` reads a snapshot and its History position in one transaction. `src/runs/history/query.ts` keeps the original upper bound across pages. Pass the snapshot cursor as `through` on the first `history` request to read exactly the facts available at that position. Each event has its own resume cursor, including facts that leave the state revision unchanged.

### Verification

Use `test/kernel-upgrade.test.mjs` for cross-process handoff and rollback, `test/pause.test.mjs` for stopping attempts, `test/workflow-ask.test.mjs` for durable waits, `test/recorded-history.test.mjs` for historical reads and `test/store-migration.test.mjs` for installation and data changes.

`bun run --cwd packages/kernel test` builds Kernel and runs its package tests. Use `test/storage.test.mjs` for indexed lookups, question deltas, bounded pages and replay. Use `test/persistence.test.mjs`, `test/recovery.test.mjs` and `test/questions-migration.test.mjs` for rollback, host interruption and upgrades. `test/protocol.test.mjs` exercises HTTP response and event decoding. State merge tests also consume `test/fixtures/run-state-merge.json` at the repository root.

`bun run verify` checks the workspace and exercises installed npm archives in `test/e2e/npm/` with scripted model replies. See [development and verification](../../docs/maintainers/development.md#test-scope) for archive reuse, supported Node versions and separate live-provider checks.
