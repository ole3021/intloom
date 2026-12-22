# Run State, History, and Reconnection {#records}

Kernel stores what happened and maintains a current view of the Run. History answers “How did we get here?” A snapshot answers “Where are we now?” The final business content is available through a separate result read.

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-records-compact.svg" width="336" height="478" />
    <img src="../diagrams/internals-records.svg" width="720" height="398" alt="One SQLite transaction updates history and current records. A snapshot includes the state, revision and cursor. The client follows events after that cursor and reads the result separately by Run ID." />
  </picture>
</figure>

## A Consistent Starting Point {#snapshot}

Kernel commits RunState, question and execution records together with their history. It retains prepared inputs, the next position, committed results and accepted answers for recovery. Clients get a smaller view. Live process handles and connections belong to the host. Provider credentials remain in system credential storage.

Suppose the workspace opens just as Meeting Notes finishes `review`. If the client read progress and started listening independently, it could miss the transition to `save`. Kernel reads the state and corresponding history cursor together. A client subscribes after that cursor.

The snapshot includes the actual package, current Workflow position, invocations, questions, and file receipts. `revision` advances when state changes. A history event can advance the cursor without changing the revision. See [snapshot fields](../reference/state.md#snapshot).

## Keeping a Client in Sync {#events}

The local service streams events using Server-Sent Events. A client retains each event's cursor and applies only its `updateState`, if present. A delivery can update a single path. A question update can move that question out of the pending list.

After a disconnect, the client can continue from the last consumed cursor. A gap requires a fresh snapshot. For host integrations, `observeRun` and `observeRunHistory` handle this sequence. Reconnecting a reader never resubmits a write.

## Looking Back After a Retry {#history}

History pages preserve an upper bound while the client reads them. A snapshot cursor can serve as that bound, so the history and current view describe the same instant. Open a specific `historyId` for the recorded detail or an `executionId` for an invocation.

Reading a past result needs no installed package. An unreadable Run appears in `issues` on the list page. A history item that cannot be interpreted can appear as `unavailable`. Other readable records remain accessible. Continuing a Workflow still requires a supported, verified build.

If the first review failed because of an invalid model reply and the retry succeeded, both attempts remain visible. Rebuilding state from history doesn't invoke the model or touch the original minutes. History details can include sensitive inputs and answers. See [history commands](../cli/commands/history.md) and [local data](../guide/security.md#where).
