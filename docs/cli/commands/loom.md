# Inspecting and Updating Looms: loom {#loom}

Use `loom list` to check installed or project-enabled Looms. Use `loom info` to see what one of them needs. Neither command installs packages or creates runs.

## List Available Looms {#list}

```sh
intloom loom list
intloom loom list --project ./my-project --json
```

The first command lists global installations. The second lists Looms in an existing project. Enable the packages in the project's [intloom.json](../../reference/intloom-json.md) first. If an item is unavailable, check the installation location and version in the diagnostic.

## Upgrade a Global Installation {#upgrade}

Use `loom upgrade` to update a global standalone Loom. If `intloom help loom` lists only `list` and `info`, follow the Loom author's installation instructions or [update the CLI](../../guide/install.md#update).

Use the name of an installed standalone Loom without a version. `loom upgrade` checks npm's `latest` tag, installs only a newer version and creates no run. Installation can execute package scripts. Verify the source first and review the updated Loom before running it.

```sh
intloom loom upgrade @intloom/hello-loom --json
intloom loom info @intloom/hello-loom
```

`result.status` is `upgraded` or `current`. Compare `result.previousVersion` with the installed `result.version`. If the installed release is newer than `latest`, it stays installed. Existing runs retain their original builds. An in-place upgrade keeps the Loom's settings and storage.

When `run` or `loom info` recognizes an incompatible older installation, it suggests this command. The command leaves project dependencies, linked packages and other broken installations alone. If the running service lacks upgrade support, wait for active runs to finish and use `intloom kernel restart` with the updated CLI. Keep the same `--data-dir`. For permission errors, [check the service's npm directory](kernel.md#modules).

## Find Input Keys and Formats {#inputs}

```sh
intloom loom info @intloom/hello-loom --inputs
intloom loom info @intloom/meeting-notes --inputs
intloom loom info ./my-greeting/dist --inputs --json
```

Supply an installed package name without a version or a local build directory. With `--project DIR`, supply the name of a package enabled in that project.

Without `--project`, an existing path in the current directory takes priority over a package with the same name. Check the source in the first line or in `result.loom.source` with `--json`. If you see `local-build` and expected `npm-global`, run the lookup from a directory without that path. `loom upgrade` always takes a package name.

Hello Loom expects `nickname`. Meeting Notes reads its source from `prompt` or `files`. Use the keys listed here when [constructing input](run.md#input), even if the workspace displays friendlier labels.

## Preview Models and the Working Directory {#preview}

```sh
intloom loom info @intloom/meeting-notes
intloom loom info @intloom/meeting-notes --effort low --step-effort recheck=high --json
```

Omit `--inputs` to see model requirements, missing settings, and the working directory choice. The second command assumes support for both levels. Inspect `result.effortPlan` for expected reasoning effort and warnings by step. The `recheck` choice applies only if the minutes reach a second review.

You can't combine `--inputs` with effort options. A preview leaves settings unchanged. Account access is checked again on submission. For persistent settings, use [config](config.md).
