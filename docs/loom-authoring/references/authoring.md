# Authoring and verification

Start with [implementation status](status.md). The Code example below uses the `0.6` authoring contract supported by the current workspace SDK and Compiler; verify compatibility before using an installed toolchain.

## 1. Define the user contract

Specify the capability, required input, business result, file requirements, external services and permissions. Choose the simplest complete form: Code for ordinary logic, Agent for model work, Workflow for orchestration. Do not add an Agent or Skill to a Loom just because a coding agent is developing it.

Write user-facing package descriptions and a README. Keep author tooling and framework details here in developer documentation, not in that package introduction.

## 2. Prepare metadata and dependencies

Create a new source package with `intloom dev init ./my-loom --name @your-scope/my-loom`. The starter uses the default `LoomInput` and needs no model. The following example replaces `prompt` with a required `nickname`.

Merge these fields into `my-loom/package.json`. Keep the generated name, version, `private`, `type` and `dependencies` fields:

```json
{
  "description": "Enter a nickname to receive a personal welcome to Intloom.",
  "scripts": {
    "typecheck": "intloom check",
    "build": "intloom build",
    "start": "intloom run ./dist"
  }
}
```

Keep `@intloom/loom-sdk` in `dependencies`. If the project supplies its own CLI, add a compatible `@intloom/cli` to `devDependencies`. Install dependencies from inside `my-loom`, for example with `npm install`. See the [recommended layout and dependency rules](package.md#source-package). You don't need to install TypeScript separately or supply a `tsconfig.json`.

## 3. Define a minimal Code

Replace `my-loom/main.ts` with:

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const inputSchema = z.object({
  nickname: z.string().trim().min(1),
});

const greet = code({
  inputSchema,
  fn({ nickname }, context) {
    context.signal.throwIfAborted();
    return `Hello, ${nickname}! Welcome to Intloom.`;
  },
  outputSchema: z.string(),
});

export default entry({ inputSchema, exec: greet });
```

Update `my-loom/loom.yaml`:

```yaml
schemaVersion: "0.6"
name: Personal welcome
description: Enter a nickname to receive a personal welcome to Intloom.
entry: ./main.ts
```

Update `my-loom/README.md` to describe the new input, `{ "nickname": "Ada" }`, and the greeting. The selected public schema parses the input once before `fn`; the function returns a string directly. It needs neither a Workflow result wrapper nor a file artifact declaration. Async business work may use an async `fn` without changing the definition form.

Keep task I/O inside `fn`. The [entry](package.md#public-input) selects the public schema and optional adapter. Here the same schema also types `greet` for reuse as a Step. Use declared dependencies for external imports and ordinary relative imports for same-package helpers.

The repository's `examples/hello-loom/` source demonstrates this shape with weather, localization and an Intloom introduction. Its README is for users. Do not treat stale `dist/` or other legacy example directories as proof that this edition is buildable.

## 4. Check and build

With compatible CLI tools installed as a development dependency, run the scripts above from the author project:

```sh
bun run typecheck
bun run build
```

If `intloom` is on your shell's `PATH`, you can also run these commands from the parent directory of `my-loom`:

```sh
intloom check ./my-loom
intloom build ./my-loom
```

Paths resolve from the caller's current directory. The [CLI guide](../../../apps/cli/README.md#check-and-build) covers help, JSON diagnostics, paths beginning with `-` and exit codes.

`check` and `build` share preparation. Check validates definitions/types/resources without writing to `dist/`. Failed preparation preserves existing output. Once preparation succeeds, build replaces the entire contents of `dist/`. Compiler does not proactively invoke task functions, schema refinements/transforms or models to certify business behavior.

The preparation sequence is:

1. Validate source declarations/types/dependencies and compile ESM, public declarations and maps into a temporary package.
2. Prepare the final consumption `package.json`, default package documents and explicit resources. Check the [packaged entry's declarations](package.md#distribution) before loading definitions.
3. Load the emitted modules in a fresh process. Validate only the selected entry, optional main Agent and their component graph. Unused exports do not select Skills.
4. Validate and copy the remaining Skill material. Write the [artifact inventory and build ID](package.md#distribution) to `loom.json` and check files, references and dependencies.
5. Use a **second fresh inspection process** to compare the declared structure with the actual definitions and schemas in the prepared package. A changing structure fails preparation.
6. Each load must finish within 30 seconds and leave the prepared files unchanged. On success, check removes the temporary package; build replaces `dist/` with that package. A cleanup warning does not invalidate a successful build. Follow the reported file, field and repair suggestion when correcting a failure.

These are two definition-loading processes per preparation, separate from the TypeScript compiler process. They do not invoke task functions, dynamic business instructions, Step transforms or business-schema callbacks. The final pass does not reuse an ESM cache from the discovery pass. The temporary location and eventual `dist/` location are still different; local Kernel use remains separate.

**Definition loading is not a sandbox.** Module top-level code runs during **both passes**, with each process's permissions, and can cause side effects; starting or closing a process does not undo filesystem/network activity. Only check trusted source and keep business I/O in execution functions. Neither pass is a Kernel RUN or proof of arbitrary runtime values, business correctness, future dependency environments or model reliability.

Compiler stops at loading and reading the prepared output in the current environment. It does not install independently or call Kernel. After a successful build, run the following from the parent directory of `my-loom`:

```sh
intloom run ./my-loom/dist --input '{"nickname":"Ada"}'
```

Use the returned Run ID in `intloom result RUN_ID --value`. Once ready, the greeting should read `Hello, Ada! Welcome to Intloom.`

For a project-local executable, the `start` script above runs it with `bun run start --input '{"nickname":"Ada"}'` from that project. Run is an explicit business operation; it does not automatically rebuild. Follow the [CLI guide](../../../apps/cli/README.md#run-a-loom) for input files, models, working directories and questions. The [Kernel library](../../../packages/kernel/README.md#code-runs) remains available for hosts. Rebuilding the same Loom at that path reuses its data. Desktop run integration is not implemented; see [status](status.md).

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
