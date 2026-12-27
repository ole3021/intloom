# Command Basics {#commands}

Put the action after `intloom`. For example, `intloom runs` lists recent tasks. `intloom run` followed by a Loom and its input starts a new task.

## Look Up a Command {#help}

```sh
intloom --version
intloom --help
intloom help run
intloom loom info --help
```

The first two lines print the version and the command list. The last two show specific usage. Help and version checks don't start the local service.

Square brackets mark optional parts. Replace placeholders such as `NAME`, `DIR`, and `<RUN_ID>` with a package name, directory, or Run ID. Omit square and angle brackets when typing a command. An option followed by `...` can be repeated.

## From Submission to Result {#sequence}

If you installed Hello Loom in the [Quick Start](../../guide/quick-start.md), try:

```sh
intloom loom info @intloom/hello-loom --inputs
intloom run --package @intloom/hello-loom --field nickname=Ada
```

The second command prints the greeting. To start a separate task in the background, add `--detach` to that command. Use the Run ID from its receipt in place of `RUN_ID` below.

```sh
intloom state RUN_ID
intloom result RUN_ID
```

If the result isn't ready, check whether the task is still running. In a terminal, enter `intloom RUN_ID` to open the workspace on that run. With redirected streams, this follows the run until you need to answer or resume, execution is interrupted, or a result is ready.

## Options Shared by Several Commands {#options}

- `--data-dir DIR` selects the local service's data directory. The default is `~/.intloom`. If you selected a directory when starting a run, use the same directory for queries and answers.
- `--json` makes supported commands emit one object for a program to read. The CLI won't prompt for missing values in this mode. See [Scripts and Exit Codes](scripts.md).
- Relative paths start in the directory where you invoke the command. Quote paths with spaces, such as `"./Team Notes"`. Prefix a name starting with `-` with `./`, as in `./-notes`.

Use `INTLOOM_CLI_LANG=zh-CN intloom runs` to change the interface language for one invocation. Commands, option names, JSON keys, and the Loom's own output stay the same.
