# Version Compatibility and Limits {#versions}

Intloom 0.8 checks `loomProtocol` against `supportedLoomProtocols: ["0.8"]` before loading code, migrating a Store or running a Loom. Package versions, the artifact format, service protocol, database schema and project configuration have independent versions.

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

## Updating to 0.8.0 {#update}

For 0.8, finish older Runs with the original CLI, stop that service and back up its entire data directory. Use a new `--data-dir DIR` for 0.8 and configure the required models again. Keep the old directory for access through the matching version. Kernel rejects incompatible services and databases. There is no automatic import of prior Runs, settings or Stores.

Rebuild **all** format `4` Looms with the matching SDK and Compiler, including those that already declare `loomProtocol: "0.8"`. The current [artifact](artifact.md) uses format `5`. Kernel rejects format `4` before creating a Run. A client using protocol `0.18` cannot use a `0.17` service. SQLite schema `17` requires a fresh directory; opening a schema `16` database fails and leaves the file unchanged.

For sources written against earlier 0.8 drafts, use `entry({ component })` and `inputHints`. Code and Agent entries use `mapInput` and `mapOutput` for adapters. In `loom.yaml`, rename any `fromEntryInput` reference to `mapInput`. The Compiler returns `manifest`. Source command receipts use `sourceDir`. Use `executionId` for component executions and `history RUN_ID --execution EXECUTION_ID` to read one record.

For Workflows from earlier drafts:

1. Move both schemas to `workflow({ inputSchema, outputSchema })`. Replace entry adapters with Step mappings or Maps.
2. Use `.step(name, component, options?)` and `.step(name, ask(request))`. Rename nodes to match `^[A-Za-z][A-Za-z0-9]*$` and update model paths.
3. Return JSON directly, using `null` for no payload. Replace result wrappers with domain values and `next` mappings with [routes](routing.md). For `forEach`, use `[CONTINUE]` to skip collection.
4. Check all exits with `intloom loom inspect`, rebuild and test successful, rejected and interrupted runs.

## Diagnose a Mismatch {#diagnose}

```sh
node --version
intloom --version
intloom kernel status
intloom loom list
```

To update an installed standalone Loom, use [loom upgrade](../cli/commands/loom.md#upgrade). If `intloom help loom` lists only `list` and `info`, update the CLI or follow the author's installation instructions.

In a source project, check `npm ls @intloom/loom-sdk` and the declarations in `loom.yaml`. Compiler doesn't implicitly upgrade older declarations. Review the [current fields](loom-yaml.md) and [entry contracts](entry.md) before rebuilding. Changing the version string alone can't migrate old components.

Rebuild older Looms with the current SDK and Compiler. Review file delivery, model purposes and control targets before running them.

## Implemented Scope {#scope}

Each Run uses one public Code, Agent or Workflow entry. Steps run sequentially. The CLI supports same-package Code tools, selected Skills, questions, file delivery and eligible Workflow continuation. Enable project-only Looms in the [project configuration](intloom-json.md). The Trip Planner Looms are private development examples.

Nested Workflows run inside the same Loom and Run. Cross-Loom invocation, concurrent loops, conversational execution, Studio Run integration, a CLI publish command and manual clearing of one Loom's data are unavailable in this version. Local execution has no security sandbox or per-operation permission prompt. See [implementation status](../loom-authoring/references/status.md) and [local security](../guide/security.md).
