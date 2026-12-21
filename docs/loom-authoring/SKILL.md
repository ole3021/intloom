---
name: loom-authoring
description: Develop and review Intloom Loom packages. Use when creating, changing, checking or reviewing Loom package metadata, declarations, Code, Agent, Workflow, schemas, resources or user-facing documentation.
license: Apache-2.0
compatibility: Requires access to these reference files, a supported Node.js runtime, a package manager and compatible Intloom SDK/CLI/Kernel versions. Read references/status.md before executing examples.
---

# Author an Intloom Loom

This is a coding-agent workflow, not a runtime Agent definition or a Skill that every Loom must include. Follow the user's scope and the repository's instructions. This file grants no permission to install globally, publish, change accounts, commit or push.

## Load only the relevant reference

Read [implementation status](references/status.md) first. Then consult the references needed for the task:

- [Package and declaration](references/package.md): metadata, public input, dependency ownership, README and resources.
- [Code, Agent and Workflow](references/components.md): definition semantics, schemas, step control and data flow.
- [Execution model](references/runtime.md): package resolution, RUN/EXE boundaries, directories, results and recovery.
- [Authoring and verification](references/authoring.md): a minimal design example, CLI commands and delivery checks.

These references are the canonical contract shared with the human documentation. Do not copy a second definition into this skill or infer new APIs from legacy tutorials.

## Workflow

### 1. Confirm the capability and support

Identify the user's input, expected business result/files, external services, permissions and required working directory. Reuse clear requirements; ask only about genuine ambiguity.

Check the installed SDK declarations and CLI/Kernel support against the status reference. If the target contract is unavailable, report the missing framework support. Do not disguise it with copied SDK types, `as any`, `@ts-ignore`, old declarations, compatibility wrappers or stale build output. Write source-only material only when the user explicitly requests that scope.

### 2. Choose the smallest complete design

Use Code for ordinary business logic, Agent for model work and Workflow for orchestration. Keep helpers inside the owning execution. Do not add an Agent/Skill, extra tools, schemas or demonstration scripts solely to show framework features.

Use `entry({ exec, inputSchema, fromEntryInput })` to keep the public schema, optional adapter and target together. For a Workflow, put the schema on `workflow(schema)` so the Steps infer the public input. Declare each boundary once. Return Code business values directly and adapt Workflow results at Step boundaries. Leave host model/framework binding and runtime facts to Kernel.

Use `0.7` for dedicated Workflow questions, opt-in Agent questions and shared Store migrations. Use an `ask` Step for a decision that must survive a restart. Give a Code question a stable `key` only when it identifies the same business decision across retries. Plan for an unfinished Step to run again. Use idempotent writes where required.

Keep shared data readable by default. If the new release requires a data conversion, append to [shared Store migrations](references/package.md#shared-store-migrations), preserve earlier versions and verify upgrades on isolated data. Never migrate live user data as a build check.

SDK owns shared semantic definition reading; hosts own file resolution/import and execution environments. Compiler acceptance is a current-environment load check, not independent installation or Kernel business execution. Use the runtime reference for ordinary CLI use of local builds and the status reference for unavailable APIs. Do not implement a second loader, Runtime or test framework while authoring a Loom.

### 3. Write the package for its users

Write package/YAML descriptions and README for the person using the Loom: purpose, input, result, prerequisites and relevant limitations. Put SDK/build instructions and implementation evidence in developer documentation, not in that README. Keep any availability notice understandable to a user.

Declare actual JavaScript and public-declaration dependencies. A project-local CLI is a development tool that declares its own Compiler and Kernel dependencies; it is not a runtime Loom dependency. Keep authentication files and secrets out of source, resources, output and logs.

### 4. Implement without changing contracts

Keep module top-level code limited to definitions. Put business I/O in execution functions, validate external responses at their boundary and respect cancellation. Do not parse the same selected input schema again inside `fn` or manufacture runtime duration/token totals.

Preserve unrelated work and agreed package identities/versions. A request to document or author a Loom does not authorize framework redesign, default installation changes or publication.

### 5. Check, build and verify

Use `intloom dev init` for a new source package, then `intloom dev check` and `intloom dev build`. Resolve diagnostics at their owner. Checking imports top-level code with local permissions. Keep business operations inside Run functions.

For an authorized Run, use `intloom run` with an explicit build directory or `--package NAME` to select an existing installation. Positional targets prefer a matching local path. A standalone name or exact version can request [installation in the data directory](../../apps/cli/README.md#run-a-loom). An exact version keeps the current default. Running uses an existing build and can invoke services or write files.

Follow the verification reference: types/definitions, deterministic business tests, fresh output, independent archive/declaration consumption and actual compatible Kernel execution are separate evidence. Live model/service and platform verification must be reported separately. Check the package's user README and included files as part of the actual output.

Do not invent publish/serve/history/continuation commands or silently call npm because it would complete a proposed workflow. Use only the documented `--json` output for automation. Actual release/account/commit/push actions require explicit user authorization.

### 6. Report the outcome accurately

List what changed, which commands/tests actually ran, what they covered and what remains unsupported or unverified. Distinguish cached results, raw function tests, types, package consumers and real RUNs. Never claim success from an old `dist/` after a failed build.
