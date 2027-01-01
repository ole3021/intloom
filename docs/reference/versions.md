# Version Compatibility and Limits {#versions}

Intloom CLI 0.9.2 uses Kernel 0.9.2. Before loading code, migrating a Store or running a Loom, Kernel checks `loomProtocol` against `supportedLoomProtocols: ["0.8"]`. Package versions, the artifact format, service protocol, database schema and project configuration have independent versions.

## Environment and Format Requirements {#matrix}

| Component | Requirement |
| --- | --- |
| CLI environment | macOS or Linux, Node.js 26.4.0 or later |
| `loom.yaml` / `loom.json` → `loomProtocol` | `"0.8"` |
| `loom.json` → `artifact.formatVersion` | `5` |
| Project `intloom.json` | `"0.6"` |
| CLI–Kernel operations / lifecycle control | `0.18` / `1` |
| SQLite | `17` |
| `@intloom/hello-loom` | No model required |
| `@intloom/meeting-notes` | Configure `default` and `reasoning` |

## Data and builds when updating {#update}

When upgrading from CLI 0.9.0 or 0.9.1 to 0.9.2, keep your data directory, model settings and existing format `5` builds. If upgrading from 0.8.4, also update [scripts](../cli/commands/scripts.md) that expect an immediate receipt.

To declare a [default entry](loom-yaml.md#entries), use Intloom 0.9.1 or later to build, preview and run the Loom. Intloom 0.9.0 rejects `defaultEntry` in `loom.yaml` and `loom.json`. Older clients also reject previews containing the new field. Update the CLI and Kernel together.

Read-only commands can reuse a running older service. Check `intloom kernel status`. If an older Kernel is active, review `intloom kernel upgrade --plan`, then use `intloom kernel upgrade --wait` to [upgrade after active Runs finish](../cli/commands/kernel.md#upgrade).

When moving from a pre-0.8 Kernel, use a new `--data-dir DIR` and configure the required models there. Kernel rejects incompatible services and databases. It leaves the old database unchanged and does not import Runs, settings or Stores. Keep the original directory and matching CLI to access older Runs.

Kernel requires [artifact format `5`](artifact.md) even when a Loom already declares `loomProtocol: "0.8"`. It rejects format `4` before creating a Run.

## Diagnose a Mismatch {#diagnose}

```sh
node --version
intloom --version
intloom kernel status
intloom loom list
```

To update an installed standalone Loom, use [loom upgrade](../cli/commands/loom.md#upgrade).

In a Loom source project, run `npm ls @intloom/loom-sdk` and check the [declaration](loom-yaml.md) and [entry contracts](entry.md). Run `intloom loom inspect` to preview the entries and model requirements, then `intloom loom build` to create the build.

## Implemented Scope {#scope}

Each Run uses one public Code, Agent or Workflow entry. Steps run sequentially. The CLI supports same-package Code tools, selected Skills, questions, file delivery and eligible Workflow continuation. Enable project-only Looms in the [project configuration](intloom-json.md). The Trip Planner Looms are private development examples.

Nested Workflows run inside the same Loom and Run. Cross-Loom invocation, concurrent loops, conversational execution, Studio Run integration, a CLI publish command and manual clearing of one Loom's data are unavailable in this version. Local execution has no security sandbox or per-operation permission prompt. See [implementation status](../../skills/loom-develop/references/status.md) and [local security](../guide/security.md).
