# Agent

An Agent declares instructions, optional tools, skills and `resultSchema`. Without a result schema it returns text. Select `default` (the default), `reasoning` or `coding` through `modelPurpose`. Users choose the corresponding models.

With `resultSchema`, malformed JSON or an ordinary schema mismatch triggers one format correction by default. Set `resultRetries` to `0` or `false` to disable it, or `1`–`5` to bound corrections. A correction uses the previous response and validation issues within the same Execution, with tools and questions disabled. Business rejections, thrown schema errors and additional Step validation failures never trigger a correction.

Agent invocation accepts a prompt string or `{ prompt, instructions? }`. A string is equivalent to `{ prompt }`. Instructions supplied in the call override only that invocation and skip the definition's callback. Otherwise the definition supplies text or a synchronous or asynchronous `instructions(context)` function. It receives the final `context.prompt` and execution information. Kernel calls it as an ordinary function in both entries and Steps, without binding the Agent as `this`. Capture definition-specific rules in a closure. Keep task material separate from trusted behavior and tool configuration.

The [entry adapter](package.md#public-input) `mapInput` adapts parsed public Loom input to that invocation format for an Agent entry. A custom input may already be a string or the call object; otherwise it needs an adapter. Without a custom schema or adapter, a root Agent uses `LoomInput.prompt`. Its prepared prompt cannot be blank, and it does not accept files or folders in the default `LoomInput` or attached `inputResources`. The Kernel does not silently stringify arbitrary data or send attachments to the model.

One Agent invocation is one Execution, whether as an entry or a Workflow Step. Model rounds and tool calls belong to that Agent execution, not separate Workflow Steps or child Executions.

The input shape of `Agent.resultSchema` must be expressible as JSON Schema. Kernel adds it to the model instructions. Each final reply must be a single JSON value without Markdown fences or surrounding prose. The managed process decodes it and applies the original Zod schema once per candidate; refinements and transforms can be asynchronous. Earlier tool rounds and progress messages are excluded. A distinct Step output schema can further constrain the validated value. Reusing the same schema skips a second parse.

Schema descriptions can tell the model when to include an optional field or choose a result branch. Descriptions guide generation; they do not add validation rules. Express requirements that must hold for every accepted result in the schema itself.

Both Agent entries and Steps require a nonblank prompt. Select only `prompt` and optional `instructions` with `mapInput` or `input.transform` if a business object contains additional fields. Model guidance omits default and fallback values; the original schema applies them when parsing the reply.

When supplying tools, let `agent()` infer both the tools and the result. Use `agent({...}) satisfies AgentDefinition<MyResult>` to check a result contract. For reuse across modules, export the inferred component or use `typeof`. Broad annotations can hide a schema or the first Step's input type.

## Reasoning effort

Use `modelOptions.reasoningEffort` on an Agent to suggest `low`, `medium` or `high` for any model purpose. Omit `modelOptions` when you have no preference. An Agent Step can supply its own suggestion for just that use of the Agent. The following Workflow uses the same configured model for both reviews.

```ts
import { agent, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const reviewer = agent({
  instructions: "Compare each claim with the source and identify omissions.",
  modelPurpose: "reasoning",
  modelOptions: { reasoningEffort: "medium" },
});

export default workflow({ inputSchema: z.string(), outputSchema: z.string() })
  .step("review", reviewer)
  .step("recheck", reviewer, {
    modelOptions: { reasoningEffort: "high" },
    input: {
      transform: (previousReview, step) =>
        JSON.stringify({ source: step.input, previousReview }),
    },
  })
  .build();
```

Code, Code Steps and Agent input objects reject `modelOptions`. The user selects the provider, account and model.

The user can override a suggestion in settings or for a single Run or Step. Under automatic settings, Kernel uses the Step suggestion when present, otherwise the Agent suggestion. If support for that value is missing or unknown, Kernel omits the effort parameter and reports a warning. Keep required checks in the Workflow and result schema so they apply at every effort level.

## Agent questions

With declaration `0.8`, enable `ask: true` to let the model call `askUser`. This name is reserved in that Agent. Use a model that supports tools and instruct it when to ask:

```ts
import { agent } from "@intloom/loom-sdk";

export const reviewer = agent({
  instructions: "Check the brief. Ask the user if the intended audience is unclear.",
  ask: true,
});
```

The model can request text, confirmation, single or multiple choices. The tool uses the same question and answer records as Code. When an Agent Step retries, its earlier confirmed questions and answers are supplied as user data for that Step. The model starts a new invocation and can ask again. For a mandatory decision, use a [Workflow question](workflow.md#workflow-questions).

## Skills and tools

`skills` lists explicit Loom-relative directories using the [Agent Skills format](https://agentskills.io/specification): a matching directory/name, `SKILL.md` YAML metadata and task instructions. The Compiler packages the selected directories, including their `references/` or `assets/`. Kernel supplies the selected `SKILL.md` bodies, not every resource file. A declared Code tool can read its own packaged references when needed. Skill instructions and `allowed-tools` do not grant capabilities, and packaged scripts are not executed automatically.

Declare `tools` as a list of same-Loom Code objects, for example `tools: [readGuidance]`. Each requires a non-blank `description` and an explicit `name` unique in that Agent. There is no inferred tool name, name-to-Code map or built-in string reference. The same definition can be used as a Workflow Code Step when its schemas fit. Each tool receives the Run's `CodeContext`.

For a parameterized tool, declare an `inputSchema` that projects to an object JSON Schema. Without it, Compiler supplies a schema that accepts only `{}` and the tool receives `fn({}, context)`. It cannot silently discard arguments. The actual Code input and optional output schemas are applied by the managed execution boundary; the adapter receives only a JSON Schema projection and ordinary JSON results. A tool with no result can acknowledge completion to the model without inventing a business value.

Kernel runs tools in order. Starting with Kernel 0.8.4, it sets no fixed count for tool calls or model rounds. Tell the Agent when it has enough information to answer and what to do if a lookup yields no new information. Make repeated writes safe. A tool failure or cancellation stops the invocation.
