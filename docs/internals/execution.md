# Run Admission and Component Execution {#execution}

Kernel creates a Run when it accepts a request. Each invocation of Code or an Agent as an entry or Workflow step gets a separate execution record, or EXE. A Run can fail during input preparation before it creates its first EXE.

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-execution-compact.svg" width="336" height="556" />
    <img src="../diagrams/internals-execution.svg" width="720" height="440" alt="Kernel checks the installation, models and directory before issuing a receipt and Run ID. Invalid input can end the Run with zero EXEs. Each Code or Agent invocation gets one EXE. The step must finish output processing and routing before it can commit." />
  </picture>
</figure>

## The Acceptance Boundary {#admission}

Before acceptance, Kernel checks the selected installation and all potentially required models. Meeting Notes requires `default` and `reasoning` even if the first step will discover an empty file. Missing model configuration can prevent a Run from being created.

Kernel writes the request receipt and initial Run state together. A client that loses the response can use its [request ID](../cli/commands/receipt.md) to find the Run. Business input parsing follows that commit. For example, a submitted empty nickname can have a Run ID and a validation error with zero EXEs.

## A Workflow Attempt {#workflow}

After parsing the public input and applying any adapter, Kernel records the prepared input and first position. It records each Step attempt before invoking a component or [asking a question](interaction.md). When a component runs, Kernel retains the actual input and records the component's conclusion. A successful return or accepted answer goes through output processing and route selection. Only `step.commit` advances the Workflow.

In Meeting Notes a passing first draft follows `prepare → analyze → draft → review → save`. That path creates five EXEs. A revision adds `revise` and `recheck`, each with a fresh EXE even though both reuse existing definitions.

The Workflow coordinator and its transforms have no EXE of their own. A model can [call Code tools](models.md#tools) several times during an Agent invocation. Those calls all belong to the same Agent EXE.

## Why an EXE Can Succeed Before a Run Fails {#commit}

A reviewer can return a valid assessment and still be followed by a failing route transform. Its EXE remains successful, while the step lacks a commit. Read [history](../cli/commands/history.md#detail) around the failure, including the transform boundaries and route. The difference determines [which work can be retried](recovery.md).
