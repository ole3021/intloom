# Version Compatibility and Limits {#versions}

Intloom `0.7.2` reads builds from both supported declaration formats. The existing example Looms use `0.6`. New Looms use `0.7` for named entries, Workflow questions, Agent questions and shared Store migrations. A Loom's npm version is independent of its declaration format.

## Environment and Format Requirements {#matrix}

| Component | Requirement |
| --- | --- |
| CLI environment | macOS or Linux, Node.js 26.4.0 or later |
| `loom.yaml` and compiled `schemaVersion` | `"0.6"` or `"0.7"` |
| `loom.json` → `artifact.formatVersion` | `1` for `"0.6"`, `2` for `"0.7"` with `entry`, `3` for `"0.7"` with `entries` |
| Project `intloom.json` | `"0.6"` |
| CLI–Kernel operations / lifecycle control | `0.16` / `1` |
| System SQLite schema | `15` |
| `@intloom/hello-loom` | No model required |
| `@intloom/meeting-notes` | Configure `default` and `reasoning` |

## Updating to 0.7.2 {#update}

- Update the CLI and inspect `intloom kernel upgrade --plan` before replacing a running `0.7.1` Kernel. The new business protocol carries entry selection and local project sources. Existing single-entry packages still work. Use `main` to find their Runs, including older records without an entry ID.
- For a package with several operations, update the SDK and build tools together. Specify `--entry ID` in scripts. Use `intloom wait RUN_ID --json` to wait for completion or a request for attention.
- To try a project build, use `intloom project add ./dist --project DIR`. The project records a `file:` source. Review that path before sharing the configuration.

When upgrading from an earlier release, also check these changes introduced in `0.7.1`:

- Use `intloom dev init DIR` to scaffold a Loom. `intloom init` now [enables projects](intloom-json.md#init) in existing directories.
- Review every [file write](fs.md). `fs.write` now refuses existing targets by default, including calls from older builds. Set `overwrite: true` where replacement is intended. Replace `fs.save` with `fs.write` and `deliver: true` in new source. Older packaged calls to `fs.save` still require an existing parent directory.
- Use a matching Kernel for builds containing `fileOperations`. Older builds may have no path preview.
- Project Looms now share one Store per real root and package name. The former global-installation-specific project Store stays on disk and is not merged. Finish pending Runs before upgrading and retain project files and backups.

## Diagnose a Mismatch {#diagnose}

```sh
node --version
intloom --version
intloom kernel status
intloom loom list
```

To update an installed standalone Loom, use [loom upgrade](../cli/commands/loom.md#upgrade). If `intloom help loom` lists only `list` and `info`, update the CLI or follow the author's installation instructions.

In a source project, check `npm ls @intloom/loom-sdk` and the declarations in `loom.yaml`. Compiler doesn't implicitly upgrade older declarations. Review the [current fields](loom-yaml.md) and [entry contracts](entry.md) before rebuilding. Changing the version string alone can't migrate old components.

Use `intloom kernel upgrade --plan` to [check the service before upgrading](../guide/install.md#update). A `0.6.x` service on protocol `0.13` can finish or terminate its active tasks. It cannot pause them. For older artifacts lacking Agent position metadata, rebuild to enable Step effort overrides. Existing Runs keep their pinned builds.

## Implemented Scope {#scope}

Each Run uses one public Code, Agent or flat Workflow entry. Steps run sequentially. The CLI supports same-package Code tools, selected Skills, questions, file delivery and eligible Workflow continuation. Project packages require explicit [project configuration](intloom-json.md). The Trip Planner projects are private development examples.

Nested Workflows, cross-Loom invocation, conversational execution, Studio Run integration, a CLI publish command, and manual clearing of one Loom's data are unavailable in this version. Local execution has no security sandbox or per-operation permission prompt. See [implementation status](../loom-authoring/references/status.md) and [local security](../guide/security.md).
