# Execution model

This page records agreed runtime responsibilities. The current implementation does not yet provide the complete model; see [implementation status](status.md) before attempting a RUN.

## Boundaries and ownership

- Kernel coordinates RUN lifecycle, actual package binding, capabilities, resources, cancellation and execution facts.
- Each accepted Loom invocation creates a RUN for one entry. All Steps of its flat Workflow share that RUN and execute sequentially. Separate Runs can overlap.
- Each Code or Agent invocation at an entry or Workflow Step creates an EXE. An Agent's Code tools share that Agent's EXE. Workflow coordination and Step transformations have no EXEs of their own.
- Cross-Loom calls are not implemented. In the proposed model, a call to another Loom's public entry would create a child RUN. The child would own its progress, terminal facts and file artifacts; the parent would hold a dependency reference.
- Code helpers are ordinary function calls within the existing execution, not dynamically scheduled child EXEs. The author context has no `context.exec`.

## Package discovery and dependencies

`package.json` owns package identity. npm distributes packages and resolves dependencies. Intloom manages standalone versions in its data directory. Declare `usage: project` only for a Loom that must run in a project. Kernel still reads global npm metadata from the host's configured directory and checks project packages for an explicitly selected project. Discovery does not load author modules.

A project is identified by its own `intloom.json`, not an ancestor's configuration, a `package.json`, or a directory selected for output. Its `looms` map enables project Looms and limits their runtime versions:

```json
{
  "schemaVersion": "0.6",
  "looms": {
    "@example/project-loom": "^1.2.0"
  }
}
```

For npm, use an exact version, semver range or `*` (which excludes prereleases by default). Kernel prefers an existing installation in the root's `node_modules` even without a `package.json`. A declaration under `dependencies` also enables Node's lookup for hoisted packages. Users manage local installs. If neither a local nor a global copy exists, `intloom project add` can install with `npm install -g --ignore-scripts`. See [installation resolution](../../reference/intloom-json.md#resolve).

For npm sources, the actual version must satisfy `looms` and any comparable npm requirement. A damaged or incompatible local installation blocks global fallback. A non-version npm source requirement needs its actual local installation.

To test a project build, use `intloom project add ../notes/dist`. The CLI resolves the path from the caller's directory and stores a value such as `file:../notes/dist` relative to the real project root. The `project-file` source must be a complete project Loom matching the name and any dependency version range. Invalid builds fail without npm fallback or automatic builds. `project add NAME` rechecks the source. `project add NAME@RANGE` switches to npm. `project remove NAME` disables the package and retains the build and data.

Prepare directories and business files inside an ordinary Run. Enablement can prompt about existing paths identified by Compiler. It does not run the Loom or grant overwrite access. The real project root and package name identify the shared Store across versions and installation sources. Keep enough information in project files to start with a fresh Store after cloning or moving the project.

For a standalone Loom, the [CLI](../../../apps/cli/README.md#run-a-loom) can request an installation when a positional target resolves to a package name. A bare name uses the default or imports a complete global installation before fetching from npm. `NAME@VERSION` can add a version without changing the default. `--package NAME` requires an existing installation. An imported Loom retains the original settings and shared Store even when the npm prefix changes. All managed versions of that name share them.

Binding records the actual identity, version, directory and source separately from the project directory. A global fallback still runs in the selected project. See the [Kernel discovery API](../../../packages/kernel/README.md#npm-loom-discovery) for listing, loading and starting a selected npm Loom. A changed installation requires a fresh selection. Kernel pins a verified copy of the build and its resolved runtime dependencies in the selected data directory. The build ID describes packaged files and structure. The installation ID also covers the resolved dependency tree.

For a future child Loom, resolve from the calling Loom's actual installation tree using normal npm dependency rules. A missing or incompatible child dependency requires installation repair; do not borrow an unrelated global package or select another version from the business working directory. Cross-Loom execution is not implemented.

## Shared definition reading

SDK owns the common semantic core for selecting module exports, classifying/validating definitions, recognizing supported schemas, matching reference kinds and reporting shared failure facts. Compiler and Kernel use the same rules; they do not maintain separate interpretations of a Loom.

Each host still owns actual file resolution, native module import and its environment. SDK does not acquire Node filesystem/process code, a Kernel service or an additional loader package. The hosts create their own function/schema objects; they do not serialize a checked object and restore it in a later process. Common semantics do not guarantee identical future dependency trees, permissions or platform behavior.

The shared SDK readers are:

```ts
readDefinition(namespace, exportName, expectedKind?);
readSchema(namespace, exportName);
readEntryTransform(namespace, exportName);
```

These synchronous readers come from `@intloom/loom-sdk/framework`. `readDefinition` resolves a typed entry or a bare Code, Agent or Workflow and checks the expected kind. `readSchema` and `readEntryTransform` select the public schema and adapter without parsing sample data or running callbacks. Business schemas may still be async. Successful reads retain the original value/reference; expected contract failures return `{ ok: false, issues }`, with a `code`, `message` and logical `path` per issue. Hosts add file/source locations and handle native import failures. There is no automatic fallback from a missing named export to another export.

Compiler's artifact acceptance proves that prepared output can be loaded/interpreted in its **current environment**, alongside its declaration/type/resource checks. It does not install the package independently, open Kernel or invoke business functions/models. Preparation discovers definitions in a fresh process, completes the manifest/resources and loads the final prepared package in a second fresh process using the generated references. See [authoring](authoring.md#4-check-and-build) for the full check/build flow.

An embedded host from `openKernel()` and a local service client use the same operations. `kernel.call("loadLoom", { directory })` selects a built standalone package. Use `{ name }` for a managed default or global package, `{ name, version }` for an exact installation and `{ name, projectDir }` for a project Loom. The response includes the binding in `loom`, display information and input hints for the selected entry. Preview reads the manifest without importing business modules. The caller collects input. The Run process compares the loaded structure with the manifest and evaluates the executable schema during preparation. See the [Kernel API](../../../packages/kernel/README.md#code-runs).

For multiple entries, the initial response lists `entries`. Pass `entryId` to select one and obtain its `input` and `entryKind`. Use the same ID in `startRun`. An unknown or missing selection fails before admission. `loadLoom` with `{ directory, inspectOnly: true }` also previews a project package without enabling it, opening its Store or evaluating project settings. Start it through the project binding.

For standalone local builds, the real build-directory path and Loom name identify the local source. Rebuilding at the same path preserves its Store. A different directory or a managed npm installation has separate data, even at the same version.

Keep the original package name/version in source, build metadata and `context.loom`; the local marker belongs to host source identity, not to a rewritten npm package. A RUN records the actual package/version/location/source observed for that invocation. A same-version rebuild can still change the build ID. For continuation, Kernel verifies the copy pinned for that RUN. If the copy is missing or changed, Kernel refuses to resume.

The [CLI](../../../apps/cli/README.md#run-a-loom) can run a local build or an installed package, collect JSON input, answer questions, read History and explicitly continue an eligible Workflow. It uses the ordinary Kernel service, data root and result contracts. App run integration and manual per-Loom data clearing are not implemented. Rebuilding does not clear data. See [status](status.md) before relying on client or recovery features.

## Directories and local access

Package source, project directory, business `workDir` and Kernel `dataDir` are different responsibilities. A global npm installation directory is never the default business working directory, and a service process's current directory is not implicitly the client's requested directory.

- A project Loom is bound to its selected project's real root, regardless of where it is installed. Passing a different working directory is an error, not permission to switch projects or fall back globally.
- A standalone Run uses the working directory selected for that Run, then a directory saved for that Loom. If neither is set and automatic allocation is allowed, Kernel uses the bound Loom's `runs/<runId>/` directory. Choosing a project as an output directory does not change the package binding.
- With `requireWorkDir: true`, a project root or selected directory is required; automatic allocation cannot satisfy it.
- Each Run has a separate `tempDir`. A future child Loom's directory options are not yet finalized.

Relative delivery paths start in the Run's working directory. Kernel cleans up `tempDir` when the Run closes and retains the working directory. Keep files needed after completion out of `tempDir`.

Trusted local Looms have the user's filesystem and command access. File and command operations run without a Kernel approval prompt and can still fail for ordinary OS reasons. Selected inputs identify resources for the task. A declared permission summary is descriptive. The internal data root and its subdirectories cannot be selected as an external `workDir`. Kernel records when different Looms use the same external working directory.

Workflow preparation resolves standard `LoomInput.files` and file attachments. Files inside `workDir` or a selected folder stay at their original paths. Kernel copies other selected files into the Run and passes the corresponding paths for standard file inputs. Keep referenced folders and files available. Standalone Code retains direct file access. A path in custom JSON stays business data; Kernel cannot infer what to preserve from an arbitrary string.

## Business results and runtime facts

### Execution runtime information

Two implemented projections describe different sources: **`context.runtime` describes the Kernel process environment**, while **EXE diagnostic metadata describes the process that actually invokes the Code or Agent**. Both are readonly information projections, not Kernel services, client-computer profiles, `local-build` markers or raw environment dictionaries. See [status](status.md) for the execution capabilities supported by the current runtime.

| Field | Meaning |
| --- | --- |
| `locale` | Effective locale of the process described by the projection |
| `timeZone` | Effective time-zone identifier of that process |
| `platform` | Operating-system platform of that process |
| `arch` | Process architecture, not a claim about the physical CPU model |
| `nodeVersion` | That process's Node.js version, distinct from the framework package version in `context.kernel.version` |

The shared five-field type shape is:

```ts
interface ExecutionRuntimeInfo {
  readonly locale: string;
  readonly timeZone: string;
  readonly platform: string;
  readonly arch: string;
  readonly nodeVersion: string;
}

// On CodeContext:
// readonly runtime: ExecutionRuntimeInfo;
```

SDK owns the public type/readonly contract. Kernel owns a dedicated module that collects only these values and produces the non-sensitive projection. Context assembly calls a simple information getter without exposing the native collection details in orchestration code. The collector does not manage task state, permissions, storage or business work.

Kernel captures its own environment when starting or continuing a RUN and supplies it to Code as `context.runtime`. Code execution separately records its actual worker-process projection after that executable and its settings are effective. An Agent EXE records the Kernel host where the adapter runs. The built-in adapter delegates communication with the provider to a separate process. Comparing the two projections explains differences caused by `nodePath`, architecture or execution settings; one must not be substituted for the other. Subsequent reads use their recorded snapshots, not live probes or clock APIs.

The EXE diagnostic context is an explicit minimal projection: the supplied Kernel/Loom information and Kernel runtime snapshot, plus a separate actual execution runtime snapshot. It is persisted as `ExeRecord.metadata`, with `context: { kernel, loom, runtime }` and the separate actual `runtime`. Existing execution association/input data retains its owner; directories are obtained from the associated RUN rather than copied into runtime information. Do not serialize the entire CodeContext, cancellation signal, methods, resource handles or raw environment. Diagnostic metadata stays separate from the author's business `value` and output schema.

Kernel records the metadata when it creates the EXE, before calling author Code or the Agent adapter, rather than waiting for success. Failure, cancellation and process crashes retain already-known metadata. Input preparation that never creates an EXE does not invent one for diagnostics. Historical records without metadata remain readable; missing fields are not filled from a later environment.

No username, hostname, home path, IP, PID, credentials, tokens, raw `process.env` or complete `process.versions` object belongs in this projection. Existing execution identity/directories, Kernel/Loom versions, capabilities and runtime observations keep their own contracts and are not duplicated here.

Execution settings and environment information are separate responsibilities: configuration determines the environment; the Kernel and Code projections each report their own effective values and cannot change them. This contract does not itself change environment-variable inheritance or define an automatic host-locale forwarding policy. It does not change service timeouts or Kernel scheduling; CLI/App own waiting feedback.

The dedicated runtime-information collector is used in each process at the appropriate boundary. Code receives a frozen Kernel runtime snapshot, with readonly SDK fields/reference. Hello consumes that supplied locale/timezone; a Code worker's configured timezone can still differ and remains visible in EXE diagnostics.

CodeContext is the author-facing integration target. Workflow coordination does not create its own EXE, and model prompts do not receive the internal diagnostic envelope. This does not establish that a CLI/App run interface or a release has been verified.

### Internal EXE result envelope

Kernel wraps actual Code and Agent invocations in one internal result shape: `{ result, value?, metadata, agent? }`. `result` carries technical success/failure/cancellation; `value` is the validated business return when present; `metadata` is the diagnostic projection; optional `agent` facts contain the model/usage information collected by Kernel. After a RUN is accepted, preparation can fail before any invocation; the failure is recorded on the RUN without creating an EXE.

Loom authors do not return, import, unwrap or validate this envelope. `fn` returns its business value or throws an ordinary error. Its output schema sees only that business value, and Workflow output transforms likewise receive the business value, not Kernel metadata. An absent value remains distinct from `null`, `false`, zero or empty text. Failure/cancellation envelopes do not turn late or unvalidated data into a business value.

The runtime persists metadata once at EXE creation. Completion records keep the technical result, optional business value and Agent facts. Use `kernel.call("historyDetail", { runId, exeId })` to inspect one invocation. A `found` response contains `execution`, including its recorded `metadata` and, once available, `completion`. The Executor invokes the prepared function. Kernel manages schema selection, RUN state and metadata collection.

An Agent EXE may have several model rounds and Code tool calls. The host-side adapter asks the managed execution process to invoke a declared tool in the Run's Context. When present, `execution.toolCalls` lists the calls. History and the Run subscription report each call's start and outcome without retaining full arguments or tool results. Activity left open at interruption is not marked successful. Model usage is reported only when the adapter obtains it.

### RUN state, updates and results

Kernel reports whether this execution has a committed finalization: `{ kind: "open" }` or `{ kind: "ended", reason: "completed" | "failed" | "cancelled" }`. An open RUN may be preparing, waiting for an answer, pausing, paused, cancelling or interrupted. Its phase, pending questions and files are separate facts. Loom code does not receive or set its RUN's technical conclusion.

| Operation | Responsibility |
| --- | --- |
| `kernel.call("state", { runId })` | Returns `not-found` or `found` with a `snapshot` containing `state`, `revision` and a matching event `cursor` |
| `kernel.subscribeRunState(runId, { cursor })` | Ordered notifications after the snapshot cursor, including across continuation. Only events with `updateState` change local state. Options also accept `signal` and `fileDeltas`; see the [Kernel consumer example](../../../packages/kernel/README.md#following-the-state-of-one-run) |
| `kernel.call("history", { runId })` | Reads a page of summaries in commit order. Pass `nextCursor` as `cursor` to continue. Use `kernel.call("historyDetail", { runId, historyId })` for an entry's recorded detail; see [history and results](../../../packages/kernel/README.md#reading-history-and-results) |
| `kernel.call("result", { runId })` | Immediately returns `not-found`, `not-ready`, or `ready` with the current `outcome`, even without a subscription |

`kernel.call("runs", { status: "open" })` filters summaries by status. Use `"ended"` for finished tasks. Record-level methods such as `waitRun` and `getRunResult` belong to the diagnostic server from `@intloom/kernel/diagnostics`. Applications using `openKernel()` read the public outcome through `call("result", …)`.

Kernel persists RunState with the facts needed for continuation, including prepared inputs, committed Step results and accepted answers. The client's `state` view contains lifecycle, identity, progress, interaction, diagnostics and result availability. A snapshot and cursor describe one consistent read point. Clients resume after that cursor and apply typed changes to their local view. Kernel connections, worker handles and credentials stay outside the record.

Business result bodies do not travel through the state stream. A reconnect can read the current Outcome by ID, or continue from the last applied cursor; a replay gap requires a fresh snapshot. Continuing a failed Workflow under the same ID makes it `open` again and the current Outcome `not-ready`. Its earlier finalization stays in History.

Once a result is available, `snapshot.state.elapsedMs` is the difference between `updatedAt` and `createdAt` in milliseconds, including waits and interruptions. During execution, `updatedAt` marks the last update. Use the observation time to display a running clock. An EXE's `createdAt` and `completedAt` bound the recorded invocation, including time spent waiting.

### Business values and observations

`RunOutcome.value` is the Code return, the Agent's validated text or structured return, or the value of the terminal committed Workflow Step's `data` or `error` branch. Kernel removes only its own entry wrapper. Ordinary objects retain their keys; `null`, `false`, `0` and empty strings remain values. With no return, `value` is absent even when the RUN completed.

Clients call `readLoomOutcome(outcome.value)` from the SDK. It recognizes the SDK's `intloom.loom-outcome/v1` format **at the root only** and ignores additional fields in known v1 objects. If it returns `undefined`, show the original text or JSON when a value exists. Unknown formats and malformed display fields do not affect the Run's technical conclusion. See [author-side examples](components.md#returning-a-result-for-people-and-programs).

Kernel separately reports the Run's technical `status`, any technical `error`, confirmed `files` (including writes before failure or cancellation) and `outputs` from checking declared paths. A missing declared file is a check result. Neither that fact nor a business refusal changes a normal completion into a technical failure.

File receipts identify paths. They do not preserve a historical copy of the contents. Cross-Loom execution and the proposed `step.childRun` view are unavailable. Their planned design would expose a child result to the parent only after the child finishes finalization.

## Code invocation preparation

A submission can carry a client-generated request UUID. The [CLI receipt command](../../../apps/cli/README.md#recover-a-submission-receipt) looks up the accepted Run after a lost reply. An absent receipt can appear later. The request ID prevents duplicate acceptance. Repeating an uncommitted Workflow Step can still repeat external effects.

Before creating a RUN, Kernel validates the request, resolves its source and required directories, and checks model purposes across all executable entries and conditional Agent Steps. Missing purposes are returned together without a RUN ID. The effort plan and execution apply only to the selected entry. An accepted RUN starts in `preparing` and can be observed and cancelled while the public input schema is evaluated.

Kernel validates public Code input before starting the actual Code invocation; input failure leaves the preparation failure on the RUN without invoking `fn` or inventing a Code EXE. Successful preparation creates the Code EXE and calls Exec. Kernel validates the returned output before proceeding with transformations or later flow. Kernel owns EXE/RUN conclusions and finalization; Exec does not own business-schema policy or decide task success just because `fn` returned.

An Agent entry likewise stays in `preparing` while its public input and Agent request are prepared. Successful preparation starts one Agent EXE, not a Workflow. Kernel runs the configured model and validates the result before finishing the RUN. An unusable input, result schema or tool declaration can still fail an accepted RUN without a model request or an EXE.

Business data crossing process/persistence boundaries uses plain JSON-compatible values, including Exec's prepared input and raw returned result, with `void` additionally permitted as the absence of a business return. `null`, `false`, zero and empty text remain actual values. This does not imply lossy automatic conversion of arbitrary JavaScript instances or permission to return one and rely on a later schema to fix it.

Kernel call orchestration reuses the managed execution environment: it performs the selected input parse, calls a thin Executor that knows no business schema, then performs the selected output parse. The main Kernel host remains the owner of connections, capabilities and execution facts. This uses neither a second Kernel service nor a per-schema worker.

## Cancellation, errors and recovery

Authors use normal errors and cooperate with cancellation through the supplied signal. Runtime owns task outcome and ignores late results that would advance a cancelled RUN. Returning a Workflow `error` branch is not the same as throwing an execution exception.

Preparation, schema waiting and actual execution share RUN cancellation. Asynchronous parsing does not itself interrupt arbitrary callbacks; the host can terminate the managed process after its cancellation grace period. Closing an observation iterator stops observation only, not the task. There is no schema-specific timeout or retry policy.

Use `pause` on a Workflow to stop its current attempt while keeping the Run open. Kernel waits for the worker and managed commands to stop and preserves temporary material. Cancellation takes priority. A dedicated `ask` Step keeps its question and attempt while waiting. A Code or Agent question inside a terminated invocation needs a new attempt. Standalone Code and Agent entries cannot pause or resume.

Continuation keeps the RUN and verifies the original build, shared data, working directory, inputs and model access. Kernel records the Step position before execution. Only `step.commit` advances the Workflow. An unfinished Code or Agent Step starts another attempt with a new EXE ID and reuses the prepared input when available. Earlier committed results stay in place. JavaScript state and model sessions are lost. File writes, Store changes, charges and external calls can repeat. Use a business idempotency key for effects that must happen once.

Kernel retains model references for paused and waiting Workflows. It records environment variable names only. Supply values again after a restart. If an answer was saved but continuation could not start, resume the original RUN. Do not submit the answer a second time.

Continuation loads the verified copy of the original build and its dependencies that Kernel retained for the RUN. Rebuilding or removing the source directory leaves this copy intact. If the retained copy is missing or changed, Kernel refuses to resume. External inputs and files in the working directory may still change.

After a host crash the local Kernel service checks its old worker and managed command groups. Once it confirms they stopped, it can settle the RUN from recorded facts without loading the original build or invoking a Step. Incomplete stop evidence leaves the result `not-ready`; only an explicit continuation can execute another Step.

During a confirmed upgrade the old Kernel pauses eligible Workflows and terminates standalone Code and Agent executions. The replacement attempts to continue only Workflows paused for this `upgradeId`. A user pause survives the upgrade. A `0.6.x` service can wait for active Runs or terminate them with confirmation.
