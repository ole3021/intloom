# Inspecting and Updating Looms: loom {#loom}

Use `loom list` to check installed or project-enabled Looms. Use `loom info` to see what one of them needs. Neither command installs packages or creates runs.

## List Available Looms {#list}

```sh
intloom loom list
intloom loom list --project ./my-project --json
```

The first command lists managed defaults and global installations. A managed default takes priority for the same name. The second lists Looms in an existing project. Enable the packages in the project's [intloom.json](../../reference/intloom-json.md) first. If an item is unavailable, check the installation location and version in the diagnostic.

## Manage Standalone Versions {#versions}

```sh
intloom loom install @intloom/hello-loom
intloom loom versions @intloom/hello-loom --json
intloom loom install @intloom/hello-loom@0.8.0
intloom loom use @intloom/hello-loom@0.8.0
```

`loom install NAME[@VERSION]` uses npm with install scripts disabled and stores a verified copy under `packages/` in the data directory. The first explicit installation sets a default. Later installations keep that default. Use `--from-global` to copy an existing npm installation with its dependencies and keep its settings and shared data. The global files stay in place.

`loom versions` lists every managed version. To run one without changing the default, use `intloom run --package NAME@VERSION`. Use `loom use NAME@VERSION` to change the default. Before using `loom remove NAME@VERSION` on a default with other versions installed, select another default. Removal preserves data and builds retained for existing runs.

## Upgrade the Default {#upgrade}

Use `loom upgrade` for an installed standalone Loom. If your CLI lacks these commands, [update the CLI](../../guide/install.md#update).

Supply the bare name. The command checks npm's `latest` tag and selects a newer release when available. It can also replace an incompatible legacy selection with a managed release. It creates no run. Check the source first: changing the default can execute the author's migrations.

```sh
intloom loom upgrade @intloom/hello-loom --json
intloom loom info @intloom/hello-loom
```

`result.status` is `upgraded` or `current`. Compare `result.previousVersion` with the selected `result.version`. A compatible default newer than `latest` stays selected. Existing runs retain their original builds. Versions share the Loom's settings and shared Store.

The command leaves project dependencies and global files alone. Keep the same `--data-dir`. For permission errors, [check the installation and cache directories](kernel.md#modules).

## Migrate Shared Data {#migrate}

Check `result.store` in `loom info TARGET --json` when present. `ready` means this build can use the data. For `migration-required`, select the managed version with `loom use NAME@VERSION`. For a local build or project use one of these commands:

```sh
intloom loom migrate ./my-greeting/dist
intloom loom migrate NAME --project ./my-project
```

Intloom runs the author's migrations on a copy and keeps the previous Store as a backup. If migration fails, the previous data and default stay active. `incompatible` means the selected build lacks the applied migrations. Select a compatible version. Switching back to older code cannot reverse the data change.

`migration-blocked` lists the earlier runs that still need the shared data. Finish or cancel open runs, including paused ones. For a failed Workflow, [resume or give up continuation](cancel-resume.md#abandon) before retrying. Past results, files and each run's private Store are outside the migration.

## Find Input Keys and Formats {#inputs}

```sh
intloom loom info @intloom/hello-loom --inputs
intloom loom info @intloom/meeting-notes --inputs
intloom loom info ./my-greeting/dist --inputs --json
```

Supply an installed package name, an exact installed version or a local build directory. With `--project DIR`, supply the bare name of a package enabled in that project.

`intloom loom info ./dist` works even before a project-only Loom is enabled. It verifies the build and dependencies and shows entries, input hints, model purposes, permissions, known paths and build ID. It does not import business code, initialize a Store or submit a Run. Check the enabled project separately for actual settings, paths and migration requirements.

This static preview rejects `--effort` and `--step-effort` because it has no project settings. After enabling the build, use `intloom loom info NAME --project DIR --entry ID --effort low` to check a choice against the selected model.

For several entries, `loom info` lists all operations and marks the declared default, if any. With `--json`, read `result.entries` and the optional `result.defaultEntry`. The full preview lists the model purposes for the whole package. Use `intloom loom info ./dist --entry save --inputs` to see just the fields for one operation.

Without `--project`, an existing path in the current directory takes priority over a package with the same name. Check the source in the first line or in `result.loom.source` with `--json`. If you see `local-build` and expected `managed` or `npm-global`, run the lookup from a directory without that path. `loom upgrade` always takes a package name.

Hello Loom expects `nickname`. Meeting Notes reads its source from `prompt` or `files`. Use the keys listed here when [constructing input](run.md#input), even if the workspace displays friendlier labels.

## Preview Models and the Working Directory {#preview}

```sh
intloom loom info @intloom/meeting-notes
intloom loom info @intloom/meeting-notes --effort low --step-effort recheck=high --json
```

Omit `--inputs` to see model requirements, missing settings, and the working directory choice. The second command assumes support for both levels. Inspect `result.effortPlan` for expected reasoning effort and warnings by step. The `recheck` choice applies only if the minutes reach a second review.

You can't combine `--inputs` with effort options. A preview leaves settings unchanged. Account access is checked again on submission. For persistent settings, use [config](config.md).
