# Previewing a Loom: loom inspect {#inspect}

Use `intloom loom inspect [DIR] [--entry ID] [--json]` to check a source project and see its public entries before running it. The command leaves `dist/` in place, creates no Run and makes no model calls.

## Read the Structure {#structure}

Install the Loom's dependencies first. From the directory containing `loom.yaml`, run:

```sh
intloom loom inspect
intloom loom inspect --entry main --json
```

The overview lists every entry and marks the declared default, if any. In JSON, its ID appears in `result.defaultEntry`. A single `entry` has the ID `main`. For a package with `entries`, use one of its declared IDs. `--entry` filters the displayed result after the whole package passes [Compiler checks](../../reference/build.md).

For a Workflow, compare the input and result with the contract you intended. Follow each route, including early exits. Nested names such as `documents.review.check` identify an Agent's static position. Use that path with `--step-effort` for every iteration. In [history](../commands/history.md), `documents[16].review.check` identifies the seventeenth item.

## Read a JSON Receipt {#json}

On success, `command` is `loom inspect` and `sourceDir` identifies the source directory. `result` contains `passed: true`, `name`, `package`, `entries` and any `warnings`. For each selected entry, read:

- `definition.input` and, for a Workflow, `definition.result.schema`.
- `definition.steps` for nested calls, loops, transforms and routes. A selector appears as `select: true` with its cases.
- `definition.requiredPurposes` for the model purposes required across all branches, plus `tools.entry` or `tools.steps` when tools are declared.

Compiler errors, including an invalid `defaultEntry`, return exit code `1`, `result.passed: false` and `result.issues`. An unknown ID passed to `--entry` produces a usage error and exit code `2`.

## What Still Needs a Run? {#limits}

Inspect only trusted source. Preparation imports modules with local privileges. It checks the declared structure without invoking the steps. To verify model replies, actual route choices and file delivery, [build](build.md) and [run](run.md) the Loom with representative inputs.
