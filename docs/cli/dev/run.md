# Running a Local Build: run ./dist {#local}

Run `intloom run ./dist` from a standalone Loom's source directory to execute the built package through the local service. It reads the existing `dist/`, so rebuild after each source change.

## Run the Starter {#greeting}

After [building](build.md), run these commands inside `my-greeting`:

```sh
intloom loom info ./dist --inputs
intloom run ./dist --prompt Ada --json
```

The first line shows the public input. The second submits a task. Substitute the `runId` from its receipt below:

```sh
intloom result RUN_ID --value --json
```

When ready, `result.outcome.value` should be `"Hello, Ada!"`. If you see `not-ready`, check `intloom state RUN_ID`. The starter reads `prompt`. The published Hello Loom uses a different input, `nickname`.

## Check the Environment {#environment}

Use `intloom ./dist` to inspect the build in the workspace first. If the Loom needs models, configure them before starting. The working directory holds business material and results. The build directory holds the program. Use `--work-dir DIR` to select an existing working directory for this run.

Rebuilding in place may reuse data saved by this Loom. To test with a fresh environment, select a separate `--data-dir DIR` and use it for every subsequent query.

A Loom declaring `usage: project` must first be installed and enabled in a project. Use `run --package NAME --project DIR`. For additional checks, see [Testing a Loom](../../develop/testing.md).
