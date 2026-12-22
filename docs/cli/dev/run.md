# Running a Local Build: run ./dist {#local}

Run `intloom run ./dist` from a standalone Loom's source directory to execute the built package through the local service. It reads the existing `dist/`, so rebuild after each source change.

## Run the Greeting {#greeting}

First implement the [greeting example](../../develop/first-loom.md#init) in `main.ts`. After building, run these commands inside `my-greeting`:

```sh
intloom loom info ./dist --inputs
intloom run ./dist --prompt Ada --json
```

The first line shows the public input. The second submits a task. Substitute the `runId` from its receipt below:

```sh
intloom wait RUN_ID --timeout 30 --json
```

When ready, `result.outcome.value` should be `"Hello, Ada!"`. If you see `not-ready`, check `result.reason` and `intloom state RUN_ID`. The starter reads `prompt`. The published Hello Loom uses a different input, `nickname`.

## Check the Environment {#environment}

Use `intloom ./dist` to inspect the build in the workspace first. If the Loom needs models, configure them before starting. The working directory holds business material and results. The build directory holds the program. Use `--work-dir DIR` to select an existing working directory for this run.

Rebuilding in place may reuse data saved by this Loom. To test with a fresh environment, select a separate `--data-dir DIR` and use it for every subsequent query.

## Test a Project-only Loom {#project}

Create the source with `intloom loom init . --usage project --name @example/notes`. Install dependencies, replace the placeholder in `main.ts` with the [greeting example](../../develop/first-loom.md#init) and build it. Use a separate Intloom project for the test:

```sh
intloom loom info ./dist --json
mkdir ../playground
intloom project init ../playground
intloom project add ./dist --project ../playground
intloom project status --project ../playground
intloom run --package @example/notes --project ../playground --prompt Ada --json
intloom wait RUN_ID --json
```

The first command previews the build without enabling it. The starter has one entry. For a [multi-entry Loom](../../develop/entry.md#operations), add `--entry ID` to the submission and use its inputs. Review any existing paths before confirming.

After a successful rebuild at the same location, start a new Run and compare `result.outcome.buildId` with the build receipt. A failed build can leave the previous `dist/` in place. Stop on errors, even if the directory exists. For additional checks, see [Testing a Loom](../../develop/testing.md).

`intloom run --source DIR --wait` builds the source and waits for completion or a request for attention. A failed build stops submission even if `dist/` exists. For `usage: project`, pass `--project ROOT` and first bind the same `dist/` with `project add`. Running never initializes a project or changes its binding. `--wait` uses the same reasons and exit codes as `wait RUN_ID`. Use `intloom runs --project ROOT` to filter by the real project directory.
