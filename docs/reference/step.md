# Step Options and Data Flow {#step}

Use `.step(name, component, options?)` for Code, Agent, `ask(...)` or a built Workflow. The component receives the preceding business value directly unless an input mapping changes it. `label` and Agent `modelOptions` preserve this connection.

## Options {#options}

| Field | Behavior |
| --- | --- |
| `input?`, `output?` | A function `fn` is shorthand for `{ transform: fn }`. The object form can also specify a schema. |
| `input.transform?` | `(value, step) => supplied` selects the value for input validation |
| `input.schema?` | Zod schema producing input accepted by the component |
| `output.schema?` | Zod schema accepting the component return or the parsed Agent result |
| `output.transform?` | `(value, step) => result` returns the JSON value to commit |
| `route?` | One fixed target, `{ by, cases }` or `{ select, cases }`. See [routing](routing.md) |
| `label?` | Progress text. Use `name` for references and routes |
| `modelOptions?` | Agent positions only. Overrides the Agent's [effort suggestion](models.md#effort) here |

Both transforms may return promises. Neither receives `CodeContext`. Put external operations in the component.

`.step("approve", ask(request))` commits the accepted answer directly. It allows `label`, an output transform and `route`. A static [question](ask.md) may use Zod. A factory can use JSON Schema. See [Workflow questions](../../skills/loom-develop/references/workflow.md#workflow-questions) for a complete example.

## WorkflowView {#view}

Both callbacks receive a readonly view of the same pre-commit state:

| Member | Meaning |
| --- | --- |
| `step.name` | Current position |
| `step.previous?.name` | Last executed position, absent on the first step |
| `step.input` | Parsed input of the current Workflow |
| `step.steps` | Prior committed results keyed by step name. Skipped positions are absent |
| `step.loop` | Inside a loop: original `input`, zero-based `index` and `total` or `max` |

The first `input.transform` receives the parsed Workflow input, or the item or state at the start of a loop round. Later positions receive the actual predecessor's value. At a join this can be a union of several result types.

For instance, the save step in Meeting Notes selects `step.steps.revise ?? step.steps.draft`. The incoming result describes a review. The selected earlier result contains the minutes.

## Schema Selection {#schema}

For Code, an explicit Step schema replaces the corresponding Code default. For example, `input: { transform: row => row.count, schema: z.number().transform(String) }` supplies text to Code. A child Workflow always validates its own input and output inside any Step mappings.

For an Agent, the prepared input must fit [AgentInput](agent.md#input). Its `resultSchema` runs first, followed by a distinct Step output schema. A failed execution skips `output.transform`. A successful execution can still be followed by a transform or routing failure before the step commits.
