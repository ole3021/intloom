# Choosing Models by Purpose: config {#config}

`config model` saves a connection and model for one purpose. `config show` reads saved settings. Add `--effective` to see which choices a Loom will actually use.

## Select Models for Meeting Notes {#model}

Set up a [provider](provider.md) and check that the model is enabled. Before changing settings, check which copy of Meeting Notes you're about to configure:

```sh
intloom config show --effective --loom @intloom/meeting-notes --json
```

For a standalone Loom, `--loom TARGET` checks for an existing local path first. Check `result.loom.source`: `managed` identifies an Intloom installation, `npm-global` a global one and `local-build` a directory. Managed versions share settings. Importing a global installation preserves its settings.

This example assumes the `work` account can use `gpt-5.4`. Substitute your own connection and model:

```sh
intloom config model default openai_api_key work gpt-5.4 --loom @intloom/meeting-notes
intloom config model reasoning openai_api_key work gpt-5.4 --loom @intloom/meeting-notes
intloom config show --effective --loom @intloom/meeting-notes --json
```

The four positional arguments are purpose, template type, connection ID, and model ID. Use `default` for general work, `reasoning` for analysis, and `coding` for programming. Meeting Notes uses the first two. Check `requiredPurposes`, `missingPurposes`, and `effortPlan` before starting.

## Choose the Scope {#scope}

| Option | Where settings are saved | Applies to |
| --- | --- | --- |
| No scope | `settings.json` in the data directory | Purposes without a local selection |
| `--loom TARGET` | That Loom's `settings.json` under the data directory | This standalone installation or local build source |
| `--project DIR` | `intloom.json` at the project root | Looms in this project |

First run `intloom project init` at the selected root. Define [project connections and API key variable names](../../reference/intloom-json.md#providers) in `intloom.json`. The `provider` commands manage global connections. `config model` can also select a project connection when you use `--project DIR`.

A standalone Loom using a project folder as its working directory still bypasses project settings. Combine the two scope options only with `show --effective --project DIR --loom NAME` to inspect a package enabled in that project. Here `NAME` is always a package name.

```sh
intloom config inherit reasoning --loom @intloom/meeting-notes
intloom config show --effective --loom @intloom/meeting-notes
```

The first line removes the local choice and restores inheritance. If there's no global choice, you'll need to select one. At global scope, `inherit` clears the purpose.

## Save Reasoning Effort {#effort}

Add a supported level such as `--effort high` to `config model` for fixed effort. Omitting the option or using `@author` saves automatic selection. `@service` leaves the decision to the service. For temporary changes, use [run effort options](run.md#effort).

## Replace All Settings in One Scope {#replace}

`config set` replaces the whole selected scope. Read the current settings with `config show --loom TARGET --json`. Extract just the `result` object, with purposes and optional `workDir` at its top level. Edit that object before submitting:

```sh
intloom config set --loom @intloom/meeting-notes --input-file settings-copy.json
```

Use `--input-file -` for standard input. Leave out the surrounding receipt, the `--effective` report, and the on-disk configuration wrapper. `{}` clears this scope. For a temporary working directory, use `run --work-dir DIR`.
