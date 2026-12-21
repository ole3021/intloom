# Version Compatibility and Limits {#versions}

Intloom `0.7.0` reads builds from both supported declaration formats. The existing example Looms use `0.6`. New projects use `0.7` for Workflow questions, Agent questions and shared Store migrations. A Loom's npm version is independent of its declaration format.

## Environment and Format Requirements {#matrix}

| Component | Requirement |
| --- | --- |
| CLI environment | macOS or Linux, Node.js 26.4.0 or later |
| `loom.yaml` and compiled `schemaVersion` | `"0.6"` or `"0.7"` |
| `loom.json` → `artifact.formatVersion` | `1` for `"0.6"`, `2` for `"0.7"` |
| Project `intloom.json` | `"0.6"` |
| CLI–Kernel operations / lifecycle control | `0.14` / `1` |
| System SQLite schema | `15` |
| `@intloom/hello-loom` | No model required |
| `@intloom/meeting-notes` | Configure `default` and `reasoning` |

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

The CLI supports a single public Code, Agent, or flat Workflow entry, same-package Code tools, selected Skills, questions, file delivery, and eligible Workflow continuation. Project packages require explicit [project configuration](intloom-json.md). The Trip Planner projects are private development examples.

Nested Workflows, cross-Loom invocation, conversational execution, Studio Run integration, a CLI publish command, and manual clearing of one Loom's data are unavailable in this version. Local execution has no security sandbox or per-operation permission prompt. See [implementation status](../loom-authoring/references/status.md) and [local security](../guide/security.md).
