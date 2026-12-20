# How Questions Reach the User {#interaction}

When Code calls `context.user.ask`, the execution process creates a question and waits. Kernel records the question so a client can answer it later, including from another terminal connected to the same service.

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-interaction-compact.svg" width="336" height="561" />
    <img src="../diagrams/internals-interaction.svg" width="720" height="512" alt="Code waits for the client to answer. The execution process validates the reply. Kernel records a valid answer or permitted skip before Code continues. An invalid answer or deferral leaves the question open." />
  </picture>
</figure>

## What Travels to the Client {#question}

Consider the optional human check in the [developer guide](../develop/interaction.md): should Friday stay in the minutes as a proposed date? The question includes the wording, supporting context, mode, and permitted actions. A choice question also includes its options. The executable answer schema stays in the execution process.

Kernel associates the `questionId` with the Run and EXE. A workspace can show pending questions from a state snapshot. A command-line client can use the same ID to [answer](../cli/commands/answer.md). The Run can remain in the `running` phase throughout the wait.

## What Makes an Answer Final {#answer}

The execution process checks that the answer matches the mode, applies any author schema, and checks the mode again. Kernel records the submission and its outcome before the waiting function continues. A confirmation of `false` counts as a valid answer.

An invalid answer leaves the question `pending` with a draft and issues. A permitted deferral leaves it `deferred`. In both cases, the same ID works for a later submission. An accepted answer or allowed skip closes it. The current view drops old validation issues while history preserves the earlier attempt.

## Closing a Client or Stopping the Run {#stop}

Closing the workspace leaves the service and the waiting function active. Cancelling the Run interrupts the wait. Finalization closes unresolved questions as cancelled. A later retry of a Workflow step can execute `ask` again and create a new ID.

The published Meeting Notes uses automated review. Its final issue list is a [business outcome](delivery.md), with no waiting function or question ID. For supported question types, see [user.ask](../reference/ask.md).
