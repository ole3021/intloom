# @intloom/kernel

Kernel executes compiled protocol 0.8 Looms on macOS and Linux. It supplies the execution context and records Run, Execution, question and delivery facts.

<a id="where-to-make-a-change"></a>

[Service and bindings](#service-and-bindings) · [Runs and History](#runs-and-history) · [Executions](#executions) · [Context and storage](#context-and-storage) · [Persistence and verification](#persistence-and-verification)

## Service and bindings

`openKernel()` and the diagnostics entry point's `startServer()` accept `KernelOptions`. Resolve a named package to a `ResolvedLoom` with a `NamedLoomBinding`, or a build directory to a `ResolvedLocalLoom` with a `LocalBuildBinding`. Both previews report `requiredPurposes` and `missingPurposes` for the selection.

One host schedules Runs for each `dataDir` (default `~/.intloom`). `openKernel(options)` opens the embedded host. Its `call` and `subscribeRunState` use the same operations as the HTTP client. The owner calls `close()` to cancel work, finish cleanup and release the directory. `@intloom/kernel/diagnostics` exposes the lower-level `startServer`, `KernelServer` and record types used for maintenance, tests and recovery.

Independent processes share one local service.

```ts
import { acquireKernel } from "@intloom/kernel/client";

const kernel = await acquireKernel({ dataDir: "/path/to/data" });
const { loom } = await kernel.call("resolveLoom", { directory: "/path/to/build" });
const { runId } = await kernel.call("startRun", { loom, input: { nickname: "Ada" } });
// A later process can use the same directory and Run ID.
const read = await kernel.call("result", { runId });
```

`acquireKernel` starts or reuses a detached local Node host. `probeKernel` only inspects an existing directory; `undefined` means stopped, while incompatible or unreachable owners produce errors. `connectKernel(port)` connects directly without directory discovery. The SQLite `runtime_owner` claim determines which host can schedule Runs.

After claiming the directory, an HTTP host publishes `runtime.json` by renaming a private file containing only `instanceId`, `pid` and `port`. It removes its own hint before releasing the claim. Clients verify the live endpoint against the instance ID and canonical data directory. A healthy service can be discovered without opening SQLite. A missing, stale or unusable hint falls back to a read-only claim lookup, including for embedded hosts and earlier services.

If a live endpoint times out, discovery refreshes the hint and tries the readiness GET up to three times in total. Each GET has a three-second deadline. A persistent timeout surfaces as a connection error. This keeps a slow host from driving clients back to the same locked database.

The SQLite fallback retries only a busy read, closing the connection between attempts. The wait budget is 2.5 seconds. Exhaustion raises a `LoomError` with `details.stage` set to `discovery` and `details.sqliteCode` set to `SQLITE_BUSY`. Clients never treat a busy database as permission to start a host or replay an operation. The diagnostic records `waitedMs` and `attempts`. Busy failures during HTTP host startup, service requests and Loom KV access use `startup`, `operation` and `store` respectively. These record total phase time in `elapsedMs` and a single attempt. The retry policy applies only to discovery. `probeKernel`, `acquireKernel` and `connectKernel` accept an optional `AbortSignal` as their second argument for discovery and readiness checks. See `test/discovery.test.mjs` for lock, cancellation and stale endpoint coverage.

`GET /service` returns the canonical directory, instance ID, port, Kernel package version, `protocolVersion: "0.18"` and `controlVersion: 1`. `discoverKernel` reads the endpoint across versions. `probeKernel` and `connectKernel` require matching business protocols. Direct callers POST JSON objects to `/v0.18/<operation>` on `127.0.0.1` without credentials. The optional `If-Match: "<instanceId>"` precondition targets one lifetime of the service.

`KernelOperations` in `@intloom/kernel/protocol` defines request and reply types. `src/operations.ts` implements them once for both entry points. `src/service/http.ts` binds HTTP and SSE to the host. `src/client/` handles discovery, instance checks, calls and reconnection. `src/protocol/` validates incoming replies and events without opening a database or importing the scheduler.

An ordinary `stop` returns `confirmation-required` immediately if a Run is being admitted, executed or finalized. A forced stop closes admission and cancels active work. During shutdown `GET /service` reports `accepting: false`. Already connected clients can check state and request shutdown again until the listener closes. A stale instance precondition fails with HTTP 412. Disconnecting never cancels a Run.

### Switching the local service

For 0.8, finish older Runs with the original CLI, stop that service and back up its entire data directory. Use a new `--data-dir DIR` for 0.8 and configure the required models again. Keep the old directory for access through the matching version. Kernel rejects incompatible services and databases. There is no automatic import of prior Runs, settings or Stores.

`acquireKernel` reuses the current build, a compatible newer host or, with `readOnly: true`, a compatible active service. A risky change requires `confirmUpgrade(plan)` to return `true` or `"wait"`. Declining or omitting confirmation raises `KernelUpgradeRequiredError`. Review `plan.busy` and every affected Run's `action`, `step` and `needsEnvironment`. New work outside the approval can cause `upgrade-plan-changed`. Wait for busy operations to finish.

`src/client/runtime.ts` verifies the Kernel package (`buildId`) and its resolved graph (`runtimeId`). The candidate loads from a private copy and reports readiness over IPC. The current host stops admission, records the handoff, pauses eligible Workflows and terminates standalone invocations before releasing ownership. Only then does the candidate open SQLite. `src/runs/upgrade.ts` continues eligible Runs paused for that `upgradeId`. Check `info.upgrade.resumed` and `info.upgrade.paused`. User pauses and dedicated question waits survive the switch.

If activation fails, the client can restart a verified previous runtime when the database still permits it. `upgrade-rolled-back` reports a successful restart. For an incomplete handoff retry with the target client. A stored newer release blocks automatic downgrade. A previous runtime cannot undo an incompatible database migration. Back up the data directory before a version change.

### Verified builds

Kernel reads `loomProtocol: "0.8"` and [artifact format 5](../../docs/reference/artifact.md). A single `entry` becomes `entries.main`. Workflow previews include input and result schemas and the recursive `definition.steps` tree. The execution process loads the original schemas and callbacks from the pinned modules.

- `src/installations/compiled.ts` checks the manifest identity. `buildId` covers the canonical manifest and the ordered hashes of delivered files. A preview reads the stored input hint, permissions, required model purposes and Step routes. Code or Agent inputs can lack a JSON Schema hint.
- `src/installations/snapshot.ts` resolves the installed dependency graph, including optional and peer dependencies, and verifies the inventory. `installationId` additionally covers dependency contents, graph edges and executable modes. `artifacts.ts` stages a private copy under `builds/<installationId>` and switches only after verification. Subsequent selections reuse that copy while the source and dependency file metadata match. Unsupported links inside a dependency are rejected. This is a local execution boundary, not a sandbox or an authenticity signature.
- `src/installations/binding.ts` rechecks the selected logical source, build and installation. Changing code or dependencies requires a fresh selection even if the version is unchanged. Settings and Loom KV follow the logical source. Earlier Runs retain their original copies for recovery. Disk use grows with distinct installed graphs. There is no automatic collection of retained builds.
- No business module runs during preview or admission. The single execution process imports the pinned entry and checks its actual description against the build before invoking an author function, schema transformation or model.

### npm Loom discovery

`server.listLooms()` lists managed defaults and global candidates. Set `globalModulesDir` to the path reported by `npm root -g` to select a global source. The diagnostic `server.refreshLooms()` rescans it without importing entry modules. `listLooms({ projectDir })` lists project candidates.

`project` accepts `{ action, projectDir }` for `init` and `status`, plus `name` for `remove`. In `src/installations/project.ts` initialization creates `intloom.json` only at the selected root. For `add`, pass a `name` with optional `range`, or an absolute `directory` pointing to the build of a project-only Loom. Either form accepts `confirm` and returns `confirmation-required` for unreviewed existing paths. See [project configuration](../../docs/reference/intloom-json.md) and `test/project.test.mjs`.

An explicit directory becomes a relative `file:` source. `src/installations/npm.ts` checks the build identity, project usage and dependency version constraints. `project-file` shares the Store with npm sources for the same real root and package name. A failed file lookup stops selection. A name alone rechecks the saved source. An explicit range selects npm, preferring a local installation to a global one. With neither present, a service using the npm global root can run `npm install -g` with lifecycle scripts disabled.

| Selection | Source |
| --- | --- |
| `resolveLoom({ name })` | A managed default, falling back to a global standalone package |
| `resolveLoom({ name, version })` | An existing installation at that exact version |
| `resolveLoom({ name, projectDir })` | An enabled project-only Loom, following the [project dependency rules](../../skills/loom-develop/references/runtime.md#package-discovery-and-dependencies) |
| `resolveLoom({ directory })` | A standalone local build |
| `resolveLoom({ directory, inspectOnly: true })` | Also accepts a project-only Loom for static inspection. That preview loads no project settings or Store and rejects `reasoningEffort`. Use `name` and `projectDir` to check effort after enabling it |

For a runnable binding, the preview includes settings, model availability and work directory choice. Missing configuration appears in `missingPurposes`. For several entries, `resolveLoom` and `acquireLoom` return all `entries` and the declared `defaultEntry`, if any. The package overview has no top-level `input`, `entryId` or `entryKind`. Pass `entryId` to preview one entry. A preview with `reasoningEffort` needs one entry and uses the default when the caller omits the ID.

`startRun` uses the requested `entryId`, the declared default or the sole entry. Pass the same explicit ID to preview and start an override. An unknown ID or a missing selection on a multi-entry build without a default returns the available IDs before creating a Run. Each Run keeps its resolved ID and pinned build through recovery. Builds and previews with `defaultEntry` require Kernel and client 0.9.1 or later.

`effortPlan` applies to the selected entry. To check readiness across a package, resolve each entry that requires a model and inspect `missingPurposes` and `effortPlan[].issue`. Pending path reviews and Store issues apply to every entry.

`src/installations/acquire.ts` serializes managed installations and migrations. `acquireLoom({name, version?})` reuses an installed version. A bare name without a default first tries to import an existing global package. Otherwise npm installs into a staging directory with `--ignore-scripts`. An exact request keeps the current default, even if there is none. `installLoom` sets the first default and accepts `fromGlobal: true`. Kernel verifies the package and its dependencies before registration. Global files stay in place.

Use `listInstallations({ name? })` for managed versions and `useLoom({ name, version })` to change the default. `removeLoom` preserves shared data and retained Run builds. `upgradeLoom({ name })` checks npm's `latest` tag, activates a newer or compatible replacement and returns `name`, `previousVersion`, `version` and `status` (`upgraded` or `current`). None of these operations submits a Run.

`src/installations/npm.ts` recognizes older global packages by a root `loom.yaml` when `package.json` lacks the `loom` field. An explicit lookup can also diagnose a matching package without either marker. Both report `details.reason: "incompatible-loom"`. Managed installation permission errors carry `details.reason: "npm-permission"`. `src/installations/catalog.ts` records the default and the imported origin. `source: "managed"` retains that origin's settings and Store identity across npm prefix changes. Historical `installed` bindings keep their own identity.

### Settings and directories

`getSettings` reads one owner's saved settings. `setSettings` replaces them and `{}` clears them. The embedded equivalents are `getGlobalSettings` / `setGlobalSettings`, `getProjectSettings` / `setProjectSettings` and `getLoomSettings` / `setLoomSettings`. Use `setModel` to change just one purpose or pass `model: null` to clear that choice. A project and a standalone Loom each inherit missing purposes directly from global settings. Each override replaces the entire reference, including its options. An embedded host's `modelOverrides` take precedence for that process only.

An Agent's `modelPurpose` selects `default` (also used when omitted), `reasoning` or `coding`. Each purpose needs its own choice. A `ModelRef` contains a template `type`, stable connection ID (`instance`), exact `model` ID and optional `options.reasoningEffort`. Omit effort to accept a supported author suggestion, use a string to request a fixed level, or set the effort field to `null` to leave it up to the service. A literal `"none"` requests a model level. Legacy `{ id, capabilities? }` choices retain their host adapter and environment contract.

`getSettings` and `setSettings` use a flat purpose map. Global and standalone files use `schemaVersion: 1` with the map under `models`. Standalone files may also save `workDir`. Managed versions share settings. A local build with the same name has separate settings. Project settings require an existing `intloom.json`. Project `models` can reference local `providers`; the Provider worker reads `apiKeyEnv` from the root `.env`. Inherited global purposes retain their global connection. An invalid override blocks submission.


Before accepting a Run or resuming it, Kernel checks every model purpose on the selected entry, including conditional branches and loop Steps. A Code-only entry needs no model. Missing purposes are reported together.

A project Run uses the project root. A standalone Run uses its explicit `workDir`, then its saved Loom directory, then its own `runs/<runId>/` if automatic allocation is allowed. `requireWorkDir: true` requires a selected directory. Preview shows the saved path even if it has moved, so a client can replace or clear it. Admission validates the selected directory and rejects an unavailable path without falling back to automatic allocation.

The selection's `effectiveModels` maps configured purposes to `{ model, source, issue? }`, where an issue describes a local resolution failure. `source` is `global`, `project`, `loom` or the embedded host's `host` override. `workDir` describes the chosen path and its source, or just `run` / `required` before a directory is known. A selection may include a one-time `workDir` for this preview. Only a new submission creates the Run and applies its current settings.

### Reasoning effort

`resolveLoom` and `acquireLoom` accept a temporary `reasoningEffort` selection and return an `effortPlan` for Agent positions. Pass the same selection to `startRun` alongside the binding and business input. A preview never saves choices. For example, the following selection requests low effort for all Agents except the final check in Meeting Notes.

```ts
const reasoningEffort = {
  all: { mode: "fixed", value: "low" },
  steps: { recheck: { mode: "fixed", value: "high" } }
} as const
const preview = await kernel.call("resolveLoom", { directory, reasoningEffort })
const { runId } = await kernel.call("startRun", {
  loom: preview.loom,
  input: { prompt: "Alex will deliver the report on Friday." },
  reasoningEffort
})
```

1. The binding selects an account and model. `src/runs/effort.ts` applies the first applicable choice at each position, in order of Step override, whole Run override, saved selection, Step suggestion, Agent suggestion and service default.
2. The `author` mode skips any remaining user choices. The `service_default` mode omits the parameter. The `fixed` mode uses an exact model level. Only the final level is checked at admission. An override can replace a stale saved level but cannot bypass authorization, availability or disabled models.
3. Unknown or incompatible suggestions produce a warning and omit the parameter. A known incompatible explicit choice blocks admission. An explicit choice with unknown levels is attempted with a warning. Legacy host adapters cannot accept an explicit level. Code positions and unknown Step names are invalid targets.
4. `effortPlan` records the suggestion, saved setting, temporary choice, effective selection, available levels and any warning or issue. Each `agent-receipt` for a Provider records the execution decision in `effort` and the actual request options in `modelRef`. Usage remains a separate observation.
5. `previewResume` uses the pinned Workflow build. On both preview and `resume`, omit `reasoningEffort` to retain this Run's choices, pass a new selection to replace the entire set, or pass `null` to clear it. A successful continuation records the accepted choice, rechecks the current settings and keeps prior receipts. Changes to Settings or answers to questions do not change an active attempt.

See `test/effort.test.mjs` for loopback requests, history reconstruction, skipped branches and selection across restarts.

### Providers

`ProviderConfig` describes saved settings for a model connection. A `ModelRef` selects a connection by provider `type` and `instance`, then a `model`. The internal `ProviderConnection` describes the resolved connection at runtime.

**Providers** use bundled templates and model descriptions from `src/providers/provider-catalog.json`. `providerCatalog` returns form rules. `listProviders` returns connections, authorization status, candidates and enabled models. Pass `refresh: true` to load account models for a ChatGPT subscription or OpenCode Zen. `saveProvider` creates or replaces a connection. `removeProvider` only deletes its configuration. Updates and removals can supply `previous` for conflict detection. Omit `models` to follow the source, or specify exactly the enabled IDs. The mutually exclusive `modelHints` only enriches existing IDs. Private gateways use `models` to supply IDs.

`catalogSource` is `shared`, `manual` or `account`. Only account connections report `catalogStatus`. A fresh session starts as `not_loaded`. A successful refresh replaces the whole visible set, including an empty result (`synced`). An error leaves the last result marked `stale` or reports `error` if no result exists. Refreshes never edit user files or the shared catalog. Kernel caches the list in memory per connection and login. Before accepting a Run, Kernel refreshes each required account connection once. A failed refresh blocks the Run.

For account models, the service controls visibility and any capabilities, limits and parameter choices it reports. Connection settings can narrow the enabled list, supply a display name and fill missing fields. Shared descriptions supply any remaining defaults. `src/providers/openai/` owns OpenAI authorization, account discovery and protocol-specific behavior. The common store consumes `Model` and `ModelRef` from `src/providers/contracts.ts`.

MiniMax China uses the shared Responses catalog. Check [the supported models](https://platform.minimax.cn/docs/guides/text-models-matrix) when updating its JSON mode, tool and effort metadata. OpenCode Zen uses its [key-scoped model list](https://opencode.ai/docs/console/api/models/). `src/providers/zen.ts` keeps chat models for external clients and reads capability and effort information. The model list cannot override the template's inference address. A new API key invalidates the previous account view. Project keys use a separate per-admission lookup.

OpenAI subscription discovery preserves the order of visible models. It maps `context_window` to `limits.contextWindowTokens` and omits `max_context_window`, which describes an optional larger window. The ordered `supported_reasoning_levels` supply `parameters.reasoningEffort.choices`. An empty list permits no explicit level. A missing list leaves support unknown unless the connection settings or catalog supply it. Only a listed `default_reasoning_level` becomes catalog metadata. Omitting effort leaves the actual choice to the service. Subscription templates can supplement verified tool and JSON capabilities independently of API key templates.

Call `authorizeProvider` from `@intloom/kernel/client` for local login or logout. A Provider child process handles the API key or browser sign-in, checks the authorized destination and uses system credential storage. Credentials stay outside the HTTP settings operations. Sign out before removing a connection to clear authorization. Use a trusted local environment. Process separation cannot protect against malicious code running as the same user. See `test/provider-settings.test.mjs` and `test/provider-runtime.test.mjs`.

**Tests** in `test/inspection.test.mjs` count worker launches, replace dependencies, damage a pinned build and resume after the original disappears. `test/npm-loom.test.mjs` covers global and project selection. `test/admission.test.mjs` covers input snapshots, rollback and durable receipts.

## Runs and History

### Code Runs

`startRun` takes a snapshot of finite JSON input before asynchronous preparation. `src/runs/admission.ts` verifies the binding, model purposes and work directory outside SQLite. `src/runs/records.ts` commits the request receipt, creation fact, initial projection and any shared work directory notice together. Execution and business input parsing follow acceptance. For example, an invalid nickname can produce a failed Run with zero Executions.

```ts
import { randomUUID } from "node:crypto";
import { openKernel } from "@intloom/kernel";

const kernel = await openKernel({ dataDir: "/path/to/data" });
try {
  const { loom } = await kernel.call("resolveLoom", { directory: "/path/to/build" });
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

`GET /v0.18/events?runId=…&cursor=…` streams `RunStateEvent`. For a custom reader, retain `event.cursor` even when an event has no state change. Apply `mergeRunStateUpdate` only to `event.updateState`. On reconnect set the starting snapshot cursor to the last consumed event cursor. A gap requires a fresh snapshot and history cut. `change.question` upserts one recorded question and removes a closed question from the pending list.

With `fileDeltas: true` (`fileDeltas=1` on the events URL), a delivery can arrive as `change.file`. Remove any earlier receipt for that path and append the new one. Older revisions can still supply the complete list in `change.set.files`. `mergeRunStateUpdate` handles both forms and `observeRun` requests individual receipts automatically. Subscribers that omit the option receive the full list on each file change, including when reconnecting between deliveries.

`observeRun` retries a lost initial read and resumes a broken stream from its last applied cursor. By default it checks the known port and can rediscover a restarted host in the same data directory without starting one. A stopping endpoint (HTTP 503) or a changed instance (HTTP 412) raises `KernelEndpointUnavailableError` from `@intloom/kernel/protocol` and can also trigger reconnection. A caller may supply its own `reconnect` callback; further transport failures are retried until observation reconnects or its signal is aborted. The observer never resends a write.

### Reading history and results

History owns execution facts and private recovery material. The Run record tracks the binding, execution settings, retry position and references to committed values. Executions and questions have their own query records. Clients read `RunState` without loading Workflow inputs and intermediate results. Use `phase` to select paused Runs, `RunPage.issues` to identify unreadable records and `unavailable` to locate unreadable facts. Results remain readable without reopening the original build.

| Question | Read |
| --- | --- |
| Which tasks exist? | `listRuns(options?)` pages through summaries in creation order by default; `order: "desc"` reads newest first. Direction and filters must match the cursor. `status` filters `open` or `ended`; the service's `runs` operation can additionally restrict results to this instance's active Runs. |
| What happened during this Run? | `history({runId, limit?, cursor?, through?})` reads 100 summaries by default, up to 1000 per page. The next cursor preserves the upper bound. `readRunHistory` reads all pages. Filter locally by `executionId` or Step `attempt`. `getHistoryEntry(historyId)` reads the detail recorded at that time, including an earlier failure after successful continuation. |
| How did this execution end? | `getRunOutcome(runId)` returns `{ status: "not-found" }`, `{ status: "not-ready" }`, or `{ status: "ready", outcome }`. No subscription or active scheduling process is needed to reconstruct it from the record. |

Each Run retains `entryId`, `entryKind`, display metadata and its pinned build. Use `runs({ entryId: "main" })` for a single entry or `runs({ projectDir })` to filter by project.

The service's `historyDetail` takes `runId` with exactly one of `historyId` (positive safe integer) or `executionId` (UUID). A `found` reply contains either `entry` or `execution`. A missing record, an ID from another Run or a non-Run execution returns `not-found`. The service omits host internals and private recovery material. Explicit details can still contain business inputs, rejected answers, errors and model output. The embedded host retains its full record access.

`runs` and `listRuns` accept an optional `text` filter. A nonblank query uses a case-insensitive literal substring and attaches `hits` to matching summaries. Pages count Runs. All direct question and receipt matches include their question IDs, with pending and deferred questions first. Answer text and selected labels come from accepted submissions and the original question. Otherwise the first match comes from file paths or declared output references, the current public value, then Run and package identity, display name or project path. Search excludes input, drafts, raw errors and file contents. Excerpts can contain sensitive business text. Reuse a cursor only with the same normalized query and filters. Blank queries follow the ordinary summary path without reading answer history.

`src/runs/search.ts` matches candidates in batches. General searches yield between batches to let the runtime process answers. Concurrent changes can appear during a search, so refresh a previous result after writing. `src/runs/history/view.ts` controls the service projection. `test/search.test.mjs` covers cursors, receipts and excerpts. `test/history-detail.test.mjs` checks ownership, privacy and continuation.

Public `status` is `{ kind: "open" }` until the current finalization commits, then `{ kind: "ended", reason }`. The reason is `completed`, `failed` or `cancelled`; requesting cancellation or discovering an interrupted host leaves the Run open until it is settled. Explicit continuation reopens the same Run ID. The last finalization is still in History.

`RunOutcome` carries the Run ID, `workDir`, ended `status`, the technical `error` on failure or cancellation, and the optional public `value`. For a Workflow, `value` is the complete validated root return, including `null` or business fields named `error`, `data` or `next`. `files` reports confirmed writes; `outputs` reports the separate check of declared paths. Both survive failure or cancellation. The SDK owns the [optional Loom display format](../../skills/loom-develop/references/code.md#returning-a-result-for-people-and-programs).

`locateRunFile({ runId, path })` checks a recorded delivery on the execution host. An `available` reply includes the current resolved path to a readable regular file under that Run's working directory. Other replies distinguish `not-found` (Run), `not-recorded` (path), `outside-work-dir` and `unavailable`. Clients check again when the user requests an open; the local CLI launches the system opener in the user's session. Looking up a path never opens a viewer or changes the Outcome.

The client entry `@intloom/kernel/protocol` exports the status and Outcome schemas and types, the read response, and the state event and merge contract without starting or loading the runtime. `src/protocol/` owns these contracts; `src/runs/outcome.ts` projects them from durable facts. `getRunResult`, `waitRun` and finished History entries use the stored `RunResult` shape (`execution`, entry-specific `value`, `files`, `outputs`).

### Interruption and continuation

`pause({ runId })` stops a Workflow attempt. `pausing` and `paused` are open phases. Kernel waits for the worker and managed commands to stop, retains temporary material and skips finalization. Cancellation takes priority. Standalone Code and Agent Runs cannot pause. `abandonResume({ runId, confirmed: true })` permanently relinquishes continuation of an eligible failed Workflow and preserves history.

For Code and Agent entries with `mapOutput`, `executions/call.ts` records the successful Execution before the `entry.output.transform` History boundary. `runs/finalize.ts` saves the delivery result when the Run enters finalization. Recovery uses that recorded result. If delivery was interrupted before this write, the Run fails or retains its cancellation and exposes no business value. The completed Execution remains available for diagnostics. `test/entry-output.test.mjs` covers cancellation, both interruption points and History replay.

`cancelRun(runId, reason?)` requests cancellation; the result becomes ready after cleanup. When a scheduling host dies, the next host records the interruption. The local HTTP service automatically checks the previous Run worker and each managed command group. It settles from durable facts once all are confirmed stopped: an accepted cancellation takes priority, a completed entry Execution or committed terminal Step can supply its recorded result, and an unfinished invocation fails without a value. Recovery does not execute Loom code.

Kernel reserves each launch before spawning and then records its PID. On macOS and Linux a managed command leads a separate process group; the leader exiting is insufficient evidence that the group has stopped. The service probes remaining PIDs and group IDs without sending termination signals, and rechecks while any are present. A missing PID registration or an ID whose absence cannot be confirmed leaves the interruption and `not-ready` visible. Opening a page or querying a result does not trigger recovery.

Code Runs save their output declaration at acceptance, including an explicitly empty declaration. Later changes to the package cannot change that check. Settling an independent Agent requires neither its package nor a new model response.

The service accepts `resume({ runId, env? })` and returns `{ runId }` on admission. Paused and waiting Workflows retain their model references and environment variable names. Supply the values again after restart. Kernel keeps credentials outside RunState. Loom code can still include values in business outputs.

Resume uses the original Run ID, entry, pinned build, working directory and committed inputs. A successful recorded Execution or child Workflow return resumes at output processing. A committed Map advances to the next position. A failed loop `map`, `reduce` or `until` retries the end of that round without repeating the body. Effects performed before a result was durably recorded can repeat; use idempotent writes or business keys.

`src/executions/workflow.ts` and `loop.ts` produce `call`, `iterate` and `value` commits. `advanceWorkflow` in `src/runs/projection.ts` applies the same transitions to worker state and durable projections. Child calls and loops have separate frames. The indexed `stepPath` identifies each invocation, question and loop collection. Model plans and tools use the static path without indexes. Check these together with `test/workflow-composition.test.mjs`, including reconstruction from History.

`retryFinalization({runId})` retries a failed terminal write after the worker has stopped. It cannot run business code. An embedded host can call `confirmStopped(runId, {processesStopped:true})` after independently confirming that interrupted processes are gone. No remote operation accepts such confirmation. For idempotency within a loop, include a stable item identifier in the business key. `runId` and `stepName` repeat across rounds, and `executionId` changes on a new invocation.

**Source:** `src/runtime.ts` owns scheduling and shutdown. `src/runs/recovery.ts` owns interrupted Runs and retries. `src/runs/lifecycle.ts` advances one active Run. `src/executions/process/host.ts` dispatches worker tool calls and `src/runs/finalize.ts` settles it. `src/runs/records.ts` commits each fact and its projections together; `src/runs/rebuild.ts` reconstructs them from History. `src/runs/state/` and `src/runs/history/` own the reads.

**Tests:** `test/run-state.test.mjs` exercises replay and gaps; `test/finalization.test.mjs` checks which conclusions can be recovered. `test/recovery.test.mjs` tests service takeover, including a crash between spawn and PID registration and surviving group members.

## Executions

An Execution records one invocation of a Code or Agent entry or a Workflow's Code or Agent Step. Workflow coordination and Step transforms create no Executions. All model rounds and same-Loom Code tool calls belong to the invoking Agent Execution. Use `listExecutions({ runId })` to find invocations and `getExecution(executionId)` to inspect an Agent's `toolCalls`.

An Agent uses the model selected for its [declared purpose](#settings-and-directories). An explicit incompatibility in `capabilities` (`json`, `tools`, `toolsWithJson`) records a `model-warning`; Kernel still tries the selected model. A Provider receipt records the model reported by the service together with the chosen reference and purpose.

Each `agent-receipt` History summary exposes the request observations in `data.facts`. The execution's `completion.agent` accumulates known usage across requests and corrections, including receipts saved before a tool failed. The preview describes the selection before the call.

| Optional receipt field | Meaning |
| --- | --- |
| `effort.requested` | Explicit level sent to the Provider. Using the service default omits this field. |
| `effort.reported` | Level returned by the service, even if different from the request. No value is inferred from model defaults or usage. |
| `usage.reasoningTokens` | Reported reasoning token count within output tokens. Never add it to `outputTokens` or `totalTokens`. |

`state` distinguishes the current round from committed rounds: `index: 7` with `completed: 7` and `total: 19` means batch 8 is in progress. A bounded repeat shows `max`. Check `resumeReason` for the available continuation. The Run tracks Agent Executions, generations, corrections, model requests, tool calls and known token counts. Missing totals mark usage incomplete. At settlement `elapsedMs` includes execution, waiting and paused time. Model time is a separate measurement within execution.

With `resultSchema`, malformed JSON or an ordinary schema mismatch triggers one format correction by default. Set `resultRetries` to `0` or `false` to disable it, or `1`–`5` to bound corrections. A correction uses the previous response and validation issues within the same Execution, with tools and questions disabled. Business rejections, thrown schema errors and additional Step validation failures never trigger a correction.

Kernel reads the selected export with the SDK's `readDefinition`. Code entries, Code Steps and Agent tools all require `kind: "code"`. It invokes author callbacks as ordinary functions: a dynamic `instructions(context)` gets the final prompt and execution context with no Agent bound as `this`. A thrown error or rejected promise fails preparation before model invocation, with error type `execution`, the original cause and `details.stage` set to `agent.instructions`.

For a structured result, Kernel decodes the final reply and checks it against the Loom's `resultSchema`. Each state revision reports token subtotals with the number of Agent Executions that reported each count. An unreported count is unknown; a reported zero counts as a report.

**Source:** `execCode` in `src/executions/call.ts` and `execAgent` in `src/executions/agent/call.ts` serve both entries and Workflow Steps. `src/providers/adapter.ts` handles references and `src/executions/agent/model.ts` handles legacy IDs. `src/executions/process/` owns the Node worker and its protocol.

**Tests:** `test/agent-tools.test.mjs` checks tool calls against their parent Execution; `test/agent-responses.test.mjs` checks which reply becomes the business result.

## Context and storage

Local Looms have the user's filesystem and command access without approval prompts. Workers receive `PATH`, Run-specific temporary-directory variables and the explicit server/Run `env`. See the [author Context reference](../../skills/loom-develop/references/code.md#context) for the SDK signatures.

Relative `path`, `directory` and `cwd` strings resolve against the Run's working directory. The worker checks the complete file or process arguments with the SDK schema, then omits top-level optional fields set to `undefined` when constructing the JSON request. The host checks the incoming request before performing the operation. Schema failures are `validation` errors; `details.tool` names the tool and `details.issues` locates the problem, including missing or non-string paths. Filesystem failures and invalid UTF-8 process output are `execution` errors; filesystem failures retain an available OS code in `details.code`. Cancellation preserves its own category.

- **File delivery:** `context.fs.write` creates parents. `overwrite` and `deliver` independently default to `false`. `EEXIST` signals a conflict. History retains each delivery; `files` keeps the latest per path, including successful writes alongside a failed write.
- **Business KV:** `context.storage` defaults to the current Run. `{ scope: "loom" }` shares keys across Runs. Project data uses the real project root and package name across installation changes. A missing key does not fall back to the other scope.
- **Business questions:** `context.user.ask` creates a Question. `state.questions` is the pending/deferred list; snapshots also carry `recordedQuestions` including answered, skipped and cancelled entries. The host answers by `questionId`. A value that fails the question's schema returns `pending` with the draft and issues; the user can correct it under the same ID. Acceptance clears the draft and issues. History retains the earlier attempt. Within a loop, reuse of confirmed answers is scoped to the Step and round.

Code and Workflow entries receive real absolute paths for standard file and folder inputs. Kernel keeps references to external files. Keep the originals accessible through completion and any continuation. Custom JSON strings retain their business meaning.

Kernel commits the original submission, validated answer, question, Run state and History together before continuing. A Code Step can reuse a matching `key` after revalidation. Agent `ask: true` exposes `askUser` and supplies earlier accepted answers for that Step on retry. An `ask` Step stores `workflow.waitingFor` and releases the worker. Its question belongs to the Step attempt without an Execution. `src/runs/questions.ts` can reload a static Zod validator from the pinned build. If the answer is accepted but continuation fails, `resumeRequired: true` tells clients to resume using the saved answer.

`src/store/migrations.ts` checks the applied SemVer list against the declared prefix. A selection reports `ready`, `migration-required` or `incompatible`. Use `migrateLoom({ loom })` for unmanaged sources. Activating a managed default performs required migrations. Open and resumable Runs sharing the Store block conversion. A fresh Store starts at the declared baseline. For an existing Store, Kernel backs it up to a new generation, runs each pending `up` with optional read-only `validate`, then commits the generation and managed selection together. Failure leaves the previous generation active. Run-specific stores and external effects are outside this transaction.

**Source:** `src/executions/context.ts` binds Context calls to the current Execution, `src/tools/` implements file, process and question handling, and `src/store/sqlite.ts` implements KV.

**Tests:** `test/context.test.mjs` checks conflicts, overwrites and file receipts; `test/runs.test.mjs` exercises correcting an answer in a running Loom.

### Public web research

`openKernel` and `startServer` accept `web: { provider, maxRequests, timeoutMs }`. With no explicit provider, the host reads `TAVILY_API_KEY` once at startup and uses Tavily [Search](https://docs.tavily.com/documentation/api-reference/endpoint/search) and [Extract](https://docs.tavily.com/documentation/api-reference/endpoint/extract). With no key, calls return `not_configured`. Pass `web: false` to opt out even when the key exists. Keep credentials in the host environment, outside `KernelOptions.env` and Run inputs.

`src/tools/web.ts` applies the request allowance (default 20, range 1–1000) and timeout in milliseconds (default 15000, range 1–60000). Code and Agent tools share one allowance across the current active Run segment. Every dispatched call counts, including failures. A new lifecycle after a pause or restart receives a fresh allowance. This counter cannot enforce an account spending cap.

A custom `WebProvider` receives normalized options and an abort signal. Honor cancellation, restrict network destinations and return only public source material. The host rejects obvious local addresses, IP literals, URL credentials and non-default ports. DNS and page redirects are the provider's responsibility. The built-in adapter in `src/tools/tavily.ts` sends requests only to two fixed API endpoints, rejects redirects from those endpoints, and limits each response to 2 MiB. The host never follows a page URL directly.

`test/web.test.mjs` covers the worker boundary, shared allowance, credential handling, provider responses and cancellation using local fixtures.

## Persistence and verification

### Layout and retention

The host creates a new system database at schema 17 and rejects incompatible versions. Read-only access requires an existing database at the current version. A fresh host can start new Runs from retained Looms and projects after model setup. Keep durable business files in the project so that losing Run history or auxiliary storage does not prevent rebuilding the project.

| Under `dataDir` | Contents |
| --- | --- |
| `providers.json` | Named connections and model preferences |
| `settings.json`, `looms/<encoded-owner>/settings.json` | Global and standalone settings |
| `system.sqlite` | Host ownership, release and handoff, package catalog, active Store generations, receipts, Run and Execution projections, History, revisions and indexes |
| `runtimes/<runtimeId>/` | Verified service `kernel/` and `deps/` |
| `packages/<encoded-name>/<version>/` | Managed standalone installation and dependencies |
| `builds/<installationId>/` | The managed build and dependencies used for execution and continuation |
| `looms/<encoded-owner>/store.sqlite`, `store-<generation>.sqlite` | Initial shared Store and migrated generations |
| `looms/<encoded-owner>/storage/<runId>.sqlite` | Run-scoped key-value storage |
| `looms/<encoded-owner>/runs/<runId>/temp/` | `tempDir` |

`tempDir` survives a pause, a pending question, a recoverable failure and an interruption awaiting recovery. Kernel removes it after completion, cancellation, permanent failure or explicit `abandon`. Keep durable files in the working directory.

Schema 17 stores the public fact and private recovery material together in `run_events`. `src/runs/projection.ts` advances the cursor, committed value references, round and aggregate in the same transaction as the state update. `src/runs/rebuild.ts` replays History without importing a Loom or invoking models or tools. `src/runs/contracts.ts` owns continuation eligibility. See `test/loops.test.mjs`, `test/corrections.test.mjs` and `test/project.test.mjs`.

### Transactions and replay

- `src/data.ts` owns connection and Store lifetimes. `src/persistence/` owns schema upgrades, transactions and the scheduling claim.
- `src/runs/records.ts` commits the unique request receipt, initial Run, creation fact and any shared-directory warning together. Later mutations commit their History facts, projections and state revisions together. Local subscribers wake after commit.
- `src/runs/queries.ts` reads current projections. Each question has one indexed row. State updates carry the changed question, file or execution. `src/runs/rebuild.ts` reconstructs the Run, Executions and state from History without invoking Loom code.
- `src/runs/state/` reads a snapshot and its History position in one transaction. `src/runs/history/query.ts` keeps the original upper bound across pages. Pass the snapshot cursor as `through` on the first `history` request to read exactly the facts available at that position. Each event has its own resume cursor, including facts that leave the state revision unchanged.

### Verification

Use `test/kernel-upgrade.test.mjs` for cross-process handoff and rollback, `test/pause.test.mjs` for stopping attempts, `test/workflow-ask.test.mjs` for durable waits, `test/recorded-history.test.mjs` for historical reads and `test/store-migration.test.mjs` for installation and data changes.

`bun run --cwd packages/kernel test` builds Kernel and runs its package tests. Use `test/storage.test.mjs` for indexed lookups, question deltas, bounded pages and replay. Use `test/persistence.test.mjs` and `test/recovery.test.mjs` for database isolation and host interruption. `test/protocol.test.mjs` exercises HTTP response and event decoding. State merge tests also consume `test/fixtures/run-state-merge.json` at the repository root.

`bun run verify` checks the workspace and exercises installed npm archives in `test/e2e/npm/` with scripted model replies. See [development and verification](../../docs/maintainers/development.md#test-scope) for archive reuse, supported Node versions and separate live-provider checks.
