# @intloom/kernel

Code, Agent and flat Workflow RUN execution, persistent data, and managed capabilities for IntLoom declaration format `0.6`.

This page documents host APIs. See the [Loom authoring reference](../../docs/loom-authoring/README.md) and its [implementation status](../../docs/loom-authoring/references/status.md) for author contracts and the features that remain pending.

## Code Runs

`openKernel()` opens a scheduling host on macOS or Linux. Each RUN uses a managed Node process for author definitions, transforms and validation. Code and Agent entries invoke one Code or Agent EXE; flat Workflow entries can combine Code and Agent Steps. A root or Step Agent uses the host's configured `agentModel` (a provider/model identifier) in the Kernel process and can call declared same-Loom Code tools in the managed process. Nested Workflows and cross-Loom execution are not enabled.

```ts
import { openKernel } from "@intloom/kernel";

const kernel = await openKernel({ dataDir: "/absolute/intloom-data" });
try {
  const loaded = await kernel.loadLocalLoom({
    directory: "./examples/hello-loom/dist",
  });
  // Inspect loaded.input before collecting the actual input in the host or client.
  const { runId } = await kernel.startRun({
    loom: loaded.loom,
    input: { nickname: "Ada" },
  });
  const result = await kernel.waitRun(runId);
  if (result.execution.status === "succeeded") {
    console.log(result.value);
  }
} finally {
  await kernel.close();
}
```

For interactive Looms, observe and answer while `waitRun` is pending:

```ts
for await (const event of kernel.observeRun(runId)) {
  if (event.type === "interaction" && event.data.status === "pending") {
    // Render event.data and collect a host/user decision.
    // Questions: { status: "answered", value }, { status: "skipped" },
    // or { status: "deferred" }, when the question permits it.
    // Authorization: "once", "run", or "deny".
    await kernel.submitAnswer(event.data.id, answer);
  }
}
```

- `loadLocalLoom({ directory })` checks a standalone built package and reads its input description and permission summary without running a task or installing it. Its `input.kind` is `default` or `custom`; `input.schema`, when present, is a serializable input JSON Schema hint. It does not collect input or execute validation callbacks for presentation. The permission summary can also be inspected as data in the compiled manifest.
- `startRun({ loom, input, inputResources?, workDir?, env? })` accepts an npm or local binding, or a registered package's `{ name, version }`. With a custom schema, Code and Workflow entries can receive user-selected paths separately as `inputResources: { files?, folders? }` to grant their reads. Agent entries do not accept attached input resources. Kernel creates a `preparing` RUN and evaluates its public input schema once; invalid input fails without an EXE. An explicit local rebuild is picked up on the next call without auto-building, renaming or resetting its data.
- `listRuns({ loomId?, phase?, limit?, cursor? })` pages through summaries: `runId`, Loom binding, entry kind, phase, creation/update times, and the terminal `conclusion` status when available. Use `getRun(runId)` for the full record, including input, committed Workflow progress and result. Phases are `preparing`, `running`, `cancelling`, `finalizing`, `finished`.
- `observeRun(runId, { cursor?, signal? })` is an async iterator of persisted events. Every event includes a replay cursor; resume after that event on the same Run, including after reopening. The iterator ends after finished/interrupted history is drained. Aborting or returning the iterator stops observation. `listRunEvents` provides paginated history through both runtime and data APIs.
- `submitAnswer(interactionId, answer)` returns `accepted` or `pending` with retained draft/issues. Executable Zod validators stay in the execution process. The host commits the submitted answer and interaction state together before delivering the decision to the waiting question or authorization request. A failed commit leaves the request open. `accepted` confirms the durable decision; it does not prove the subsequent operation ran. Deferred questions remain waiting.
- `cancelRun(runId, reason?)` requests cancellation. `waitRun(runId)` resolves only after activities stop, cleanup and output checks finish. The default cooperative grace is 2000 ms, configurable with `openKernel({ cancellationGraceMs })`, followed by forced process termination.
- Normal completion waits for managed operations. Code helpers are ordinary function calls inside one EXE. Kernel validates the raw return before delivering an output result. `LoomError` is the Kernel runtime error; recorded failures expose its data form, not a live `Error` instance or raw stack.
- `RunResult.execution.status` is the technical status. `value` is the direct Code return, an Agent entry's `{ data: validatedResult }`, or a Workflow's terminal `{ data }` / `{ error }`. The Agent EXE keeps the unwrapped validated result. An absent value means no business return. `files` are confirmed Storage writes and remain present on failure or cancellation. The older `outputs` view lists available statically declared Code files and is not a Storage write ledger.
- With an Agent `resultSchema`, model instructions describe the required JSON shape. The managed process decodes the final answer and validates it; an invalid candidate does not become a RUN value. See the [Agent contract](../../docs/loom-authoring/references/components.md#agent).
- Cleanup failures preserve an existing failure or cancellation; cleanup failure after business success makes the RUN fail finalization. EXE completion records remain queryable. Agent EXEs record the model and available usage without substituting zero for missing usage.
- Agent EXEs can contain `toolCalls`, and `listEvents` includes matching `tool-call` events. These record call identities, timing and outcomes, not full tool arguments or returns. Calling Code through an Agent does not create another EXE or grant extra file or command access.

### Directories, permissions and environment

For a standalone Loom, Kernel uses a stable, private work directory by default, or accepts an explicitly selected existing external directory. `requireWorkDir: true` requires a selected directory. A project Loom uses the real project root; that root satisfies the requirement. The internal data root and its subdirectories cannot be selected as `workDir`. Kernel emits a `shared-work-dir` event when another Loom already used that external path. The process's cwd matches `workDir`; Kernel removes the RUN's `temp/` after finalization.

Managed file tools read/write the private work and temporary directories and can read caller-selected inputs and own package resources. Selecting an external output directory alone permits only non-overwriting `storage.create`. Confirmed project RUNs use the [project file defaults](../../docs/loom-authoring/references/runtime.md#directories-and-authorization). Authorization interactions identify the actual target and operation; project removal is a separate `remove` action, not an ordinary write. Protected Kernel data is not grantable. Use `context.store` for business KV.

Every managed command requires approval for its command, arguments, cwd and explicit env combination. Denial rejects that tool call with a Kernel error of type `authorization` and can be caught. Command grants may be single-use or reusable within the RUN. Changed arguments, cwd or explicit env require a new grant.

The execution process uses Node built-in permissions: runtime/installation code-loading reads are allowed; direct business file access, child-process creation, Workers and native addons are restricted. This is trusted-code mistake prevention. Approved external commands run with current-user privileges and can access files outside Node's permissions. Ordinary network access remains allowed, including Node versions that require an explicit network permission flag.

The runtime supplies `PATH` and Run-specific `TMPDIR / TMP / TEMP`. `openKernel({ env })` and host `startRun({ env })` explicitly add or override variables; commands also accept explicit `env`. Other host variables, including model credentials and `NODE_OPTIONS`, are not inherited automatically. Runtime environment values are not stored in Run records. Command authorization records include the command's explicit env.

By default the execution Node is `process.execPath`; `nodePath` selects another executable. Development commands use Bun; the execution process requires a supported Node version.

Kernel supplies its own frozen runtime snapshot on [`context.runtime`](../../docs/loom-authoring/references/runtime.md#execution-runtime-information). Each actual invocation separately records `ExecutionRecord.metadata`: `{ context: { kernel, loom, runtime }, runtime }`. The nested context contains the supplied Kernel runtime; the outer runtime is the actual Code worker, or the Kernel host for the current host-side Agent adapter. Both use only locale, timezone, platform, process architecture and Node version. Environment-variable inheritance and client input/presentation behavior are unchanged.

The common [internal EXE result envelope](../../docs/loom-authoring/references/runtime.md#internal-exe-result-envelope) carries technical status, business value and diagnostic metadata without changing author returns. Metadata is stored at EXE creation and remains available through failure/cancellation/crash; completion does not duplicate it. The low-level data API leaves unknown metadata absent rather than claiming it collected an environment.

### Following the state of one RUN

Both `openKernel()` and `openKernelData()` support snapshots and state updates. A client can read from an independent data handle while the scheduling host advances the RUN:

```ts
import { applyRunStateUpdate } from "@intloom/kernel";

let snapshot = await kernel.getRunState(runId);
render(snapshot.state);
for await (const update of kernel.observeRunState(runId, {
  cursor: snapshot.cursor,
  signal, // abort when the client stops watching
})) {
  snapshot = applyRunStateUpdate(snapshot, update);
  render(snapshot.state);
}
```

The snapshot and cursor come from one read transaction. Resume **after the last applied cursor**, including when the RUN changed between reading the snapshot and subscribing. A state subscription follows the RUN across failure, interruption and explicit continuation. It stays open until aborted, returned, disconnected or its data handle closes. `observeRun` remains the finite historical event iterator and has a different cursor scope.

`applyRunStateUpdate` returns a new snapshot, ignores already applied revisions and raises `RunStateGapError` on a missing revision. On a replay gap, take a fresh snapshot; a cursor from a different RUN or view is invalid. Updates carry changed state fields and the affected EXE, not terminal business values. `resultReady` distinguishes an available result from an unfinished RUN, including successful Code with no business return. Read the current result through `getRunResult`, or wait for completion with `waitRun`.

`state.usage` reports known token subtotals per field and how many Agent EXEs reported each field (`reportedBy`); compare with `agentExecutions` to identify incomplete coverage. `elapsedMs` on a finished RUN is wall time since creation, including any interval before continuation.

### Reading history and results

`listRunJournal(runId, { attempt?, executionId?, cursor?, limit? })` pages through committed facts in order. The options are optional. Each summary includes its time and numeric `journalId`. Failures identify the recorded operation and error category; raw inputs, answers, error messages and result bodies are available separately. Filter by a Step attempt (the ID of its start entry) or by EXE to see explicitly linked facts. A continuation can reference its source attempt before a new attempt starts. Old records without links remain in unfiltered history. Use `nextCursor` only with the same RUN, view and filters. `observeRun` and `listRunEvents` retain their existing event format.

`getRunJournal(journalId)` reads the stored detail for one entry, including its `runId`, or returns `undefined` if absent. IDs belong to the data directory. For example, opening an earlier `finished` entry after continuation still returns the result recorded at that time in `detail.data`.

`getRunResult(runId)` does not wait: its `status` is `not-found`, `not-ready`, or `ready` with a `result`. A failed or cancelled RUN has a result after finalization, as does a successful RUN with no business value. Accepting continuation clears the current result until the RUN finishes again. All three reads are available on independent `openKernelData()` handles.

Only Kernel appends execution facts to the RUN Journal. Each fact and its immutable recovery material, current records and state deltas commit in the same transaction; subscribers are notified after commit. New RUNs can be reconstructed from this Journal without executing Loom code. Ordinary reads use the persisted projections. File receipts, interaction requests and answers link to the actual EXE and, when recorded, its Step attempt. Tool call history is scoped to its Agent EXE.

The Journal distinguishes input transforms and schema checks, component calls, Step output handling and routing. A boundary can have a start without a recorded outcome if the process stops. Model usage receipts survive a later rejection of the response, including an incomplete final answer. Missing token counts remain unknown.

### Ownership and interruption

One scheduling host owns a dataDir. Independently opened `openKernelData` and `openStore` handles remain available. Normal `kernel.close()` cancels owned active Runs, waits for finalization, then closes resources.

A child crash is finalized as failure by the live host. After a scheduling-host crash, reopening records interruption while preserving the last phase and process IDs. `waitRun` throws `RunInterruptedError` until disposition. `resumeRun(runId)` explicitly continues a failed Workflow Step using the same RUN and committed progress. For host interruption, use `resumeRun(runId, { processesStopped: true })` only after confirming the old processes stopped. The interrupted Step starts over; existing files are not rolled back and answers to old requests are not redelivered.

`finalizeInterruptedRun(runId, { processesStopped: true })` closes the interrupted RUN. Closing an interrupted Workflow does not require its original build. A previously accepted cancellation stays `cancelled`. If the Workflow's terminal Step was committed, either command finishes from that value without invoking the Step again; cleanup can still fail. Otherwise explicit interruption finalization records a failure. Continuing into another Step requires the original Workflow build. Code and Agent entries must start a new RUN rather than continue the original invocation; `getRun` retains the original input. There is no supervisor guaranteeing process termination after host death.

## npm Loom discovery

Pass the chosen npm environment's global `node_modules` directory as `globalModulesDir`. Kernel reads its top-level package metadata at startup without running npm or author modules. Omit the option for local project and explicit-build use without global discovery. The global list is a startup snapshot; reopen to refresh it. Loading a named Loom checks the files currently installed.

```ts
const kernel = await openKernel({ globalModulesDir });
try {
  const global = await kernel.listLooms();
  const project = await kernel.listLooms({ projectDir });
  const selected = await kernel.loadLoom({ name: "@example/project-loom", projectDir });
  // Display the actual source, version, input and permission scope before starting.
  const { runId } = await kernel.startRun({ loom: selected.loom, input });
  console.log(await kernel.waitRun(runId));
} finally {
  await kernel.close();
}
```

`listLooms` returns metadata or an `unavailable` error per candidate. A global entry with `usage: "project"` needs a selected project even if listed as `available`. `loadLoom` without `projectDir` selects a standalone global Loom. With `projectDir`, it selects an enabled project Loom using [the `intloom.json` rules](../../docs/loom-authoring/references/runtime.md#package-discovery-and-dependencies). It describes input after choosing the actual package, without starting a RUN or copying/registering the package. `startRun` refuses a changed binding so the host can present a new selection.

The npm binding records `npm-project` or `npm-global`, the actual package directory and version, and `projectDir` when selected. The host should submit the project RUN after the user reviews the bound project and its default access. Enabling or listing a Loom does not grant access. npm RUNs keep private Store data by source and project, including when several projects use one global package. Swapping between project and global packages does not move project files or merge private Stores.

## Persistent data

The data APIs run on Node.js using its built-in `node:sqlite`. Development commands use Bun; supported Node versions are listed in `package.json`.

```ts
import { openStore, openKernelData } from "@intloom/kernel";

const store = await openStore("@example/report");
try {
  await store.set("preferences", { language: "en" });
  console.log(await store.get("preferences"));
} finally {
  await store.close();
}

const data = await openKernelData({ dataDir: "/absolute/intloom-data" });
try {
  const installation = await data.registerInstallation({
    directory: "/prepared/npm-project",
    packagePath: "node_modules/@example/report",
    source: "local archive",
  });
  console.log(await data.getInstallation(installation.package));
  console.log(await data.listExecutions({ loomId: installation.package.name }));
} finally {
  await data.close();
}
```

### Store

- `openStore()` opens the global KV Store; `openStore(loomId)` opens a Loom's Store. An optional second argument `{ dataDir }` selects a different root, including `openStore(undefined, { dataDir })` for its global Store.
- The default root is `~/.intloom`. Registered versions share a Store by npm package name. Running a local build uses a different Store bound to the package name and canonical build directory. Rebuilding at that location keeps its Store.
- `get` returns `undefined` for a missing key and preserves stored `null`. `set` replaces the complete value. `delete` also succeeds for missing keys.
- Values must be JSON-compatible plain objects, arrays, strings, finite numbers, booleans or null. Unsupported values, including nested `undefined`, are rejected before writing. Keys use valid UTF-8 strings.
- `list({ prefix?, limit?, cursor? })` returns `{ entries, nextCursor? }`. Prefixes are literal and case-sensitive. Keys sort in UTF-8 binary order; pages default to 100 entries and allow 1–1000. Cursors belong to one Store and prefix, remain usable after reopening, and read current data when each page is requested.
- Each write is atomic. A separate `get` followed by `set` is two operations. SQLite lock contention waits up to one second before rejecting. Database operations are synchronous internally and occupy the calling thread.
- Each `openStore` handle owns its connection and has idempotent `close()`. `data.getStore(loomId?)` lazily reuses Kernel-owned connections and returns only the four KV methods. Closing `data` releases those connections; independently opened handles remain usable.

### Installations and execution facts

`registerInstallation({ directory, packagePath, source? })` copies a **self-contained, prepared installation** into managed storage. `packagePath` is relative to that directory, or `"."` when the Loom itself is the installation root. Include its installed dependencies in the prepared tree. Registration validates package and compiled-manifest identity, declared resource paths and internal links, and records installed dependency names and versions. Modules are loaded by the execution layer, not by registration.

One `name@version` can be registered once per data root. Registration never overwrites it; changed code or dependencies require a new package version. The retained copy is independent of the original prepared directory. Links must resolve inside that prepared tree. Host-side filesystem access remains outside this storage API's controls.

The record APIs store facts supplied by a host:

- Root `createExecution` takes `package`, `kind`, optional JSON `input`, and an explicit association: `{ mode: "chat" }`, `{ mode: "run", runId }` or `{ mode: "patch", runId, patchId }`. It allocates only an execution ID. Child creation takes `parentId` instead of association fields and inherits its parent's package/mode/Run/PATCH binding.
- `completeExecution(id, { result, value? })` records a `succeeded / failed / cancelled` fact and an optional JSON-compatible internal return value. Each execution completes once.
- `getExecution(id)` reads a record; `listExecutions({ loomId?, runId?, mode?, status?, limit?, cursor? })` lists records in registration order. `status: "recorded"` selects records without a completion; it does not imply an active executor.
- `listEvents(id, { limit?, cursor? })` reads ordered `recorded` and `completed` facts. Each state change and corresponding event commit in one transaction. Cursors are query-specific; list limits match Store limits.

These low-level APIs persist supplied facts. EXEs attached to an existing RUN go through Kernel's Journal commit. No execution can be added to a finished RUN; an eligible Workflow must first be explicitly continued. Independent record-only EXEs do not start a RUN. `openKernelData` provides Run/history queries without scheduling.

### Layout and retention

```text
<dataDir>/
  store.sqlite
  system.sqlite
  looms/<encoded-owner>/
    store.sqlite
    installations/<encoded-version>/
    work/  # when Kernel allocates the work directory
    runs/<runId>/
      temp/  # removed after finalization
```

Global KV, system records and each Loom's business KV use separate databases. System format 8 adds immutable Journal recovery material. Close old handles before upgrading. Formats 6 and 7 migrate transactionally: each existing RUN gets a baseline from its current RUN and EXE records. Existing history remains readable; pre-upgrade facts and missing links are not invented. Existing format 7 state cursors are retained. Other incompatible system formats are refused. KV remains schema v1.

## Execution-scoped tools

```ts
import { createToolScope } from "@intloom/kernel";

const tools = createToolScope({ tempDir: "/existing/temporary/root" });
try {
  const waiting = tools.user.ask({ question: "Proceed?", mode: "confirm" });
  const [pending] = tools.interactions.list();
  tools.interactions.submit(pending.id, { status: "answered", value: false });
  console.log(await waiting); // { status: "answered", value: false }
} finally {
  const cleanupFailures = await tools.close();
  console.log(cleanupFailures);
}
```

`createToolScope({ tempDir, signal?, onInteraction?, env?, authorizePath?, authorizeCommand?, onProcess? })` returns `fs / process / user / signal`, an interaction collection, `cancel(reason?)`, `cleanupFailures` and idempotent `close()`. The host provides an existing temporary root and closes the scope after use. Only directories created with `fs.mkdtemp` are owned for automatic removal. Bare scopes provide tool primitives; the runtime supplies authorization callbacks and an explicit environment.

- File operations implement the SDK's strict UTF-8 contract. Writes validate before touching the destination and replace from a sibling temporary file. `stat` defaults to inspecting links; missing paths return `null`.
- Processes execute a command and argument array directly, using scope `env` (or the host environment for a bare scope) plus command overrides. Default combined output capture is 1 MiB. All output is UTF-8 validated, including bytes after truncation. Nonzero exits and launch/timeout/signal outcomes return receipts. Cancellation rejects with a `LoomError` of type `cancelled`. Process groups on POSIX and tree termination on Windows manage descendants; POSIX termination escalates from SIGTERM to SIGKILL after 250 ms. Remaining descendants stop when the command leader exits.
- `cancel()` or an upstream abort blocks new operations, rejects pending questions and stops managed processes. Closing also waits for in-flight file operations, stops processes and removes registered temporary directories. Cleanup can run after cancellation; failures are recorded and returned without replacing a preceding business error.
- `interactions.list()` returns pending/deferred questions. `submit(id, submission)` accepts `answered`, `skipped` or `deferred` submissions. Answer validation errors return `pending` with the same ID, retained draft and issues. Deferred submissions retain waiting; only accepted answers or permitted skips resolve `ask`. `onInteraction` receives initial and updated pending records synchronously. Requests and submissions are validated at this boundary.
Tool scopes keep their interactions and resource bookkeeping in memory. The current CLI exposes authoring commands. See the [SDK implementation](../loom-sdk/README.md) for the public declarations corresponding to these host APIs.

See [development](../../docs/maintainers/development.md) for workspace checks.
