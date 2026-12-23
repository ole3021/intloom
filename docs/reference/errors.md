# Runtime Errors and Validation Issues {#errors}

Kernel converts failures to `LoomError` and exposes a serializable error record. A Loom author can throw an ordinary `Error`. Use the `type` field to classify a failure and `details` to locate it.

## Error Record {#fields}

| Field | Contract |
| --- | --- |
| `type` | Required category listed below |
| `message` | Nonempty explanation of the failure |
| `info?` | Suggested corrective action in plain text |
| `details?` | JSON object with additional context such as `stage`, `tool`, or `issues` |
| `cause?` | Serialized cause with `name` and optional `message`, when available |

The original exception exists in the throwing process. Across a process boundary, inspect the recorded fields. Don't depend on a stack trace, `instanceof`, or a particular message translation.

## Categories {#types}

| `type` | Typical cause and first check |
| --- | --- |
| `load` | Missing or incompatible package, module, or definition. Check the selected build |
| `validation` | Invalid request, schema mismatch, or invalid Step result. Check fields and stage |
| `execution` | Business callback threw, a model call failed, or the OS rejected an operation |
| `authorization` | Access denied, for example an undeclared Agent tool request |
| `cancelled` | Execution was cancelled. Inspect any completed effects |
| `internal` | Framework operation failed. Retain the version, Run ID, and relevant history |

## Locate a Failure {#issues}

A schema mismatch can include `details.issues[]` with `code`, `path`, and `message`. A `path` of `["files", 0]` identifies the first file. Throwing inside a refinement can produce `execution` instead. A file conflict uses `details.code: "EEXIST"`; that OS code is separate from the error category.

`RunOutcome.error` is present on failed or cancelled Runs. A business rejection can finish normally and supply `RunOutcome.value`. A field named `error` inside that value has no effect on Run status. A rejected answer can leave its question open for correction. See [handling errors](../develop/errors.md), [state](state.md), and [build diagnostics](build.md#diagnostics).

History may retain input, errors, and previous attempts. Keep credentials and source material out of error messages.
