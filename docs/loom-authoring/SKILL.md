---
name: loom-authoring
description: Develop and review Intloom Loom packages. Use when creating, changing, checking or testing standalone or project Looms, public entries, Code, Agent, Workflow, schemas, resources or user-facing documentation.
license: Apache-2.0
compatibility: Requires access to these reference files, a supported Node.js runtime, a package manager and compatible Intloom SDK/CLI/Kernel versions. Read references/status.md before executing examples.
---

# Author an Intloom Loom

This is a coding-agent workflow, not a runtime Agent definition or a Skill that every Loom must include. Follow the user's scope and the repository's instructions. This file grants no permission to install globally, publish, change accounts, commit or push.

## Load only the relevant reference

Read [implementation status](references/status.md) first. Then consult the references needed for the task:

- [Package and declaration](references/package.md): metadata, public input, dependency ownership, README and resources.
- [Code, Agent and Workflow](references/components.md): definition semantics, schemas, step control and data flow.
- [Execution model](references/runtime.md): package resolution, Run/Execution boundaries, directories, results and recovery.
- [Authoring and verification](references/authoring.md): a minimal design example, CLI commands and delivery checks.

These references are the canonical contract shared with the human documentation. Do not copy a second definition into this skill or infer new APIs from legacy tutorials.

## Workflow

### 1. Confirm the capability and support

Identify the user's input, expected business result/files, external services, permissions and required working directory. Reuse clear requirements; ask only about genuine ambiguity.

List the operations users can start independently. Choose a standalone Loom or `usage: project` according to where its business data belongs. For each operation, define valid and invalid inputs, expected results, existing-file behavior and what a retry may repeat.

Check the installed SDK declarations and CLI/Kernel support against the status reference. If the target contract is unavailable, report the missing framework support. Do not disguise it with copied SDK types, `as any`, `@ts-ignore`, old declarations, compatibility wrappers or stale build output. Write source-only material only when the user explicitly requests that scope.

### 2. Choose the smallest complete design

Use Code for ordinary business logic, Agent for model work and Workflow for orchestration. Keep helpers inside the owning execution. Do not add an Agent/Skill, extra tools, schemas or demonstration scripts solely to show framework features.

Keep `entry` for one operation. For a toolkit, use [named entries](references/package.md#named-entries) with stable IDs in `entries`. Each Run selects one operation. Use sequential Workflow Steps for dependent work. Check model requirements across all branches and loop Steps of the chosen entry. Keep content selection, conflict handling, data compatibility and idempotency in the Loom.

For Code and Agent, use `entry({ component, inputSchema, mapInput })` to associate the public schema and optional adapter with the target. For a Workflow, require `workflow({ inputSchema, outputSchema })`. Use statically describable JSON schemas, including `z.strictObject()` for objects. The entry inherits both contracts and can add `inputHints`. Put conversions inside the Workflow. See [Workflow and Step](references/components.md#workflow-and-step).

Use `.step(name, ask(request))` for a decision that must survive a restart. Give a Code question a stable `key` for the same business decision across retries. Use idempotent operations when effects may repeat.

Use `.step(name, component, options?)` and `.map(name, transform)`. Pass JSON directly; return `null` explicitly for no payload. Use a domain union for rejection, `route` for a forward decision and exceptions for failure. Names match `^[A-Za-z][A-Za-z0-9]*$`. Compose built Workflows in the same Loom and nest sequential `forEach` or bounded `repeat` where needed. Check all exits against `outputSchema`.

Keep shared data readable by default. If the new release requires a data conversion, append to [shared Store migrations](references/package.md#shared-store-migrations), preserve earlier versions and verify upgrades on isolated data. Never migrate live user data as a build check.

SDK owns shared semantic definition reading; hosts own file resolution/import and execution environments. Compiler acceptance is a current-environment load check, not independent installation or Kernel business execution. Use the runtime reference for ordinary CLI use of local builds and the status reference for unavailable APIs. Do not implement a second loader, Runtime or test framework while authoring a Loom.

### 3. Write the package for its users

Write package/YAML descriptions and README for the person using the Loom: purpose, input, result, prerequisites and relevant limitations. Put SDK/build instructions and implementation evidence in developer documentation, not in that README. Keep any availability notice understandable to a user.

Declare actual JavaScript and public-declaration dependencies. A project-local CLI is a development tool that declares its own Compiler and Kernel dependencies; it is not a runtime Loom dependency. Keep authentication files and secrets out of source, resources, output and logs.

### 4. Implement without changing contracts

Keep module top-level code limited to definitions. Put business I/O in execution functions, validate external responses at their boundary and respect cancellation. Do not parse the same selected input schema again inside `fn` or manufacture runtime duration/token totals.

Preserve unrelated work and agreed package identities/versions. A request to document or author a Loom does not authorize framework redesign, default installation changes or publication.

### 5. Check, build and verify

`intloom loom init [DIR]` creates a minimal Code entry. Replace the placeholder in `main.ts` before running it. Add `--usage project` for a project-only Loom. Run `intloom loom inspect [DIR] [--entry ID] [--json]` to check the graph and model paths without replacing `dist/` or starting a Run. `intloom loom build` checks declarations, TypeScript, dependencies, components and resources before replacing `dist/`. Failed preparation leaves previous output in place.

Inspect `intloom loom info ./dist --json` and the intended entry's inputs. For a project-only Loom, follow the [local project test](references/authoring.md#test-a-project-only-loom) with an isolated Intloom project. For multiple entries, specify `--entry ID` in every scripted submission. Keep the receipt, use `intloom wait RUN_ID --json` and inspect the reason, history, result and actual file contents before moving on.

For an authorized Run, use `intloom run --source DIR --wait` to build and run the current source. A project-only Loom requires `--project ROOT` with a matching binding. To run an existing build, pass its directory or `--package NAME` for an installed package. Positional targets prefer a matching local path. A standalone name or exact version can request [installation in the data directory](../../apps/cli/README.md#run-a-loom). An exact version keeps the current default. Running can invoke services or write files.

Follow the verification reference: types/definitions, deterministic business tests, fresh output, independent archive/declaration consumption and actual compatible Kernel execution are separate evidence. Live model/service and platform verification must be reported separately. Check the package's user README and included files as part of the actual output.

Do not invent publish/serve/history/continuation commands or silently call npm because it would complete a proposed workflow. Use only the documented `--json` output for automation. Actual release/account/commit/push actions require explicit user authorization.

### 6. Report the outcome accurately

List what changed, which commands/tests actually ran, what they covered and what remains unsupported or unverified. Distinguish cached results, raw function tests, types, package consumers and real Runs. Never claim success from an old `dist/` after a failed build.
