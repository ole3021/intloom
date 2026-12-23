# agent() and AgentInput {#agent}

`agent(options)` returns an `AgentDefinition<Result>` with `kind: "agent"`. It describes instructions, available tools, and the expected reply. A [public entry](entry.md) or a Workflow Step supplies the material for each invocation.

## Definition Fields {#options}

| Field | Type and behavior |
| --- | --- |
| `instructions` | Required nonblank string or `(context: AgentContext) => string \| Promise<string>` |
| `modelPurpose?` | `default` when omitted, or `reasoning` or `coding` |
| `modelOptions?` | `{ reasoningEffort: "low" \| "medium" \| "high" }`. See [model selection](models.md) |
| `skills?` | Readonly array of [Skill directory paths](skills.md) relative to the package root |
| `tools?` | Readonly array of [Code tools](tools.md) |
| `ask?` | Set `true` to enable [Agent questions](../../skills/loom-develop/references/agent.md#agent-questions) in `0.8`. This reserves `askUser` in the Agent's tools |
| `resultSchema?` | Zod schema for a [structured result](structured-output.md). Omit for a string reply |
| `resultRetries?` | Format corrections with `resultSchema`: `false`, `0` or `1`–`5`. Default `1` |

The definition rejects a `model` field. Let the constructor infer the tool and result types. For a separate type check use `agent({...}) satisfies AgentDefinition<MyResult>` so tool definitions retain their types.

## Call Input {#input}

```ts
type AgentInput = string | { prompt: string; instructions?: string };
```

A string is shorthand for `{ prompt }`. The `prompt` field must contain non-whitespace text. Other fields, including `modelOptions`, are rejected. For a business object, select fields with `mapInput` or `input.transform`. Stringify material deliberately when the model needs to see its structure.

When a call supplies `instructions`, that text replaces the definition's instructions for that call and bypasses its callback. Avoid passing untrusted user fields straight through to this option.

## Dynamic Instructions {#instructions}

```ts
import { agent } from "@intloom/loom-sdk";

export default agent({
  instructions: ({ startedAt }) =>
    `Summarize the meeting. The task began at ${startedAt}. ` +
    "Use only the source to establish the meeting date.",
});
```

Kernel awaits the callback before starting the Agent Execution. It passes the final `prompt` and [execution information](context.md#agent) with no `this` binding. Selected Skills and result guidance are appended after resolving instructions. Model rounds and tool calls share one Execution. See [Designing an Agent](../develop/agent.md) for a reviewer with a custom input.

With `resultSchema`, malformed JSON or an ordinary schema mismatch triggers one format correction by default. Set `resultRetries` to `0` or `false` to disable it, or `1`–`5` to bound corrections. A correction uses the previous response and validation issues within the same Execution, with tools and questions disabled. Business rejections, thrown schema errors and additional Step validation failures never trigger a correction.
