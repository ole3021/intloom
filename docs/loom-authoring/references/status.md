# Implementation status

This page owns the distinction between the current agreed Loom contract and available framework behavior. Other authoring pages describe the contract; they do not certify an installation or release.

A Loom with one public Code, Agent or flat Workflow entry can be checked, built and run with the CLI or run through the Kernel library. Desktop run integration, nested Workflows and cross-Loom calls are not implemented.

## Contract versus implementation

| Area | Current status |
| --- | --- |
| Author declaration | Compiler accepts `0.6`; it does not implicitly upgrade `0.5` |
| Compiled definitions | Compiler and Kernel read current tagged definitions, including Code used as a Step or Agent tool. Update and rebuild packages with untagged Code or an input adapter attached to the Agent object; select the exported adapter in `loom.yaml`. |
| Framework packages | The workspace, SDK, Compiler, Kernel, CLI and active examples carry package version `0.6.0`, with declaration format `0.6`. Local builds and archives are not evidence of publication |
| CLI author commands | `intloom check [directory]` and `intloom build [directory]` delegate to Compiler. Text diagnostics and opt-in JSON output are supported; see the [CLI guide](../../../apps/cli/README.md). |
| CLI runs | `intloom run` selects an explicit built directory or npm-installed package and uses Kernel for execution, persistence, interactive questions and cancellation. JSON input/output are supported. It does not automatically build, install, publish or resume previous Runs. |
| Public input | Each entry uses the declared `inputSchema` or the default `LoomInput`. Kernel validates the effective public schema during RUN preparation. Agent entries do not accept attached input resources. |
| Code invocation | Kernel starts a `preparing` RUN, creates a Code EXE after input preparation, and checks inputs and outputs around a thin Exec in a managed process. Raw and final outputs use JSON data or absent/void |
| Runtime source distinction | `context.runtime` supplies Kernel-process information. EXE metadata separately records actual Code-worker or Agent-adapter runtime and the minimal Kernel/Loom context projection before invocation |
| Internal EXE results | Code and Agent invocations use a common Kernel-owned result envelope; author business values/output schemas and Workflow transforms do not see or construct it. Metadata is persisted once on the EXE record |
| Run state and result reads | `getRunState` returns a snapshot and cursor. `subscribeRunState` follows from that cursor; events carry a History summary and may include `updateState`. `listHistory(runId)` reads every summary; `getHistoryEntry(historyId)` returns its detail. `getRunResult` distinguishes `not-found`, `not-ready` and `ready`. `waitRun` is a test helper. |
| Runtime errors | Kernel owns `LoomError` and its data form. Authors can throw ordinary errors; SDK definition readers return issues. |
| Compiler | Shared semantic readers, explicit compiled references, default package documents and two fresh inspection processes are implemented. The load check is not independent installation or a Kernel RUN |
| Build output | Preserved ESM layout, declarations, maps with embedded source, resources and consumer metadata are generated. Both author commands check the [packaged entry's public types](package.md#distribution). Source publishing policy stays out of output; npm `private` is preserved |
| Local-build use | `loadLoom({ directory })` loads a selected standalone build in place and describes its input. CLI run uses this same path. Rebuilding the same canonical source retains its Loom-scoped data. App run integration is not implemented. |
| Manual Loom data clearing | Explicit user/developer management is planned, not triggered by build/reload; exact scope, command and implementation are not finalized |
| Agent entry and Workflow runtime | Agent entries and Agent Steps use the configured host model and one final validated result per Agent EXE. A flat Workflow can combine Code and Agent Steps; only actual Code and Agent invocations create EXEs. |
| Workflow author types | `workflow().step(name, options).build()` supports an arbitrary sequence of steps. Later callbacks infer the committed result of each earlier step, including async output transformations; branches can leave an earlier result absent. `workflow(schema)` types the public input independently of the first Step's incoming value. |
| Structured Agent results | Kernel uses the projected `resultSchema` as model guidance, decodes the final JSON candidate, and applies the original schema in the managed process. This path does not require the provider's native structured-output mode or repair an invalid reply. |
| Agent Skills and Code tools | Compiler packages selected Skills and projects same-Loom Code tool parameters. Kernel supplies the selected `SKILL.md` instructions; each declared tool runs in the Run's Context. Skill scripts are not run automatically. |
| Agent model and usage | The host selects models for the default purpose and three `thinking` levels. Explicit compatibility warnings do not prevent an attempt. Agent EXEs retain reported usage, including zero; missing usage is unknown. |
| Agent tool records | `getExe` retains `toolCalls`; History and subscriptions report tool starts and outcomes without retaining full tool arguments or results. |
| Recovery and deliveries | A failed or interrupted Workflow can continue from a Step; only committed Steps advance. Files confirmed by `fs.save` remain in the result even on failure. Code and Agent entries can be finalized after interruption from their durable facts. See [interruption and continuation](../../../packages/kernel/README.md#interruption-and-continuation). |
| Context and questions | Local Looms can use files and commands without Kernel authorization prompts. `context.storage` defaults to Run-scoped KV; `{ scope: "loom" }` selects shared Loom KV. Authors ask business questions with `context.user.ask`; the host submits an answer by `questionId` and can correct an invalid answer. |
| npm Loom discovery | Kernel lists metadata under a host-supplied npm global directory, and loads standalone Looms or project Looms enabled by `intloom.json`. A compatible global package can substitute for a missing local installation; an invalid local one is not replaced. |
| Project Runs | A project Loom runs at its project root. The host can replace saved settings separately for a project or a standalone Loom. Project initialization and selection UI and cross-Loom execution are not implemented. |
| Publishing | The agreed operation starts from the author project and publishes its build contents; publishing policy stays in source and `private: true` prohibits publication. CLI publication and its exact settings/options are not implemented or finalized; actual publication requires separate authorization |

## Hello Loom

Hello uses a private author package with a local CLI development dependency and SDK/Zod consumer dependencies. Its `0.6` declaration, trimmed single-line nickname of 1–50 characters, timed greeting and direct string return work via `intloom check/build/run` and the Kernel library. The user introduction has simplified/traditional Chinese and English variants. This does not make Hello available in a released IntLoom.

## Meeting Notes

Meeting Notes uses the `0.6` flat Workflow with one source (text or a caller-selected file), analysis, drafting, review and at most one revision. The CLI builds and runs it with a configured model; hosts can also use Kernel directly. Both workspace integration and independent archive checks use scripted model responses through the same adapter and Kernel. These checks do not evaluate a live provider.

## Trip Planner Simple

Trip Planner Simple is an Agent entry with a non-blank prompt and a text response. The CLI builds and runs it with a configured model; hosts can also use Kernel directly. The archive test uses the same model adapter with scripted responses to run both a fresh local build and an npm-installed copy, and checks their Agent EXE and RUN records. It does not evaluate live trip advice.

## Trip Planner

Trip Planner demonstrates a structured Agent result, a packaged Skill, and a declared Code tool that reads local planning guidance when needed. Archive tests exercise the real Kernel and model adapter with scripted responses. They do not evaluate live travel facts or production model support.

The independent archive checks connect these examples' business results to persisted Run, EXE, Step and tool records, and distinguish confirmed deliveries from files already present. See [development and verification](../../maintainers/development.md#test-scope) for the scope of these checks.

## Interfaces still being finalized

Do not invent these details from old code or design sketches:

- Richer file-artifact and final client response contracts. `RunResult` carries business values and confirmed file writes separately from technical status.
- A general client form model. The Kernel load API supplies input metadata and an optional JSON Schema hint; clients do not run the author's executable schema.
- Agent invocation policies for retries or alternate models, and any additional tool trace or retention options.
- Child RUN artifact-view fields, explicit child-directory options and cross-Loom recovery.
- App local-build integration, CLI history/continuation commands, manual data-clearing scope/command, conversational/PATCH integration, richer client input collection and CLI publication. Local validation is ordinary client use of a local source, not a new automated testing product.

## Authoring rule

Before claiming runnable delivery, verify that the installed SDK, Compiler and Kernel support the documented contract. If they do not, report the missing support. Source-only work is acceptable only when explicitly requested and labeled as such in developer delivery evidence; it does not authorize changing framework scope or silently restoring legacy APIs.

Keep user-facing package documentation about the capability and its availability. Keep technical incompatibilities and execution evidence in authoring/maintainer documentation. Update this status with implementation changes and actual verification, not merely because a design example type-strips or a previous output imports.
