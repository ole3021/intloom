# Verify a Loom

## Check and build

Run these commands in the source directory containing `loom.yaml`:

```sh
intloom loom inspect --json
intloom loom build --json
intloom loom info ./dist --json
```

Paths resolve from the caller's current directory. The [CLI guide](https://intloom.ai/apps/cli/README#check-and-build) covers help, JSON diagnostics, paths beginning with `-` and exit codes.

`intloom loom inspect` performs the same preparation as `intloom loom build`. Inspect the public schemas, routes and nested Agent paths in `result.entries`. Use `--entry ID` to filter the display after the entire package passes. Only a successful build replaces `dist/`. Neither command creates a Run.

The preparation sequence is:

1. Validate source declarations/types/dependencies and compile ESM, public declarations and maps into a temporary package.
2. Prepare the final consumption `package.json`, default package documents and explicit resources. Check the [packaged entry's declarations](package.md#distribution) before loading definitions.
3. Load the emitted modules in a fresh process. Validate every declared entry, the optional main Agent and their component graphs. Unused exports do not select Skills.
4. Validate and copy the remaining Skill material. Write the [artifact inventory and build ID](package.md#distribution) to `loom.json` and check files, references and dependencies.
5. Use a **second fresh inspection process** to compare the declared structure with the actual definitions and schemas in the prepared package. A changing structure fails preparation.
6. Each load must finish within 30 seconds and leave the prepared files unchanged. Check any cleanup warnings after a successful build.

These are two definition-loading processes per preparation, separate from the TypeScript compiler process. They do not invoke task functions, dynamic business instructions, Step transforms or business-schema callbacks. The final pass does not reuse an ESM cache from the discovery pass. The temporary location and eventual `dist/` location are still different; local Kernel use remains separate.

**Definition loading is not a sandbox.** Module top-level code runs during **both passes**, with each process's permissions, and can cause side effects; starting or closing a process does not undo filesystem/network activity. Only check trusted source and keep business I/O in execution functions. Neither pass is a Kernel Run or proof of arbitrary runtime values, business correctness, future dependency environments or model reliability.

## Run a standalone Loom

For the greeting from the [quickstart](quickstart.md), run:

```sh
intloom run ./dist --prompt Ada --json
```

The submission receipt includes `runId`, `requestId` and `entryId` (`main` for this example). Pass `runId` to `intloom wait RUN_ID --timeout 60 --json`. Expect `Hello, Ada!` in `result.outcome.value`.

State reset is an explicit user management action, not part of build or reload. A manual per-Loom data-clearing command is planned, but its deletion scope and syntax are not finalized. Do not invent a command or delete Store, run history, generated output, package files or business working directories on the basis of that plan.

## Test a project-only Loom

This two-operation example needs only the SDK and CLI. In a separate source directory, run `intloom loom init . --usage project --name @example/notes`, then `npm install`. Replace the starter `loom.yaml` with:

```yaml
loomProtocol: "0.8"
name: Notes
usage: project
entries:
  save: ./main.ts#save
  read: ./main.ts#read
```

Replace `main.ts` with:

```ts
import { code, entry } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export const save = entry({
  inputSchema: z.strictObject({ note: z.string().trim().min(1) }),
  inputHints: { fields: { note: { label: "New note" } } },
  mapInput: ({ note }) => note,
  component: code({
    async fn(note: string, context) {
      await context.storage.set("latest", { note }, { scope: "loom" });
      return context.entryId;
    },
  }),
});

export const read = code({
  async fn(_, context) {
    return (await context.storage.get("latest", { scope: "loom" })) ?? null;
  },
});
```

Update the description and README. Use a fresh sibling directory for business data. Run each command after the previous one succeeds, substituting the `runId` from each receipt:

```sh
intloom loom build
intloom loom info ./dist --json
intloom loom info ./dist --entry save --inputs
mkdir ../playground
intloom project init ../playground
intloom project add ./dist --project ../playground
intloom project status --project ../playground --json
intloom run --package @example/notes --project ../playground --entry save --field note=Coffee --json
intloom wait SAVE_RUN_ID --timeout 60 --json
intloom run --package @example/notes --project ../playground --entry read --json
intloom wait READ_RUN_ID --timeout 60 --json
intloom runs --loom @example/notes --entry read --json
```

Expect `readiness: "ready"` for this Loom in `project status --json`. For `partial` or `unavailable`, check `info.entries` for each operation's `ready`, `missingPurposes` and `effortPlan`. Preview reasoning effort through the enabled package with `loom info NAME --project DIR --entry ID`. A static preview of a project-only build rejects effort flags.

Expect `save` and then `{"note":"Coffee"}` in `result.outcome.value`. The two Runs have different IDs and share the same Loom Store in this project. Repeat the same write and check the value again. Decide explicitly how real operations handle duplicates, conflicts, invalid input and interrupted writes. A missing or unknown entry in a scripted submission fails before a Run is created.

`wait` exits `0` for completion, `1` for failure, cancellation or a missing Run, `2` for invalid arguments and `3` for a question, pause, interruption or timeout. Inspect `result.reason`. Read `intloom state RUN_ID --questions --json` and use `intloom answer QUESTION_ID` or `intloom resume RUN_ID` as appropriate. A timeout or `Ctrl+C` (exit `130`) leaves the Run intact. For a failure inspect `intloom history RUN_ID --failures --json`, `result.outcome.error` and any `failedStep`. Check the actual files as well as `result.outcome.files`.

`intloom run --source DIR --wait` builds the source and waits for completion or a request for attention. A failed build stops submission even if `dist/` exists. For `usage: project`, pass `--project ROOT` and first bind the same `dist/` with `project add`. Running never initializes a project or changes its binding. `--wait` uses the same reasons and exit codes as `wait RUN_ID`. Use `intloom runs --project ROOT` to filter by the real project directory.

## Verify an independent installation

Keep evidence separate:

1. **Types and definition checks:** actual supported SDK declarations, public input/result types, module references and resource diagnostics.
2. **Business tests:** input constraints, intended results, external-service failure behavior and cancellation. Use deterministic fixtures where appropriate; distinguish them from live services/models.
3. **Fresh build:** inspect the actual ESM, declarations, metadata, README and resources, not an old output directory.
4. **Independent consumption:** install the packed output away from the author's dependency tree, import it and consume its public declarations using only published dependencies.
5. **Runtime execution:** run that package through a compatible Kernel, verifying actual input/result handling, directories, cancellation and runtime facts. Raw function tests are not Kernel evidence.

Use `npm pack ./dist --json`. Compare the returned files with `artifact.files` plus `loom.json`. In an empty directory outside the author tree, run `npm init -y` and `npm install /absolute/path/to/package.tgz`. For the example, import `import { save, read } from "@example/notes"` in a consumer module and check its types with strict NodeNext resolution. Run `intloom project init` and `intloom project add @example/notes` there, then repeat the submissions with `--project .`. Verify every operation you intend to deliver. No publication is needed for these checks.

When working inside this repository, follow its root package scripts and maintainer documentation for the pinned toolchain and CI matrix. A local build or cached task result is not full platform or release verification.

The current CLI has no publish command. The planned command would read publishing policy from the Loom source project and publish only the build. The build retains consumption metadata, public package information and the source `private` setting. `private: true` prohibits publication and is never automatically removed. Exact publishing options remain undecided. Publication, account changes, version changes, commits and pushes require explicit user authorization; this guide cannot supply it.
