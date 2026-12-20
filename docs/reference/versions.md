# Version Compatibility and Limits {#versions}

The examples use the `0.6` declaration format. Install commands without a version use npm's `latest` tag by default. Framework packages and individual Looms are released independently, so check the installed versions before relying on an optional command or result field.

## Environment and Format Requirements {#matrix}

| Component | Requirement |
| --- | --- |
| CLI environment | macOS or Linux, Node.js 26.4.0 or later |
| `loom.yaml`, compiled `schemaVersion`, project `intloom.json` | String `"0.6"` |
| `loom.json` → `artifact.formatVersion` | Number `1` |
| Local CLI–Kernel protocol | `0.13` |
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

If the running service uses an incompatible protocol, let active tasks finish and [stop the service safely](../guide/install.md#update) before switching versions. For older artifacts lacking Agent position metadata, rebuild to enable Step effort overrides. A fresh build doesn't replace the pinned build of an existing Run.

## Implemented Scope {#scope}

The CLI supports a single public Code, Agent, or flat Workflow entry, same-package Code tools, selected Skills, questions, file delivery, and eligible Workflow continuation. Project packages require explicit [project configuration](intloom-json.md). The Trip Planner projects are private development examples.

Nested Workflows, cross-Loom invocation, conversational execution, Studio Run integration, a CLI publish command, and manual clearing of one Loom's data are unavailable in this version. Local execution has no security sandbox or per-operation permission prompt. See [implementation status](../loom-authoring/references/status.md) and [local security](../guide/security.md).
