# Checking Source: check {#check}

`intloom dev check` validates declarations, types, dependencies, component definitions, and resources while preserving `dist/`. Use it after changing the entry or adding steps.

## Where to Run It {#directory}

Run this in the source directory containing `loom.yaml` and `package.json`:

```sh
intloom dev check
```

You can also supply the path from the parent directory. Add `--json` for diagnostics a script can read:

```sh
intloom dev check ./my-greeting --json
```

The check loads compiled modules in two separate processes. Top-level code runs in both. Check only trusted code and keep network and file operations inside business functions.

## Read Diagnostics {#diagnostics}

Success sets `result.passed` to `true`. If the check fails, start with the first item in `result.issues`:

1. Resolve `file` against `projectDir`. `line` and `column` start at 1. Look at `path` for configuration fields.
2. Use `code`, `message`, and the optional `suggestion` to correct the issue. For example, after renaming `main.ts`, update `entry` in `loom.yaml`.
3. Run the check again to see which issues remain. If the command itself couldn't run, inspect the top-level `error`.

Checking doesn't invoke your business functions. To verify the greeting for `Ada`, [build](build.md) and [run the local package](run.md). See the [build reference](../../reference/build.md) for the scope of the checks.
