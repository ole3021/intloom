# Implementation status

This page owns the distinction between the current agreed Loom contract and available framework behavior. Other authoring pages describe the contract; they do not certify an installation or release.

A Loom with one public Code, Agent or flat Workflow entry can be checked and built with the author CLI and run through the Kernel library. This does not provide a CLI or desktop runner, nested Workflows or cross-Loom calls.

## Contract versus implementation

| Area | Current status |
| --- | --- |
| Author declaration | Compiler accepts `0.6`; it does not implicitly upgrade `0.5` |
| Legacy compatibility | The new implementation does not target `0.5` compatibility, migration or old-output recognition; existing development output does not establish a compatibility contract |
| Framework packages | The workspace, SDK, Compiler, Kernel, CLI and active examples carry package version `0.6.0`, with declaration format `0.6`. Local builds and archives are not evidence of publication |
| CLI author commands | `intloom check` and `intloom build` exist and delegate to Compiler; `--details` exists |
| Public input | Each entry uses the declared `inputSchema` or the default `LoomInput`. Kernel validates the effective public schema during RUN preparation. Agent entries do not accept attached input resources. |
| Code invocation | Kernel starts a `preparing` RUN, creates a Code EXE after input preparation, and checks inputs and outputs around a thin Exec in a managed process. Raw and final outputs use JSON data or absent/void |
| Runtime source distinction | `context.runtime` supplies Kernel-process information. EXE metadata separately records actual Code-worker or Agent-adapter runtime and the minimal Kernel/Loom context projection before invocation |
| Internal EXE results | Code and Agent invocations use a common Kernel-owned result envelope; author business values/output schemas and Workflow transforms do not see or construct it. Metadata is persisted once on the EXE record |
| RUN state and result reads | `getRunState` and `observeRunState` provide a matching snapshot and state-only updates across continuation. `listRunJournal` lists facts; `getRunJournal` reads historical detail by ID. `getRunResult` reads the current result without waiting; `waitRun` waits for completion. Phase timing summaries and price estimates are not implemented. |
| Unified runtime errors | Kernel owns `LoomError` and its data form. Authors can throw ordinary errors; SDK definition readers return diagnostics |
| Compiler | Shared semantic readers, explicit compiled references, default package documents and two fresh inspection processes are implemented. The load check is not independent installation or a Kernel RUN |
| Build output | Preserved ESM layout, declarations, maps with embedded source, resources and consumer metadata are generated. Source publishing policy stays out of output; npm `private` is preserved |
| Local-build use | Kernel `loadLocalLoom` loads an explicitly selected build in place and provides shareable input information. The same canonical source reuses its data; no per-build fingerprint or automatic reset. CLI/App ordinary run integration is not implemented |
| Manual Loom data clearing | Explicit user/developer management is planned, not triggered by build/reload; exact scope, command and implementation are not finalized |
| Agent entry and Workflow runtime | Agent entries and Agent Steps use the configured host model and one final validated result per Agent EXE. A flat Workflow can combine Code and Agent Steps; only actual Code and Agent invocations create EXEs. |
| Structured Agent results | Kernel uses the projected `resultSchema` as model guidance, decodes the final JSON candidate, and applies the original schema in the managed process. This path does not require the provider's native structured-output mode or repair an invalid reply. |
| Agent Skills and Code tools | Compiler packages explicitly selected Skills and projects same-Loom Code tool parameters. Kernel supplies the selected `SKILL.md` instructions and runs declared Code tools under the existing managed permissions. Packaged resources can be read on demand; Skill scripts are not run automatically. |
| Agent tool records | `getExecution` and `listEvents` expose tool call identity, timing and outcome on the Agent EXE, without retaining full tool arguments or results |
| Workflow recovery and files | Kernel can explicitly continue a failed or interrupted Step, records a Workflow's terminal value, and returns actual non-overwriting Storage writes. Old system databases are refused, not migrated |
| npm Loom discovery | Kernel lists metadata under a host-supplied npm global directory, and loads standalone Looms or project Looms enabled by `intloom.json`. A compatible global package can substitute for a missing local installation; an invalid local one is not replaced. |
| Project RUNs | A project Loom runs at the selected project root with managed default reads and ordinary writes. Project initialization and selection UI, portable model and permission settings, and cross-Loom execution are not implemented. |
| Publishing | The agreed operation starts from the author project and publishes its build contents; publishing policy stays in source and `private: true` prohibits publication. CLI publication and its exact settings/options are not implemented or finalized; actual publication requires separate authorization |

## Hello Loom

Hello uses a private author package with a local CLI development dependency and SDK/Zod consumer dependencies. Its `0.6` declaration, trimmed single-line nickname of 1–50 characters, timed greeting and direct string return work via `intloom check/build` and the Kernel library. The user introduction has simplified/traditional Chinese and English variants. This does not make Hello available in a released IntLoom or expose a CLI `run` command.

## Meeting Notes

Meeting Notes uses the `0.6` flat Workflow with one source (text or a caller-selected file), analysis, drafting, review and at most one revision. The author CLI builds it; the Kernel library runs it with a configured model. Both workspace integration and independent archive checks use scripted model responses through the same adapter and Kernel. These checks do not evaluate a live provider.

## Trip Planner Simple

Trip Planner Simple is an Agent entry with a non-blank prompt and a text response. The author CLI builds it; the Kernel library runs it with a configured model. The archive test uses the same model adapter with scripted responses to run both a fresh local build and an npm-installed copy, and checks their Agent EXE and RUN records. It does not evaluate live trip advice.

## Trip Planner

Trip Planner demonstrates a structured Agent result, a packaged Skill, and a declared Code tool that reads local planning guidance when needed. Archive tests exercise the real Kernel and model adapter with scripted responses. They do not evaluate live travel facts or production model support.

The independent archive checks connect these examples' business results to persisted RUN, EXE, Step and tool records, and distinguish confirmed Storage writes from files already present. See [development and verification](../../maintainers/development.md#test-scope) for the scope of these checks.

## Interfaces still being finalized

Do not invent these details from old code or design sketches:

- Richer file-artifact and final client response contracts. `waitRun` carries business values and actual Storage file facts separately from technical status.
- A general client form model. The Kernel load API supplies input metadata and an optional JSON Schema hint; clients do not run the author's executable schema.
- Agent invocation policies for retries or alternate models, and any additional tool trace or retention options.
- Child RUN artifact-view fields, explicit child-directory options and cross-Loom recovery.
- CLI/App local-build integration, manual data-clearing scope/command, conversational/PATCH integration, richer client input collection and CLI publication. Local validation is ordinary client use of a local source, not a new automated testing product.

## Authoring rule

Before claiming runnable delivery, verify that the installed SDK, Compiler and Kernel support the documented contract. If they do not, report the missing support. Source-only work is acceptable only when explicitly requested and labeled as such in developer delivery evidence; it does not authorize changing framework scope or silently restoring legacy APIs.

Keep user-facing package documentation about the capability and its availability. Keep technical incompatibilities and execution evidence in authoring/maintainer documentation. Update this status with implementation changes and actual verification, not merely because a design example type-strips or a previous output imports.
