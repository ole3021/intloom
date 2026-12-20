# Step Options and Data Flow {#step}

`.step(name, options)` connects incoming data to a component and turns its return into a [Workflow result](routing.md). The input transform runs before input validation. The output transform runs after component output validation.

## Options {#options}

| Field | Behavior |
| --- | --- |
| `exec` | Required Code or Agent definition |
| `input.transform?` | `(value, step) => supplied` selects the value for input validation |
| `input.schema?` | Zod schema producing input accepted by `exec` |
| `output.schema?` | Zod schema accepting the component return or the parsed Agent result |
| `output.transform?` | `(value, step) => result` returns a `WorkflowStepResult` or `undefined` |
| `next?` | Static map from route identifiers to later positions or `_completed_` |
| `modelOptions?` | Agent positions only. Overrides the Agent's [effort suggestion](models.md#effort) here |

Both transforms may return promises. Neither receives `CodeContext`. Put external operations in the component.

## WorkflowView {#view}

Both callbacks receive a readonly view of the same pre-commit state:

| Member | Meaning |
| --- | --- |
| `step.name` | Current position |
| `step.previous?.name` | Last executed position, absent on the first step |
| `step.input` | Parsed public input, before any entry adaptation |
| `step.steps` | Prior committed results keyed by step name. Skipped positions are absent |

The first `input.transform` receives the adapted input, or parsed public input if there is no adapter. Its first parameter is inferred as `unknown` because an external adapter can change it. Later positions receive the complete result of the actual predecessor. At a join this can be a union of several result types.

For instance, the save step in Meeting Notes selects `step.steps.revise ?? step.steps.draft`. The incoming result describes a review. The selected earlier result contains the minutes.

## Schema Selection {#schema}

For Code, an explicit Step schema replaces the corresponding `inputSchema` or `outputSchema`. Without `input.transform`, the preceding result must fit the selected input schema or function. If a function expects text, a Step can use `input: { transform: r => r.data, schema: z.number().transform(String) }` after a numeric result.

For an Agent, the prepared input must fit [AgentInput](agent.md#input). Its `resultSchema` runs first, followed by a distinct Step output schema. A failed execution skips `output.transform`. A successful execution can still be followed by a transform or routing failure before the step commits.
