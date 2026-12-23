# Handling Errors and Recovery {#errors}

Did the material fail a business rule, or was the program unable to complete the assessment? In the first case, give users an evidence-based conclusion. In the second, preserve the failure and the work already completed.

## Decide Where to Handle a Problem {#decision}

| Situation in Meeting Notes | Appropriate response |
| --- | --- |
| Both text and a file submitted | Reject the incompatible input at the public schema |
| Readable file containing only whitespace | Explain the missing material and finish normally |
| Problems persist after revision | List issues and suggestions, finish normally, and withhold the file |
| Model returned malformed JSON | Fail the execution and preserve validation details |
| Filename already exists | Try the next name in the conflict handler |
| Read-only directory or disk failure | Propagate the error and avoid claiming the minutes were saved |

Return a business decision such as `{ delivered: false, reason: "review_failed" }` as ordinary data. Use a [route](../reference/routing.md) to choose the next step. Throw an ordinary `Error` for a technical failure. Catch an error in a component when you can recover, apply a defined fallback, or clean up resources.

## Respond to Cancellation {#cancel}

Check `context.signal.throwIfAborted()` before starting expensive work. Pass the signal to network APIs that support it. Hello Loom can still return a greeting when the weather service is unavailable. A user cancelling the task is a separate case. Avoid turning cancellation into a default value in a broad catch block.

## Make a Step Safe to Retry {#retry}

Consider a process interruption after `fs.write` with `deliver: true` succeeds but before Kernel records the successful Code invocation. The file receipt can survive even though executing the step again may create another file. Once the invocation succeeds on record, a failure in the step's output mapping can reuse that result.

Decide whether repeated external effects are acceptable. If an external service supports idempotency keys, combine `runId`, the full [step path](../reference/context.md#info) and a business operation identifier to identify the same write. A retry gets a new `executionId`, so it can't serve as that key on its own.

Only eligible Workflows support [explicit continuation](../cli/commands/cancel-resume.md#resume). Read history and file receipts first. See the [error reference](../reference/errors.md) for fields and [recovery internals](../internals/recovery.md) for interruptions and step commits.
