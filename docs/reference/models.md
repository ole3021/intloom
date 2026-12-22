# Model Purposes and Reasoning Effort {#models}

`modelPurpose` selects the model configuration for an Agent. `modelOptions.reasoningEffort` suggests how much reasoning the selected model should use. Users choose the connection, model, and any explicit level.

## Purpose and Selection {#selection}

`agent()` accepts `default` for general tasks, `reasoning` for analysis and planning, and `coding` for software work. Omission selects `default`. An Agent Step can change the effort suggestion while keeping the Agent's purpose.

For provider-backed models, each purpose selects a reference shaped like this:

```json
{
  "type": "openai_api_key",
  "instance": "work",
  "model": "gpt-5.4",
  "options": { "reasoningEffort": "medium" }
}
```

`type` identifies the provider template, `instance` an existing connection, and `model` an enabled model. This reference contains no credential. Omit `options.reasoningEffort` for automatic selection or set it to `null` to leave the choice to the service.

A standalone Loom or project overrides global settings by purpose. Kernel checks all required purposes before acceptance, including conditional Steps. Missing configuration, unavailable authorization, or a disabled model can block a Run. Different purposes may reference the same model.

## Precedence {#effort}

For each Agent position, the first applicable choice wins:

1. Temporary Step choice, then temporary whole-Run choice.
2. Saved level or service default on the effective model reference.
3. Step suggestion, then Agent suggestion.
4. Service default, with no effort parameter sent.

`@author` in the [CLI](../cli/commands/run.md#effort) skips remaining user choices and uses the suggestions. `@service` omits the parameter. An explicit `none` requests a literal model level. Author suggestions are limited to `low`, `medium`, and `high`.

| Meeting Notes position | Purpose | Author suggestion |
| --- | --- | --- |
| `analyze` | `reasoning` | `low` |
| `draft` | `default` | Unspecified |
| `review` | `reasoning` | `medium` |
| `revise` | `default` | `medium` on the Step |
| `recheck` | `reasoning` | `high` on the Step |

## Compatibility and Evidence {#evidence}

An unsupported or unverified suggestion produces a warning and no effort parameter. A known unsupported explicit choice blocks admission. Unknown support for an explicit level permits an attempt with a warning. General tool or JSON compatibility warnings can also accompany an attempt.

Check `effortPlan` in [effective settings](../cli/commands/config.md#model). Check `agent-receipt` in history for the actual model and request options. Reported token counts are separate observations. A missing count is unknown; a reported zero is zero.

Before accepting a Run or resuming it, Kernel checks every model purpose on the selected entry, including conditional branches and loop Steps. A Code-only entry needs no model. Missing purposes are reported together.
