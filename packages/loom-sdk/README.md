# @intloom/loom-sdk

The SDK defines the contracts shared by Loom authors, Compiler and Kernel. For writing a Loom, see the [authoring reference](../../docs/loom-authoring/README.md).

## `loom/`: packages and entry points

In `src/loom/`, `manifest.ts` describes `loom.yaml`; `compiled.ts` describes the delivered `loom.json`. `entry.ts` relates the entry's accepted input to the public package input. `skills.ts` owns Skill metadata.

`outcome.ts` owns the versioned business display format and its root-only reader. It has no dependency on Kernel's Run state or execution outcome. The [business result reference](../../docs/loom-authoring/references/components.md#returning-a-result-for-people-and-programs) describes the author contract.

Given an already imported module namespace, `read.ts` selects and validates a tagged definition or schema. A failure reports `issues` with `code`, `message` and a logical `path`. The host owns file resolution, module loading and source locations.

## `exec/`: component definitions and context

`code.ts`, `agent.ts` and `workflow.ts` own the author constructors and validation rules for the three definition kinds. Constructors preserve executable callbacks without invoking them. Each `.step()` infers its committed result before the next call. `.build()` delivers an ordered array of named `exec` definitions and their boundaries to the framework. `context.ts` describes the capabilities Kernel injects and the information available in each mode.

## `tools/`: managed capabilities

This directory owns file, process, business-question and KV contracts. `fs.ts` includes `fs.save`; `storage.ts` describes the Run and Loom KV scopes. `definition.ts` describes Code used as an Agent tool. Kernel implements these capabilities and owns their lifetimes.

## Public entry points and tests

- `@intloom/loom-sdk` (`src/index.ts`) exports `code`, `agent`, `workflow`, `outcome`, `readLoomOutcome` and their public author and display types.
- `@intloom/loom-sdk/framework` (`src/framework.ts`) exposes contracts needed by framework consumers and emitted declarations. Both entry points are explicitly mapped in [package.json](package.json).
- `bun run typecheck` checks author inference and expected type errors. `bun run build && bun run test` exercises the emitted JavaScript, including reading definitions without running business callbacks. From the workspace root, `bun run test:e2e` checks Node and TypeScript consumption outside the workspace.
