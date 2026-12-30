---
name: loom-develop
description: Create, modify, review and test Intloom Loom packages. Use when asked to build a Loom, edit loom.yaml, implement Code, Agent or Workflow entries with @intloom/loom-sdk, diagnose a build or verify the results of a Run.
license: Apache-2.0
compatibility: Reading and review require only Markdown. Building and running require macOS or Linux, Node.js 26.4.0 or later, a package manager and a compatible Intloom CLI and SDK.
---

# Develop an Intloom Loom

Use this Skill as a coding agent. Keep it out of the Loom’s runtime resources.
Follow the user’s scope and the repository’s instructions. Preserve existing work.

Start with [implementation status](references/status.md). Follow the links below as needed.
When working online, fetch the linked Markdown. When installed, read the files relative to this Skill.
If a reference is unavailable, check the installed declarations and CLI help before relying on an API.

## 1. Define what the user should receive

Turn the request into one example with a concrete input and expected result.
Identify who supplies the data, where the work belongs and what counts as success.
For a review task, include one case where the right decision is to withhold a file.

- List the operations a user can start independently. Each Run selects one entry.
- Choose `usage: standalone` for independent work or `usage: project` for work tied to a project root.
- Specify valid input, missing or invalid input, the business value and any files to deliver.
- Establish how to handle an existing file, a repeated request and an interrupted write.
- Identify external services, costs, credentials and permissions. Ask only about unresolved decisions.

## 2. Check the environment

Inspect the source directory, package manager, lockfile, scripts, tests and existing public contracts.
Check which CLI the project uses. With a CLI on the path, run:

```sh
node --version
intloom --version
intloom loom --help
```

Compare the installed SDK, CLI and build format with the status reference.
Use the project’s pinned tools when present. Review third-party code before loading it:
inspection and builds execute module top-level code. Local Runs have the user’s file and command access.

If the installed tools lack a required feature, explain the gap and its effect on delivery.
Avoid copied SDK types, type suppression, obsolete declarations and stale builds.
Deliver source alone only when the user requests it.

## 3. Prepare the package

For a new Loom, follow the [quickstart](references/quickstart.md).
Run `intloom loom init DIR` in a writable location. Add `--usage project` for a project-only Loom.
Install dependencies with the project’s package manager and replace the placeholder in `main.ts`.
For an existing Loom, edit the source and keep its identity, public entries and data compatible.

Read [package and declaration](references/package.md) for metadata, schemas, resources and migrations.
Keep `@intloom/loom-sdk` in `dependencies`. A project-local `@intloom/cli` belongs in `devDependencies`.
Declare dependencies used by emitted JavaScript and public types. Keep secrets out of source, resources and logs.

Use `entry` in `loom.yaml` for a single operation or `entries` with stable IDs for several.
With `entries`, set `defaultEntry` only when the author wants one operation to run by default.
Give the package and declaration user-facing descriptions. Explain prerequisites, input, results and limitations in `README.md`.

## 4. Implement the operation

Choose the simplest component that can produce the required result:

- [Code](references/code.md) for deterministic work, file handling and service calls. Put I/O in `fn`.
  Validate external responses at the boundary, respect cancellation and return the business value directly.
- [Agent](references/agent.md) for model judgment. Separate instructions from user data.
  Select a model purpose, constrain tools and use `resultSchema` for structured results.
  Add runtime Skills only when the model needs their domain knowledge.
- [Workflow and Step](references/workflow.md) for dependent operations, decisions or bounded repetition.
  Use `.step()` for a component or question, `.map()` for a value transformation and `.build()` to finish.
  Check every normal exit against the output schema.

For Code and Agent entries, use `entry({ component, inputSchema, mapInput })` when public input needs adaptation.
The selected schema parses the input once. For a Workflow, declare both schemas on `workflow()` and adapt inside it.
Pass JSON between Steps and return `null` explicitly for no payload. Model business rejection as a value.
Use a durable question for a decision that must survive restart. Make repeated effects safe.

Consult the [execution model](references/runtime.md) for directories, storage, delivery and recovery.
Keep shared data readable across upgrades. Test migrations on isolated copies.

## 5. Verify the current source

Run the project’s tests. Cover the agreed example, invalid input and the most important failure or retry.
Use fixtures for external services and scripted model replies unless live access is authorized.
Check model requirements for all branches and loop Steps before starting a model-backed Run.

From the source directory, run each command only after the previous one succeeds:

```sh
intloom loom inspect --json
intloom loom build --json
intloom loom info ./dist --json
```

Check the exposed schemas, entries, resources and model purposes. A failed build can leave an older `dist/`.
Follow [verification](references/verification.md) for project binding, questions and independent installation.
For a standalone Loom, submit `intloom run ./dist --json` with the agreed input.
Test each operation with `--entry ID`. For a declared default, also omit the flag and verify `result.outcome.entryId`.
Check `result.reason` and `result.outcome`. Use `--detach --json` for an immediate receipt, then `intloom wait RUN_ID --json`.

Inspect the terminal reason, business value, file receipts and actual file contents.
If a Run is waiting, inspect `intloom state RUN_ID --questions --json` before taking further action.
For distribution, pack the fresh build and test it outside the source dependency tree.

## 6. Hand back the result

Give the user a working example, the expected result and the location of any files.
Report what changed, what ran, what failed and what remains unverified.
Distinguish definition checks, business tests, actual Runs, independent installs and live service checks.
Get explicit authorization before publishing, changing accounts, installing globally, committing or pushing.
