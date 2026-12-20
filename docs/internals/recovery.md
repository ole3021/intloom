# Interruption, Finalization, and Workflow Continuation {#recovery}

After a service interruption, Kernel first determines whether the earlier processes have stopped and what the existing records establish. This can settle a Run without executing Loom code. Retrying an unfinished Workflow step requires an explicit request.

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-recovery-compact.svg" width="336" height="562" />
    <img src="../diagrams/internals-recovery.svg" width="720" height="412" alt="The result remains not-ready until the service confirms the old processes have stopped. Kernel checks for cancellation, recorded completion or unfinished work. Only an explicit resume of an eligible Workflow retries a step." />
  </picture>
</figure>

## Establishing That Work Has Stopped {#stop}

Closing a workspace normally leaves the scheduling service active. If the host itself stops unexpectedly, a new local service checks the recorded execution process and managed command groups. A command's leader can exit while another group member remains active.

The service probes for remaining processes without terminating them. Insufficient launch records or uncertain stop evidence can keep the Run `open` and its result `not-ready`. Reading the result or reopening a page doesn't trigger a retry.

## Settling from Records {#settle}

An accepted cancellation takes priority. Otherwise a recorded entry delivery or a committed terminal step can supply the result. For an entry with an output adapter, a successful EXE alone doesn't establish delivery. An unfinished invocation can be finalized as failed. If required finalization information is missing, the result can remain pending.

No additional model reply is needed to settle a committed review decision. Cleanup and declared output checks can still affect the reported outcome. See [delivery](delivery.md).

## Retrying an Uncommitted Step {#resume}

Suppose the review reply in Meeting Notes is malformed. `prepare`, `analyze`, and `draft` have committed. `review` has a failed EXE and no step commit. After an explicit [resume](../cli/commands/cancel-resume.md#resume), the same Run reopens and starts a new `review` attempt. It reuses the committed draft and gets a new EXE ID. The earlier failure remains in history.

Kernel verifies the retained installation, step, original working directory, and current model requirements before accepting the continuation. Supply per-attempt environment variables again. Cancelled and normally completed tasks, standalone Code or Agent entries, and Workflows without a retryable position can't use this path.

## External Effects Survive {#effects}

A file save or storage update can succeed just before the step commit is interrupted. The next attempt might repeat it. Meeting Notes preserves an existing file by choosing another name. For external writes that must happen only once, use a stable business key and check the remote system before retrying. See [designing safe retries](../develop/errors.md#retry).
