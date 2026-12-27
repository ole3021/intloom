# ExecutionInfo, CodeContext, and AgentContext {#context}

Kernel supplies `CodeContext` as the second argument to `fn` and `AgentContext` to the dynamic `instructions` callback. Both extend the readonly `ExecutionInfo` fields below.

## Shared ExecutionInfo {#info}

| Field | Type | Meaning |
| --- | --- | --- |
| `mode` | `"run"` | Current execution mode |
| `runId` | `string` | Task identity, retained on continuation |
| `entryId` | `string` | Selected operation, including in Steps and tools. A single `entry` uses `main` |
| `stepName?` | `string` | Local Workflow node name |
| `stepPath?` | `StepPath` | Readonly sequence of `workflow`, `loop` and `step` segments, including zero-based loop indexes |
| `startedAt` | `string` | Original Run start time in ISO format, unchanged on continuation |
| `workDir` | `string` | Absolute business working directory |
| `tempDir` | `string` | Run-specific scratch directory, subject to cleanup |

For a Workflow invocation, `formatStepPath(path)` yields a runtime location such as `documents[16].review.check`. `formatStepPath(path, "static")` yields `documents.review.check`, the path used in model configuration. Import the helper from `@intloom/loom-sdk`.

For a standalone Loom, a Run selection takes precedence over the saved directory. Otherwise Kernel allocates a directory unless `requireWorkDir` prevents it. A project-only Loom uses its project root. See [loom.yaml](loom-yaml.md#fields).

## CodeContext {#code}

`CodeContext` includes `CodeApi`, which provides a cancellation signal and the `FileApi`, `ProcessApi`, `StorageApi`, `UserApi` and `WebApi` interfaces. Access them directly on the context. Import these types from `@intloom/loom-sdk`.

| Additional field | Contents |
| --- | --- |
| `executionId` | ID of this invocation. A retry gets a new one. Tools share their Agent's ID |
| `kernel` | `KernelInfo` with framework `version` |
| `loom` | `LoomInfo` with actual package `name`, `version`, and declaration `loomProtocol` |
| `runtime` | `RuntimeInfo` with string fields `locale`, `timeZone`, `platform`, `arch`, `nodeVersion` |
| `signal` | `AbortSignal` for cancellation |
| `fs`, `process` | [File operations](fs.md) and [managed commands](process.md) |
| `web` | [Public web search and page reading](../../skills/loom-develop/references/code.md#public-web-research) with source URLs and retrieval times |
| `storage`, `user` | [Business storage](storage.md) and [questions](ask.md) |

`runtime` describes the Kernel process. Execution metadata separately describes the worker or model adapter. `kernel` exposes version information only. There is no `context.exec`, `context.reject`, or `context.scope`.

## AgentContext {#agent}

`AgentContext` adds the final `prompt: string` to `ExecutionInfo`. Instructions are resolved before the Execution begins, so this callback has no `executionId` or `CodeApi`. For operations the model may request, declare [Code tools](tools.md).

Entry adapters, Step transforms, and Zod callbacks receive their own documented arguments. They don't receive these contexts. For directory and date choices, see [Using Context](../develop/context.md).

`tempDir` survives a pause, a pending question, a recoverable failure and an interruption awaiting recovery. Kernel removes it after completion, cancellation, permanent failure or explicit `abandon`. Keep durable files in the working directory.

Code and Workflow entries receive real absolute paths for standard file and folder inputs. Kernel keeps references to external files. Keep the originals accessible through completion and any continuation. Custom JSON strings retain their business meaning.
