# Execution model

This page records agreed runtime responsibilities. The current implementation does not yet provide the complete model; see [implementation status](status.md) before attempting a RUN.

## Boundaries and ownership

- Kernel coordinates RUN lifecycle, actual package binding, capabilities, resources, cancellation and execution facts.
- A Loom invocation creates a RUN. All same-package Workflows belong to that RUN.
- Actual Code or Agent execution creates an EXE. Workflow coordination and step transformations do not create their own EXEs.
- A cross-Loom call invokes the target's public entry and creates a child RUN. The child owns its progress, terminal facts and file artifacts; the parent holds a dependency reference.
- Code helpers are ordinary function calls within the existing execution, not dynamically scheduled child EXEs. The author context has no `context.exec`.

## Package discovery and dependencies

Loom package identity and installation belong to npm and `package.json`. The author declares `usage: project` only when the Loom must run in a project; omission makes it a standalone Loom. Either kind may be installed globally. Kernel discovers global Loom metadata in the one npm global modules directory supplied by the host. It checks project packages only for an explicitly selected directory and loads author modules on demand, not during discovery.

A project is identified by its own `intloom.json`, not an ancestor's configuration, a `package.json`, or a directory selected for output. Its `looms` map enables project Looms and limits their runtime versions:

```json
{
  "schemaVersion": "0.6",
  "looms": {
    "@example/project-loom": "^1.2.0"
  }
}
```

The values use npm's semantic version matching, including exact versions, ranges and `*` (which does not opt in to prereleases). They are not npm install specifiers such as `latest`, file paths or URLs. A project can use a compatible globally installed Loom without a `package.json`. To prefer a local installation, declare the package under that project's `package.json.dependencies` and use npm to install it. Kernel follows Node's normal lookup for that dependency, including hoisted packages. A declaration only under `devDependencies` or `peerDependencies`, or an `optionalDependencies` declaration for the same name, is not supported as its local installation contract.

For a root invocation, an installed project dependency takes precedence. When it is genuinely absent, Kernel may use the same project Loom in the configured global directory. The actual version must meet `looms` and any comparable npm version requirement. A damaged or incompatible local installation is an error, not a reason to run the global one. A non-version npm source requirement needs its actual local installation. Kernel does not install or update packages or resolve registry tags, and checking a version does not reproduce a lockfile.

Binding records the actual identity, version, directory and source separately from the project directory. A global fallback still runs in the selected project. See the [Kernel discovery API](../../../packages/kernel/README.md#npm-loom-discovery) for listing, loading and starting a selected npm Loom. A changed binding requires a new selection, not an automatic switch after collecting input. No package snapshot is taken.

For a future child Loom, resolve from the calling Loom's actual installation tree using normal npm dependency rules. A missing or incompatible child dependency requires installation repair; do not borrow an unrelated global package or select another version from the business working directory. Cross-Loom execution is not implemented.

## Shared definition reading

SDK owns the common semantic core for selecting module exports, classifying/validating definitions, recognizing supported schemas, matching reference kinds and reporting shared failure facts. Compiler and Kernel use the same rules; they do not maintain separate interpretations of a Loom.

Each host still owns actual file resolution, native module import and its environment. SDK does not acquire Node filesystem/process code, a Kernel service or an additional loader package. The hosts create their own function/schema objects; they do not serialize a checked object and restore it in a later process. Common semantics do not guarantee identical future dependency trees, permissions or platform behavior.

The shared SDK readers are:

```ts
readDefinition(namespace, exportName, expectedKind?);
readSchema(namespace, exportName);
```

Both are synchronous semantic readers of an already imported module namespace, not loaders or business-data validators. `readDefinition` selects a Code, Agent or Workflow and can check the expected kind; `readSchema` selects a supported Zod schema without parsing sample data or invoking its refinements/transforms. Business schemas may still be async. Successful reads retain the original value/reference; expected contract failures return an `ok: false` result with diagnostics. Hosts add file/source locations and handle native import failures. There is no automatic fallback from a missing named export to another export.

Compiler's artifact acceptance proves that prepared output can be loaded/interpreted in its **current environment**, alongside its declaration/type/resource checks. It does not install the package independently, open Kernel or invoke business functions/models. Preparation discovers definitions in a fresh process, completes the manifest/resources and loads the final prepared package in a second fresh process using the generated references. See [authoring](authoring.md#4-check-and-build) for the full check/build flow.

Kernel's `loadLocalLoom({ directory })` binds a compiled standalone local package in place without installing, compiling source or creating a RUN/EXE. It returns the Loom reference, display information and `input`: the default/custom input kind and a JSON Schema input hint when Zod can express it. `loadLoom` provides the same input description for an npm source. The hint is not authoritative validation; unrepresentable effects do not prevent loading. A caller supplies the input value to `startRun`, and Kernel validates it. The future CLI and App own input collection and presentation, not business-schema execution. See the [Kernel API](../../../packages/kernel/README.md#code-runs) for the available library path.

Build and local use are explicit separate operations. A local load targets the selected artifact, not author source or a Compiler scratch directory, and does not claim that the latest source was built. Local Looms follow the existing data-root, work-directory, history, Store, authorization and cleanup mechanisms; no dedicated development data root or separate test-directory policy is introduced.

For a given Loom, the canonical real build-directory path identifies its stable local source. Clients visibly distinguish that local source from a released package and show the actual package name/version and local location. The same Loom rebuilt at the same path reuses its local entry, Store and history grouping; different local paths remain distinct even when package names/versions are equal. Local and released identities do not share their implicit Loom-owned data merely because the npm name matches. No manual name per build, artifact-content hash, build counter, snapshot or automatic data reset is required.

Keep the original package name/version in source, build metadata and `context.loom`; the local marker belongs to host source identity, not to a rewritten npm package. A RUN records the actual package/version/location/source observed for that invocation. Without content fingerprints or snapshots, history does not prove which exact bytes were present across same-version rebuilds, and an overwritten build cannot be recovered from its old RUN record.

CLI/App ordinary run integration and manual per-Loom data clearing are not implemented. Rebuilding does not clear data. See [status](status.md) before relying on client, project-discovery or recovery features.

## Directories and authorization

Package source, project directory, business `workDir` and Kernel `dataDir` are different responsibilities. A global npm installation directory is never the default business working directory, and a service process's current directory is not implicitly the client's requested directory.

- A project Loom is bound to its selected project's real root, regardless of where it is installed. Passing a different working directory is an error, not permission to switch projects or fall back globally.
- A standalone Loom can use an explicitly selected working directory. Using a project as its output directory does not switch its package or give it project permissions.
- With `requireWorkDir` omitted or `false` and no selected directory, Kernel uses a persistent working directory for the bound Loom source. A RUN has a separate temporary directory.
- With `requireWorkDir: true`, the caller must select a directory or explicitly supply a project directory. An automatically allocated directory does not satisfy that requirement.
- A child Loom inherits the parent working directory by default and has its own managed temporary directory and Loom Store. Explicit child-directory option syntax is not yet finalized.

Artifact paths are relative to the bound working directory. Temporary files are for short-lived execution, not persistent handoffs. Cleaning a child temporary directory does not delete a shared business directory or the parent's materials.

Finding or resolving a path is not authorization. Kernel grants read access to caller-selected input files or directories for the RUN. Custom input values do not select those resources on their own. An external directory selected only for output permits non-overwriting `storage` writes, not reading or changing existing files. For a confirmed project RUN, managed tools allow ordinary reads, creation and edits within the real project root. Removal, modification of `intloom.json`, commands and access outside the project are not part of that default. The project configuration cannot grant permission. Kernel reports sharing an external directory with another Loom; this does not share grants or transfer ownership. The internal data root and its subdirectories cannot be selected as `workDir`.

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

Kernel captures its own environment when starting or continuing a RUN and supplies it to Code as `context.runtime`. Code execution separately records its actual worker-process projection after that executable and its settings are effective. The current Agent adapter invokes the model in the Kernel host process, so an Agent EXE records that host as its actual runtime rather than the Workflow coordination worker. Comparing the two projections explains differences caused by `nodePath`, architecture or execution settings; one must not be substituted for the other. Subsequent reads use their recorded snapshots, not live probes or clock APIs.

The EXE diagnostic context is an explicit minimal projection: the supplied Kernel/Loom information and Kernel runtime snapshot, plus a separate actual execution runtime snapshot. It is persisted as `ExecutionRecord.metadata`, with `context: { kernel, loom, runtime }` and the separate actual `runtime`. Existing execution association/input data retains its owner; directories are obtained from the associated RUN rather than copied into runtime information. Do not serialize the entire CodeContext, cancellation signal, methods, resource handles or raw environment. Diagnostic metadata stays separate from the author's business `value` and output schema.

Kernel records the metadata when it creates the EXE, before calling author Code or the Agent adapter, rather than waiting for success. Failure, cancellation and process crashes retain already-known metadata. Input preparation that never creates an EXE does not invent one for diagnostics. The low-level data API only records facts supplied by its caller; metadata may be absent from such manually supplied or earlier records rather than fabricated from a later environment.

No username, hostname, home path, IP, PID, credentials, tokens, raw `process.env` or complete `process.versions` object belongs in this projection. Existing execution identity/directories, Kernel/Loom versions, capabilities and runtime observations keep their own contracts and are not duplicated here.

Execution settings and environment information are separate responsibilities: configuration determines the environment; the Kernel and Code projections each report their own effective values and cannot change them. This contract does not itself change environment-variable inheritance or define an automatic host-locale forwarding policy. It does not change service timeouts or Kernel scheduling; CLI/App own waiting feedback.

The dedicated runtime-information collector is used in each process at the appropriate boundary. Code receives a frozen Kernel runtime snapshot, with readonly SDK fields/reference. Hello consumes that supplied locale/timezone; a Code worker's configured timezone can still differ and remains visible in EXE diagnostics.

CodeContext is the author-facing integration target. Workflow coordination does not create its own EXE, and model prompts do not receive the internal diagnostic envelope. This does not establish that a CLI/App run interface or a release has been verified.

### Internal EXE result envelope

Kernel wraps actual Code and Agent invocations in one internal result shape: `{ result, value?, metadata, agent? }`. `result` carries technical success/failure/cancellation; `value` is the validated business return when present; `metadata` is the diagnostic projection; optional `agent` facts contain the model/usage information collected by Kernel. Preparation failures before invocation are RUN failures, not fabricated EXE results.

Loom authors do not return, import, unwrap or validate this envelope. `fn` returns its business value or throws an ordinary error. Its output schema sees only that business value, and Workflow output transforms likewise receive the business value, not Kernel metadata. An absent value remains distinct from `null`, `false`, zero or empty text. Failure/cancellation envelopes do not turn late or unvalidated data into a business value.

The runtime persists metadata once at EXE creation. Completion records keep the technical result, optional business value and Agent facts; they do not duplicate the metadata snapshot. `getExecution`/`listExecutions` return the record containing both. The thin Executor still invokes the prepared function without owning author Schema policy, RUN state or metadata collection. This envelope does not change Workflow business `next/data/error` semantics or introduce new RUN state/result read APIs.

An Agent EXE may have several model rounds and Code tool calls. The host model adapter does not execute author Code itself: it asks the managed execution process to invoke the declared tool within the existing RUN's permissions. Kernel records a tool call when it starts handling it and settles that record with its observed outcome. `getExecution` exposes the current `toolCalls` and `listEvents` exposes changes, without keeping the full arguments or tool result bodies. A rejected request is not a successful Code call; activity left open at interruption is not marked successful on finalization. These records do not replay model reasoning or restore an interrupted call.

### RUN state, updates and results

Hosts can read state, follow changes and independently wait for the terminal result:

| Operation | Responsibility |
| --- | --- |
| `getRunState(runId)` | Current complete execution-state snapshot and a matching event cursor, for running or terminal RUNs |
| `observeRunState(runId, { cursor, signal? })` | Ordered state changes across explicit continuation of the same RUN; see the [Kernel consumer example](../../../packages/kernel/README.md#following-the-state-of-one-run) |
| `listRunJournal(runId, options?)`, `getRunJournal(journalId)` | Read ordered facts and open a selected entry's historical detail; see [history and results](../../../packages/kernel/README.md#reading-history-and-results) |
| `getRunResult(runId)` | Immediately distinguish a missing RUN, a result not yet ready, and a ready result |
| `waitRun(runId)` | Wait for the terminal result, including business value and confirmed files, independent of state display |

RunState is Kernel execution state, not the author's business `state`. It covers lifecycle/conclusion, source/identity, necessary invocation/progress/interaction/diagnostic information and result availability; it is not a dump of all historical events or business result bodies. The snapshot and cursor must describe the same consistent read point. Clients then resume after that cursor and apply typed changes to the matching part of their local state.

The RUN terminal result has a task-level `value` and `files`; flat Workflow terminal commits supply that value.

State events need the relevant changed data, not merely an execution ID that forces a refetch. Business result bodies do not travel through the state stream. On completion, a result-available notification enables a separate result read. A reconnect resumes from the last applied cursor; explicit replay gaps may require a fresh snapshot, not every ordinary event.

`resultReady` distinguishes an unfinished RUN from a legitimate `void` business return. Confirmed file changes from a failed/cancelled RUN remain real facts. Workflow business values come from terminal Step commits, not the last EXE; project current outputs are not fabricated as this RUN's writes.

The initial timing choice is T1: derive RUN/phase/EXE-record spans from existing timestamps and phase events, without adding internal fn/schema/tool timing. A recorded EXE span is not pure fn or CPU time. In-progress elapsed display must distinguish an observation time from the last record update, and must not cause a server write/event every second. New timing-read fields remain to be finalized with the state/result projections.

### Business values and observations

Code returns its direct business value. An Agent EXE keeps the validated text or structured result; the Agent entry's RUN exposes that result as `{ data: result }`. A Workflow uses its terminal Step result. Runtime consumes these according to the entry kind rather than guessing meaning from coincidentally named fields.

Runtime separately owns task state, file references, elapsed time, model usage and execution history. `waitRun` exposes the business `value` independently of the technical result and `files`. The file list contains confirmed Storage writes, including on failure or cancellation. A Loom must not calculate framework totals, construct client URLs, or return a fabricated Kernel result envelope. Clients own presentation.

A parent receives child business results after the child's runtime finalization. Child file references can be exposed in a readonly output-phase `step.childRun` view; its precise fields are not yet finalized. File references identify paths, not immutable historical file contents.

## Code invocation preparation

After the Kernel validates its own request/transport structure and resolves a valid actual source and required directories, a requested invocation creates a `preparing` RUN. It can be observed and cancelled while definitions are loaded and the public input schema is evaluated. Invalid basic requests or unavailable sources are startup errors rather than fabricated business RUNs. Merely loading a local entry for selection still does not start a business RUN.

Kernel validates public Code input before starting the actual Code invocation; input failure leaves the preparation failure on the RUN without invoking `fn` or inventing a Code EXE. Successful preparation creates the Code EXE and calls Exec. Kernel validates the returned output before proceeding with transformations or later flow. Kernel owns EXE/RUN conclusions and finalization; Exec does not own business-schema policy or decide task success just because `fn` returned.

An Agent entry likewise stays in `preparing` while its public input and Agent request are prepared. Successful preparation starts one Agent EXE, not a Workflow. Kernel runs the configured model and validates the result before finishing the RUN. Missing model configuration or an unusable input, result schema or tool declaration can fail preparation without a model request or an EXE.

Business data crossing process/persistence boundaries uses plain JSON-compatible values, including Exec's prepared input and raw returned result, with `void` additionally permitted as the absence of a business return. `null`, `false`, zero and empty text remain actual values. This does not imply lossy automatic conversion of arbitrary JavaScript instances or permission to return one and rely on a later schema to fix it.

Kernel call orchestration reuses the managed execution environment: it performs the selected input parse, calls a thin Executor that knows no business schema, then performs the selected output parse. The main Kernel host remains the owner of connections, capabilities and execution facts. This uses neither a second Kernel service nor a per-schema worker.

## Cancellation, errors and recovery

Authors use normal errors and cooperate with cancellation through the supplied signal. Runtime owns task outcome and ignores late results that would advance a cancelled RUN. Returning a Workflow `error` branch is not the same as throwing an execution exception.

Preparation, schema waiting and actual execution share RUN cancellation. Asynchronous parsing does not itself interrupt arbitrary callbacks; the host can terminate the managed process after its cancellation grace period. Closing an observation iterator stops observation only, not the task. There is no schema-specific timeout or retry policy.

Explicit continuation of a supported Workflow uses the same RUN and original working-directory binding. It starts the failed or interrupted Step again, reusing committed steps. It does not restore JavaScript/model state or roll back files and Store operations; a repeated Step can write another file. Code and Agent entries have no continuation: a host can retrieve the original RUN input and start a new RUN.

Continuation loads the original source and checks its identity and recorded Step position. Missing dependencies or an incompatible rebuild may require a new RUN; there are no old code snapshots. After an interruption the host must confirm that earlier processes stopped before continuing.
