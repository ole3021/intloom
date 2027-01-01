# Starting a Task: run {#run}

`intloom run` waits for the outcome. In an interactive terminal you can follow progress and answer questions in place. When the Run ends, read the summary and check which files were written. A Loom can finish with an explanation and no file.

If the command reports a missing model, use the suggested `intloom open` command in an interactive terminal. Select the operation, press `m` to [configure models](../../guide/models.md), then retry your original command.

Use `--detach` to get a receipt as soon as the service accepts the Run. Keep the `runId` for [wait](result.md#wait) and the `requestId` for [receipt](receipt.md). The following commands start two separate Runs.

```sh
intloom run @intloom/hello-loom --field nickname=Ada
intloom run @intloom/hello-loom --field nickname=Lin --detach
```

- `--json` also waits. It writes one object and never prompts. For an immediate JSON receipt use `--detach --json`. When migrating from 0.8, remove `--wait` from `run`.
- With redirected streams, `--input-file -` or `--json`, an unanswered question stops the command with exit code `3`. Use [answer](answer.md) with the question ID, then `intloom wait RUN_ID`. If the answer requires continuation, [resume](cancel-resume.md) first. A deferred question keeps its ID.
- Pressing `Ctrl+C` stops the foreground command. The Run can continue and incur charges. Use `intloom wait RUN_ID` to follow it or `intloom cancel RUN_ID` to request cancellation.

## Choose the Loom to Run {#target}

`intloom run --source DIR` builds the source and waits for completion or a request for attention. A failed build stops submission even if `dist/` exists. For `usage: project`, pass `--project ROOT` and first bind the same `dist/` with `project add`. Running never initializes a project or changes its binding. Use `intloom runs --project ROOT` to filter by the real project directory.

The following are alternatives. Each line attempts to create a new run:

```sh
intloom run --package @intloom/hello-loom --field nickname=Ada
intloom run @intloom/hello-loom --field nickname=Ada
intloom run ./my-greeting/dist --prompt Ada
```

When you put the target directly after `run`, the CLI checks for a matching path in the current directory first, even if the target looks like a package name or includes a version. For example, if `./@intloom/hello-loom` exists, the second command selects that path. Use the first command to run the installed package.

| Form | Selection rule |
| --- | --- |
| `--package NAME` | Use only an existing installation. For standalone Looms you can specify `--package NAME@VERSION`. For project-only Looms use the bare name and `--project DIR` |
| `./path` | Explicitly select a local build directory |
| `NAME` with no matching path | Use the default, import a complete global installation, or install from npm using its configured tag, in that order |
| `NAME@VERSION` with no matching path | Use or acquire that exact version alongside the others. This leaves the default unchanged, even on the first run |

Choose one target: a positional argument, `--package` or `--source`. If the diagnostic recommends [loom upgrade](loom.md#upgrade), update the installed Loom before retrying. A version that needs a shared data migration cannot start until you select it with `loom use NAME@VERSION`. Check the [source](../../guide/security.md) before running a Loom or migrating its data.

## Choose an Operation {#entry}

Pass `--entry ID` to choose an operation. If you omit it, `run` uses the only entry or the Loom's declared default. In the [two-entry example](../../develop/entry.md#operations), the first Run greets Ada and the second checks the nickname.

```sh
intloom loom info ./dist --inputs
intloom run ./dist --field nickname=Ada --json
intloom run ./dist --entry check --field nickname=Ada --json
```

If there are several operations and no default, an interactive terminal prompts you to choose. Scripts, pipes and `--json` then require `--entry ID`. A missing required choice or an unknown ID lists the available IDs and exits with code `2` before creating a Run. An invalid choice never falls back to the default. If the selected operation lacks input or a model, the CLI won't switch to another operation.

## Supply Input {#input}

Inspect the fields with [loom info](loom.md#inputs). Choose one of these forms:

1. Field shortcuts: `--prompt TEXT`, `--field KEY=VALUE`, `--file PATH`, and `--folder DIR`. The last two populate the `files` and `folders` arrays. Use `--field source=notes.txt` for a custom scalar path.
2. A whole JSON value: `--input '{"nickname":"Ada"}'`. Strings, numbers, and arrays retain their types. Use this form when alternative input shapes make field types ambiguous.
3. A UTF-8 JSON file: `--input-file input.json`. Use `--input-file -` to read standard input. Both accept an optional leading UTF-8 byte order mark (BOM). Paths inside JSON follow the Loom's own conventions.

To supply one plain text file to Meeting Notes after [configuring its models](config.md):

```sh
intloom run --package @intloom/meeting-notes --file "./Team Notes.txt" --json
```

In a terminal, the CLI can prompt for missing simple fields. A noninteractive run with no input submits `{}`, which may fail the Loom's own validation.

## Attachments, Directories, and Environment {#resources}

- For Code or Workflow entries, `--attach-file PATH` and `--attach-dir DIR` can be repeated. The service checks and records the paths separately. The [SDK doesn't expose the attachment list](../../reference/loom-input.md#attachments). Use `--file` or `--folder` to populate `files` or `folders`. Agent entries reject attachments.
- `--work-dir DIR` overrides a standalone Loom's saved working directory for one run. Projects use their own directory. You can't combine `--project` and `--work-dir`.
- `--env NAME` passes a variable from the invoking shell to Code. Repeat it for each name. A missing variable or `NAME=value` is an error. Manage model accounts with [provider](provider.md).
- `--data-dir DIR` selects the service's data directory. `--global-modules-dir DIR` applies only to npm packages and must match the directory of a running service. To change it, see [kernel](kernel.md#modules).

## Override Reasoning Effort {#effort}

`--effort LEVEL` applies to all Agents in this run. `--step-effort STEP=LEVEL` takes priority for one static Agent path. Repeat it for different positions. Use `--step-effort documents.review.check=high` for all iterations of a nested Agent. Find the path with [loom inspect](../dev/inspect.md) or `loom info`. `@author` uses supported author suggestions. `@service` omits the effort parameter. `none` is a literal level supported by some models.

Before accepting a Run or resuming it, Kernel checks every model purpose on the selected entry, including conditional branches and loop Steps. A Code-only entry needs no model. Missing purposes are reported together.

Code and Workflow entries receive real absolute paths for standard file and folder inputs. Kernel keeps references to external files. Keep the originals accessible through completion and any continuation. Custom JSON strings retain their business meaning.
