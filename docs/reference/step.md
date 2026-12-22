# Step Options and Data Flow {#step}

Use `.step(name, component, options?)` to pass the preceding business value directly. `label` and Agent `modelOptions` leave this connection intact. Use `.step(name, { exec, ... })` for complete Step results, transforms and routes. Technical names are unique within an entry; labels can repeat. `OCR` and `PDF` are valid. Square brackets are reserved for control targets.

## Options {#options}

| Field | Behavior |
| --- | --- |
| `exec` | Code or Agent definition |
| `ask` | In `0.8`, a static [question](ask.md) or a factory that takes the Step view and returns a serializable question, synchronously or asynchronously |
| `input.transform?` | `(value, step) => supplied` selects the value for input validation |
| `input.schema?` | Zod schema producing input accepted by `exec` |
| `output.schema?` | Zod schema accepting the component return or the parsed Agent result |
| `output.transform?` | `(value, step) => result` returns a `WorkflowStepResult` or `undefined` |
| `next?` | Static map from route identifiers to later positions or `[END_WORKFLOW]` |
| `label?` | Progress text. Use `name` for references and routes |
| `modelOptions?` | Agent positions only. Overrides the Agent's [effort suggestion](models.md#effort) here |

Both transforms may return promises. Neither receives `CodeContext`. Put external operations in the component.

An `ask` Step allows only `output.transform` and `next` alongside the question. Without a transform the result is `{ data: answer }`. A static question may use Zod. A factory can use JSON Schema. See [Workflow questions](../loom-authoring/references/components.md#workflow-questions) for a complete example.

## WorkflowView {#view}

Both callbacks receive a readonly view of the same pre-commit state:

| Member | Meaning |
| --- | --- |
| `step.name` | Current position |
| `step.previous?.name` | Last executed position, absent on the first step |
| `step.input` | Parsed public input, before any entry adaptation |
| `step.steps` | Prior committed results keyed by step name. Skipped positions are absent |
| `step.loop` | Inside a loop: original `input`, zero-based `index` and `total` or `max` |

The first `input.transform` receives the adapted input, or parsed public input if there is no adapter. Its first parameter is inferred as `unknown` because an external adapter can change it. Later positions receive the complete result of the actual predecessor. At a join this can be a union of several result types.

For instance, the save step in Meeting Notes selects `step.steps.revise ?? step.steps.draft`. The incoming result describes a review. The selected earlier result contains the minutes.

## Schema Selection {#schema}

For Code, an explicit Step schema replaces the corresponding `inputSchema` or `outputSchema`. Without `input.transform`, the preceding result must fit the selected input schema or function. If a function expects text, a Step can use `input: { transform: r => r.data, schema: z.number().transform(String) }` after a numeric result.

For an Agent, the prepared input must fit [AgentInput](agent.md#input). Its `resultSchema` runs first, followed by a distinct Step output schema. A failed execution skips `output.transform`. A successful execution can still be followed by a transform or routing failure before the step commits.
