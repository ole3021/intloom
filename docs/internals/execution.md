# Run Admission and Component Execution {#execution}

Kernel creates a Run when it accepts a request. Kernel records one Execution each time an entry or Workflow step invokes Code or an Agent. A Run can fail during input preparation before it creates its first Execution.

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-execution-compact.svg" width="336" height="556" />
    <img src="../diagrams/internals-execution.svg" width="720" height="440" alt="Kernel checks the installation, models and directory before issuing a receipt and Run ID. Invalid input can end the Run with zero Executions. Each Code or Agent step invocation gets one Execution. The step must finish output processing and routing before it can commit." />
  </picture>
</figure>

## The Acceptance Boundary {#admission}

Before acceptance, Kernel checks the selected installation and all potentially required models. Meeting Notes requires `default` and `reasoning` even if the first step will discover an empty file. Missing model configuration can prevent a Run from being created.

Kernel writes the request receipt and initial Run state together. A client that loses the response can use its [request ID](../cli/commands/receipt.md) to find the Run. Business input parsing follows that commit. For example, a submitted empty nickname can have a Run ID and a validation error with zero Executions.

## A Workflow Attempt {#workflow}

Kernel validates the Workflow input and records it with the first position. It records each Step attempt before invoking Code or an Agent, entering a child Workflow or [asking a question](interaction.md). A successful return or accepted answer goes through output processing and route selection. Each `step.commit` records the transition and the next position together.

In Meeting Notes a passing first draft follows `prepare → analyze → draft → review → save`. That path creates five Executions. A revision adds `revise` and `recheck`, each with a fresh Execution even though both reuse existing definitions.

For a blank file, `prepare` routes to `explain`. That Map commits its own result, so this path has two committed nodes and one Execution. A model can [call Code tools](models.md#tools) several times during an Agent invocation. Those calls all belong to the same Agent Execution.

## Entering and Leaving a Scope {#scope}

The execution stack holds an active frame for each child call and loop. A call records the child's input and starts with empty results. A loop records its current iteration and exposes earlier results from the enclosing scope. A completed child returns one validated value to its caller, which can then transform and route it. Only a return from the root can finish the Run.

For example, `documents[16].review.check` identifies a step in the seventeenth document's review. Its [structured path](../reference/context.md#info) distinguishes the loop, call and step. Kernel uses the static path `documents.review.check` to select model settings and tools, and the indexed path to associate questions, attempts and commits with a particular review.

## Why an Execution Can Succeed Before a Run Fails {#commit}

A reviewer can return a valid assessment and still be followed by a failing route transform. Its Execution remains successful, while the step lacks a commit. Read [history](../cli/commands/history.md#detail) around the failure, including the transform boundaries and route. The difference determines [which work can be retried](recovery.md).
