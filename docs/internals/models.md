# Model Selection and Tool Calls {#models}

An Agent declares its purpose, instructions, optional tools, and result shape. Kernel resolves the user's model settings, supervises the exchange with the provider, and records what the service reports. One Agent Execution can cover several model rounds.

<figure class="docs-diagram">
  <picture>
    <source media="(max-width: 679px), (min-width: 769px) and (max-width: 979px)" srcset="../diagrams/internals-models-compact.svg" width="336" height="552" />
    <img src="../diagrams/internals-models.svg" width="720" height="426" alt="The Agent position and user settings determine the model and effort. Tool results go back to the model within the same Agent Execution. The Agent returns the final text unless a result schema requires JSON parsing and validation." />
  </picture>
</figure>

## Planning a Call {#planning}

Meeting Notes uses its reviewer at two positions. `review` suggests medium effort; `recheck` suggests high. Both request the same `reasoning` purpose. A user can select one model for that purpose and change the effort for a single position. The [precedence rules](../reference/models.md#effort) determine what gets requested.

During preparation, the execution process resolves the invocation's instructions, reads selected Skill bodies, and projects the input side of any result schema. The model sees the material supplied in the prompt. Earlier step values are available only when the Loom includes them.

## When the Model Requests a Tool {#tools}

The [Trip Planner](../../examples/trip-planner/README.md) development example lets the model look up advice for a chosen pace. The provider process sends a tool request back to Kernel. Kernel checks the declared name and execution, then asks the managed Loom process to validate arguments and run the Code. Its result can inform the next model round.

The tool shares its Agent's execution ID and uses the Run's resources. Tool records retain the call name, timing, and status. See [tool calls and model rounds](../reference/tools.md#limits) for how to monitor usage and stop a Run.

## From Reply to Result {#reply}

For a structured review, the adapter selects final answer text. The execution process decodes JSON and applies the original [result schema](../reference/structured-output.md). A valid negative review can lead to revision. An invalid reply fails the call.

The Agent receipt can record the requested and reported effort separately. Usage can be available even if result validation later fails. Missing usage remains unknown. Check [history](../cli/commands/history.md#usage) to distinguish these observations from the original plan.
