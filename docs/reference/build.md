# Compiler Checks, Builds, and Diagnostics {#build}

`intloom loom build` checks declarations, TypeScript, dependencies, components and resources before replacing `dist/`. Failed preparation leaves previous output in place.

## Inputs and Compilation {#source}

Start at the directory containing [loom.yaml](loom-yaml.md) and [package.json](package.md). Install dependencies first. The compiler follows the selected modules and their imports. It uses fixed TypeScript settings, including ES2022, NodeNext, `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, and `verbatimModuleSyntax`. A `tsconfig.json` in the source directory doesn't change those settings.

- Use `.ts` or `.mts` implementations. Relative imports may name source extensions or the corresponding `.js` or `.mjs` path. Local JavaScript implementation modules and handwritten declaration inputs are unsupported.
- Import JSON with `import settings from "./settings.json" with { type: "json" }`. The root `package.json` and `loom.json` are reserved.
- Use [context.fs](fs.md) and [context.process](process.md) for managed operations. Emitted imports of `fs`, `fs/promises`, or `child_process`, including `node:` forms, trigger `UNMANAGED_CAPABILITY`.
- Keep source and resources inside the package. Avoid links, root `dist/` inputs, and imports of the package's own npm name.

## What Verification Covers {#verification}

Compiler checks types, entry adapters, dependency declarations, emitted modules, and declaration consumption. A fresh Node process inspects selected definitions, input schemas, input hints and tools. After gathering Skills and assembling the [artifact](artifact.md), a second process loads the completed package and compares its definitions and inventory.

Each inspection has a 30-second limit. Neither calls `fn` or generates a model response. The local check doesn't test installation of the packed archive. See [Testing a Loom](../develop/testing.md).

## Results and Diagnostics {#diagnostics}

`@intloom/compiler` exposes `check(sourceDir)`, `inspect(sourceDir)` and `build(sourceDir)`. Each takes one string and returns a promise of `CheckResult`, `InspectResult` or `BuildResult` respectively. Use `"."` for the current directory. All three perform both inspection passes; only `build` replaces `dist/`.

| Result | Fields |
| --- | --- |
| Check passed | `passed: true`, optional `warnings` |
| Inspection passed | `passed: true`, `manifest`, optional `warnings` |
| Build succeeded | `built: true`, absolute `outputDir`, `manifest`, optional `warnings` |
| Failed | `passed: false` or `built: false`, nonempty `issues` |

The CLI's [loom inspect](../cli/dev/inspect.md) selects `name`, `package` and `entries` from `manifest` for its JSON receipt. `loom build --json` returns the full build result under `result`.

A `CompilerIssue` has `code` and `message`. It can also include a `file` relative to the source directory, one-based `line` and `column`, field `path`, and `suggestion`. Correct declaration errors before investigating downstream imports. A failed preparation leaves the previous build in place. `OUTPUT_RESTORE_FAILED` identifies a retained backup; `CLEANUP_FAILED` can accompany a successful build.
