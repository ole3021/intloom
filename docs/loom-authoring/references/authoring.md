# Authoring and verification

Start with [implementation status](status.md). The Code example below uses the `0.6` authoring contract supported by the current workspace SDK and Compiler; verify compatibility before using an installed toolchain.

## 1. Define the user contract

Specify the capability, required input, business result, file requirements, external services and permissions. Choose the simplest complete form: Code for ordinary logic, Agent for model work, Workflow for orchestration. Do not add an Agent or Skill to a Loom just because a coding agent is developing it.

Write user-facing package descriptions and a README. Keep author tooling and framework details here in developer documentation, not in that package introduction.

## 2. Prepare metadata and dependencies

A minimal metadata example is:

```json
{
  "name": "@your-scope/welcome-loom",
  "version": "1.0.0",
  "description": "Receive a personal greeting and a brief IntLoom introduction.",
  "private": true,
  "type": "module",
  "scripts": {
    "typecheck": "intloom check",
    "build": "intloom build"
  }
}
```

Add SDK/Zod dependencies and a CLI development dependency using actual versions that support the target contract. The snippet deliberately does not invent an unreleased compatible version. [Package rules](package.md) explain when type-only SDK usage must remain a consumer dependency. Framework, Loom package and declaration-format versions are independent.

## 3. Define a minimal Code

Design example for `src/main.ts`:

```ts
import type { CodeContext, CodeDefinition } from "@intloom/loom-sdk";
import { z } from "zod";

export const welcomeInputSchema = z.object({
  nickname: z.string().trim().min(1),
});

type WelcomeInput = z.output<typeof welcomeInputSchema>;

function welcome(input: WelcomeInput, context: CodeContext): string {
  context.signal.throwIfAborted();
  return `Hello, ${input.nickname}! Welcome to IntLoom ${context.kernel.version}.`;
}

export default {
  fn: welcome,
  outputSchema: z.string(),
} satisfies CodeDefinition<WelcomeInput, string>;
```

Design example for `loom.yaml`:

```yaml
schemaVersion: "0.6"
name: Personal welcome
description: Receive a friendly greeting and a short IntLoom introduction.
entry: ./src/main.ts
inputSchema: ./src/main.ts#welcomeInputSchema
```

The public input is `{ "nickname": "Ada" }`. The selected public schema parses it once before `fn`; the function returns a string directly. It needs neither a Workflow result wrapper nor a file artifact declaration. Async business work may use an async `fn` without changing the definition form.

Keep task I/O inside `fn`, not at module top level. Export any schema referenced by YAML, including schemas in separate modules. Use declared dependencies for external imports and ordinary relative imports for same-package helpers.

The repository's `examples/hello-loom/` source demonstrates this shape with weather, localization and an IntLoom introduction. Its README is for users. Do not treat stale `dist/` or other legacy example directories as proof that this edition is buildable.

## 4. Check and build

With compatible tools, the author entry points are:

```sh
intloom check ./my-loom
intloom check ./my-loom --details
intloom build ./my-loom
```

`check` and `build` share preparation. Check validates definitions/types/resources but does not replace formal output. A failed preparation preserves previous successful output; a successful build replaces the same Loom's output. Compiler does not proactively invoke task functions, schema refinements/transforms or models to certify business behavior.

The preparation sequence is:

1. Validate source declarations/types/dependencies and compile ESM, public declarations and maps into a temporary package.
2. Prepare the final consumption `package.json`, default package documents and explicit resources that can be known before loading definitions.
3. Use a fresh inspection process to read actual exported/reachable definitions, discover the entry kind and collect Skill references.
4. Validate/copy the remaining Skill material and write the final `loom.json`; check files, references and dependencies.
5. Use a **second fresh inspection process** to read the completed package/manifest and load its referenced definitions/schemas through the shared SDK readers.
6. On success, check removes the temporary package; build replaces formal output with that prepared content. A final-load failure does not replace previous successful output.

These are two definition-loading processes per preparation, separate from the TypeScript compiler process. They do not invoke task functions, dynamic business instructions, Step transforms or business-schema callbacks. The final pass does not reuse an ESM cache from the discovery pass. The temporary location and eventual `dist/` location are still different; local Kernel use remains separate.

**Definition loading is not a sandbox.** Module top-level code runs during **both passes**, with each process's permissions, and can cause side effects; starting or closing a process does not undo filesystem/network activity. Only check trusted source and keep business I/O in execution functions. Neither pass is a Kernel RUN or proof of arbitrary runtime values, business correctness, future dependency environments or model reliability.

Compiler stops at loading and reading the prepared output in the current environment. It does not install independently or call Kernel. The [Kernel library](../../../packages/kernel/README.md#code-runs) can load and use an explicit local build; no automatic build or special testing data layout is required. Rebuilding the same Loom at that path reuses its data. CLI and App do not yet expose ordinary run integration; see [status](status.md).

State reset is an explicit user management action, not part of build or reload. A manual per-Loom data-clearing command is planned, but its deletion scope and syntax are not finalized. Do not invent a command or delete Store, run history, generated output, package files or business working directories on the basis of that plan.

## 5. Verify what will be delivered

Keep evidence separate:

1. **Types and definition checks:** actual supported SDK declarations, public input/result types, module references and resource diagnostics.
2. **Business tests:** input constraints, intended results, external-service failure behavior and cancellation. Use deterministic fixtures where appropriate; distinguish them from live services/models.
3. **Fresh build:** inspect the actual ESM, declarations, metadata, README and resources, not an old output directory.
4. **Independent consumption:** install the packed output away from the author's dependency tree, import it and consume its public declarations using only published dependencies.
5. **Runtime execution:** run that package through a compatible Kernel, verifying actual input/result handling, directories, cancellation and runtime facts. Raw function tests are not Kernel evidence.

Independent archive consumption and runtime execution are separate engineering/delivery checks, not automatic Compiler steps or default follow-ups to every check/build. Follow the task's authorized verification scope; a Compiler load result does not claim that these checks ran.

When working inside this repository, follow its root package scripts and maintainer documentation for the pinned toolchain and CI matrix. A local build or cached task result is not full platform or release verification.

The agreed future CLI publishing operation uses the author project as its operation context and publishes that project's build contents, not the development directory. Publishing policy remains in the source project; the build retains consumption metadata, public package information and the source `private` setting. `private: true` prohibits publication and is never automatically removed. Exact publishing options remain future work; the current CLI has no publish command. Publication, account changes, version changes, commits and pushes require explicit user authorization; this guide cannot supply it.
