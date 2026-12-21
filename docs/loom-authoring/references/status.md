# Implementation status

This page owns the distinction between the current agreed Loom contract and available framework behavior. Other authoring pages describe the contract; they do not certify an installation or release.

This reference covers Intloom `0.7.2`. The CLI and Kernel support Looms with one or more [public entries](package.md#named-entries). Each Run selects one Code, Agent or flat Workflow. Steps run sequentially. Parallel Steps, multi-file transactions, desktop run integration, nested Workflows and cross-Loom calls are unavailable.

## Contract versus implementation

| Area | Current status |
| --- | --- |
| Author declaration | Compiler accepts `0.6` and `0.7`. New source packages use `0.7`. There is no implicit upgrade from `0.5`. |
| Compiled definitions | `artifact.formatVersion` is `1` for `0.6`, `2` for `0.7` with `entry`, and `3` for `0.7` with `entries`. All require a SHA-256 `buildId` over the canonical manifest and delivery inventory. Preview reads this structure without importing business modules. See [distribution](package.md#distribution). |
| Framework packages | SDK, Compiler, Kernel and CLI packages are released independently. Check the installed dependencies when verifying a Loom. |
| Example packages | `@intloom/hello-loom` and `@intloom/meeting-notes` are public npm packages. Both use the CLI for development and depend only on the SDK at runtime. The two Trip Planner examples are private. |
| CLI author commands | `intloom dev init [DIR] [--name PACKAGE] [--project]` creates a Code starter in a new or existing directory. `intloom dev check [directory]` and `intloom dev build [directory]` delegate to Compiler. See the [CLI guide](../../../apps/cli/README.md). |
| CLI runs | The CLI requires Node 26.4.0 or later. `intloom run … --json` returns `runId` and `requestId`. Pass `--entry ID` when several entries exist. `intloom` opens the terminal workspace. Both use protocol `0.16` and control protocol `1`. Later clients can `wait`, read `state`, `answer` a question and read the same `result`. See the [CLI guide](../../../apps/cli/README.md). |
| Entry presentation and delivery | `entry.inputDescription` adds static input hints. Code and Agent entries may use `toEntryOutput(value, input)` after successful execution. A Workflow delivers its terminal Step result. See [public input](package.md#public-input). |
| Public input | A typed `entry({exec, inputSchema, fromEntryInput})` or bare component uses one [public input contract](package.md#public-input). Kernel parses the input and awaits the optional adapter during Run preparation. For Code and Workflow entries, Kernel validates and records attachments separately. The SDK exposes no attachment list in the execution context. Agent entries reject attachments. |
| Code invocation | Kernel starts a `preparing` RUN, creates a Code EXE after input preparation, and checks inputs and outputs around a thin Exec in a managed process. Raw and final outputs use JSON data or absent/void |
| Runtime source distinction | `context.runtime` supplies Kernel-process information. EXE metadata separately records actual Code-worker or Agent-adapter runtime and the minimal Kernel/Loom context projection before invocation |
| Internal EXE results | Code and Agent invocations use a common Kernel-owned result envelope; author business values/output schemas and Workflow transforms do not see or construct it. Metadata is persisted once on the EXE record |
| Run state and outcome | Snapshots, list rows and state changes report `open` or `ended` with a technical reason. `kernel.call("result", { runId })` reads the current Outcome independently of events. The diagnostic server exposes `getRunResult` and `waitRun` for the underlying record. See [Run state, updates and results](runtime.md#run-state-updates-and-results). |
| Business results | SDK `outcome()` and `readLoomOutcome()` support a summary, ordered items with optional paths, and optional JSON data. CLI JSON preserves the complete `RunOutcome`. The local interactive CLI can open a recorded, currently readable file inside the Run's working directory when the user selects it. A business location alone is not a file receipt. |
| Runtime errors | Kernel owns `LoomError` and its data form. Authors can throw ordinary errors; SDK definition readers return issues. |
| Compiler | Both commands compile `.ts` and `.mts` with fixed strict settings, check adapter compatibility and delivered declarations, then inspect selected definitions in two fresh processes. Checking does not run business callbacks or install the package. |
| Build output | Compiler stages ESM, declarations, maps, resources and consumer metadata before switching `dist`. It rejects nested ignore files and empty directories in resource trees. npm `private` is preserved. See [distribution](package.md#distribution). |
| Local-build use | `kernel.call("loadLoom", { directory })` pins a standalone build and its runtime dependencies. `intloom loom info ./dist` can also preview project packages before enablement. Use `intloom project add ./dist --project DIR` to bind one to a working project. See the [local test](authoring.md#test-a-project-loom). |
| Manual Loom data clearing | Explicit user/developer management is planned, not triggered by build/reload; exact scope, command and implementation are not finalized |
| Agent entry and Workflow runtime | Agent entries and Agent Steps use the configured model and produce one validated result per successful Agent EXE. A flat Workflow can combine Code, Agent and question Steps. Each component invocation creates an EXE. Code tools share their Agent's EXE. A question Step has a Step attempt and no EXE. |
| Workflow author types | The fluent builder tracks complete Step results across sequential and forward routes. It checks direct connections, transform inputs and outputs, and schema compatibility. Dynamic routes and actual data are validated during execution. |
| Structured Agent results | Kernel uses the projected `resultSchema` as model guidance, decodes the final JSON candidate, and applies the original schema in the managed process. This path does not require the provider's native structured-output mode or repair an invalid reply. |
| Agent Skills and Code tools | Compiler packages selected Skills and projects same-Loom Code tool parameters. Kernel supplies the selected `SKILL.md` instructions; each declared tool runs in the Run's Context. Skill scripts are not run automatically. |
| Agent model and usage | Kernel [checks every required purpose](../../../packages/kernel/README.md#settings-and-directories) across all entries and conditional Steps before accepting a Run or executing a continuation. Explicit compatibility warnings do not prevent an attempt. Agent EXEs retain reported usage, including zero; missing usage is unknown. |
| Model settings | Commands and the workspace can configure models globally, per project or per standalone Loom. The Agent's `modelPurpose` selects a reference to a connection, model and optional reasoning effort. Agents and Workflow Agent Steps can suggest low, medium or high effort with `modelOptions.reasoningEffort`. A temporary Run or Step selection takes precedence over saved settings and author suggestions. Admission checks the effective choice, authorization and subscription model visibility. |
| Agent tool records | Use `kernel.call("historyDetail", { runId, exeId })` to look up an Agent execution. Check `execution.toolCalls` for any recorded tool calls. History and subscriptions report tool starts and outcomes without retaining full tool arguments or results. |
| Recovery and deliveries | After a crash, the service verifies that workers and managed commands have stopped before settlement. Insufficient evidence keeps the result `not-ready`. A paused Workflow remains open. Kernel upgrades can automatically continue Workflows paused by that upgrade. User pauses and failed Steps require explicit continuation. Files delivered by `fs.write` with `deliver: true` remain in the result even on failure. See [interruption and continuation](../../../packages/kernel/README.md#interruption-and-continuation). |
| Context and questions | Local Looms can use files and commands without Kernel authorization prompts. `context.storage` defaults to Run-scoped KV; `{ scope: "loom" }` selects shared Loom KV. A `context.user.ask` schema can use async refinements and transforms. Code receives the current `exeId` and Workflow `stepName` when applicable. The host submits an answer by `questionId` and can correct an invalid answer under the same ID. |
| Durable questions | A Workflow `ask` Step can wait across restarts. Static definitions support Zod, factories require serializable validation. A Code `key` enables reuse after matching and revalidation. Agent `ask: true` provides the `askUser` tool. Kernel saves the validated answer before continuing. See [questions](components.md#workflow-questions). |
| Installation and discovery | `intloom run NAME` prefers a local path, then a managed default, a global import or npm acquisition. `intloom run NAME@VERSION` keeps the default. `intloom run --package NAME` requires an existing installation. A compatible global package can supply a missing project dependency. Invalid local installations block selection. |
| Shared data | Authors own compatibility. Format `0.7` supports [shared Store migrations](package.md#shared-store-migrations) on a staged copy. Kernel protects earlier open and resumable Runs and keeps the previous Store. |
| Project Runs | `intloom init` initializes an existing root. Use `project add`, `list`, `status` and `remove` to manage project Looms. [Project configuration](../../reference/intloom-json.md) covers npm global installation, path review, project Providers and `.env`. A project Loom runs at the selected root. Prepare business files during a normal Run. Cross-Loom execution is unavailable. |
| Publishing | The agreed operation starts from the author project and publishes its build contents; publishing policy stays in source and `private: true` prohibits publication. CLI publication and its exact settings/options are not implemented or finalized; actual publication requires separate authorization |

## Hello Loom

Hello accepts a single-line nickname of 1–50 Unicode code points after trimming. Its Code entry returns a greeting with local time, nearby weather when available and a short introduction in English, Simplified Chinese or Traditional Chinese. The installed CLI tests cover both a successful weather request and an HTTP 503 response using simulated weather data.

## Meeting Notes

Meeting Notes uses the `0.6` flat Workflow with one source (text or a caller-selected file), analysis, drafting, review and at most one revision. Configure both `default` and `reasoning`. They can reference the same model. The example reuses its writer and reviewer with different Step suggestions. Workspace tests compare the planned and requested effort for all five Agent positions against a loopback service. Archive checks also exercise the Workflow with scripted replies. These tests do not measure live provider quality.

Meeting Notes can complete with an explanation and no document. Read `summary` for the explanation and check the Run's `files` for confirmed writes. When available, `data.delivered` and `data.reason` (`delivered`, `empty_input`, `not_meeting` or `review_failed`) describe the business decision. Older builds can omit `data`. Its absence alone says nothing about delivery.

## Trip Planner Simple

Trip Planner Simple is an Agent entry with a non-blank prompt and a text response. The CLI builds and runs it with a configured model; hosts can also use Kernel directly. The archive test uses the same model adapter with scripted responses to run both a fresh local build and an npm-installed copy, and checks their Agent EXE and RUN records. It does not evaluate live trip advice.

## Trip Planner

Trip Planner demonstrates a structured Agent result, a packaged Skill, and a declared Code tool that reads local planning guidance when needed. Archive tests exercise the real Kernel and model adapter with scripted responses. They do not evaluate live travel facts or production model support.

The independent archive checks connect these examples' business results to persisted Run, EXE, Step and tool records, and distinguish confirmed deliveries from files already present. See [development and verification](../../maintainers/development.md#test-scope) for the scope of these checks.

## Interfaces still being finalized

Do not invent these details from old code or design sketches:

- General client browsing, remote download and opening resources outside the Run's working directory.
- A general client form model. The Kernel load API supplies input metadata and an optional JSON Schema hint; clients do not run the author's executable schema.
- Agent invocation policies for retries or alternate models, and any additional tool trace or retention options.
- Child RUN artifact-view fields, explicit child-directory options and cross-Loom recovery.
- App local-build integration, manual data-clearing scope/command, conversational/PATCH integration, richer client input collection and CLI publication. Local validation is ordinary client use of a local source, not a new automated testing product.

## Authoring rule

Before claiming runnable delivery, verify that the installed SDK, Compiler and Kernel support the documented contract. If they do not, report the missing support. Source-only work is acceptable only when explicitly requested and labeled as such in developer delivery evidence; it does not authorize changing framework scope or silently restoring legacy APIs.

Keep user-facing package documentation about the capability and its availability. Keep technical incompatibilities and execution evidence in authoring/maintainer documentation. Update this status with implementation changes and actual verification, not merely because a design example type-strips or a previous output imports.
