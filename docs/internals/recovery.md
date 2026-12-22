# Interruption, Finalization, and Workflow Continuation {#recovery}

After a crash, Kernel checks whether the earlier processes have stopped and what the existing records establish. It can settle the Run without executing Loom code. A requested pause follows a separate path.

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-recovery-compact.svg" width="336" height="562" />
    <img src="../diagrams/internals-recovery.svg" width="720" height="412" alt="After a crash, the result remains not-ready until the service confirms the old processes have stopped. Kernel checks for cancellation, recorded completion or unfinished work. An explicit resume can retry a failed Workflow step." />
  </picture>
</figure>

## Establishing That Work Has Stopped {#stop}

Closing a workspace normally leaves the scheduling service active. If the host itself stops unexpectedly, a new local service checks the recorded execution process and managed command groups. A command's leader can exit while another group member remains active.

The service probes for remaining processes without terminating them. Insufficient launch records or uncertain stop evidence can keep the Run `open` and its result `not-ready`. Reading the result or reopening a page doesn't trigger a retry.

## Settling from Records {#settle}

An accepted cancellation takes priority. Otherwise a recorded entry delivery or a committed terminal step can supply the result. For an entry with an output adapter, a successful EXE alone doesn't establish delivery. An unfinished invocation can be finalized as failed. If required finalization information is missing, the result can remain pending.

No additional model reply is needed to settle a committed review decision. Cleanup and declared output checks can still affect the reported outcome. See [delivery](delivery.md).

## Pauses and Upgrades {#pause}

`pausing` stops the current attempt and any managed commands. Once stopped, a Workflow can remain `paused` without final cleanup. Both phases are `open`. Cancellation takes priority. A user pause stays in effect through a service restart or upgrade.

For 0.8, finish older Runs with the original CLI, stop that service and back up its entire data directory. Use a new `--data-dir DIR` for 0.8 and configure the required models again. Keep the old directory for access through the matching version. Kernel rejects incompatible services and databases. There is no automatic import of prior Runs, settings or Stores.

## Retrying an Uncommitted Step {#resume}

Suppose the review reply in Meeting Notes is malformed. `prepare`, `analyze`, and `draft` have committed. `review` has a failed EXE and no step commit. After an explicit [resume](../cli/commands/cancel-resume.md#resume), the same Run reopens and starts a new `review` attempt. It reuses the committed draft and gets a new EXE ID. The earlier failure remains in history.

Resume uses the original Run ID, entry, pinned build, working directory and committed inputs. A successful recorded EXE resumes at output conversion. After a Step commit, execution continues at the next position. A failed `map`, `reduce` or `until` retries the end of that round without repeating the body. Effects performed before a result was durably recorded can repeat; use idempotent writes or business keys.

`tempDir` survives a pause, a pending question, a recoverable failure and an interruption awaiting recovery. Kernel removes it after completion, cancellation, permanent failure or explicit `abandon`. Keep durable files in the working directory.

## External Effects Survive {#effects}

A file save or storage update can succeed just before the step commit is interrupted. The next attempt might repeat it. Meeting Notes preserves an existing file by choosing another name. For external writes that must happen only once, use a stable business key and check the remote system before retrying. See [designing safe retries](../develop/errors.md#retry).
