# Loom Technical Reference {#reference}

This reference covers Intloom's author APIs, types, parameters, and limits. For your first project, start with the [developer guide](../develop/setup.md). If versions differ, check [compatibility](versions.md) first.

## Find a Contract {#index}

| Topic | Reference |
| --- | --- |
| Package identity, entry location, project enablement | [package.json](package.md), [loom.yaml](loom-yaml.md), [intloom.json](intloom-json.md) |
| Public calls and forms | [entry()](entry.md), [LoomInput](loom-input.md), [InputDescription](input-description.md) |
| Validation and transport | [Schemas](schema.md), [JSON and types](data.md) |
| Deterministic logic and model-callable functions | [Code](code.md), [Code tools](tools.md) |
| Model calls | [Agent](agent.md), [purposes and effort](models.md), [structured output](structured-output.md) |
| Domain knowledge | [Skills](skills.md) |
| Steps, data, and branches | [Workflow](workflow.md), [Step](step.md), [results and routing](routing.md) |
| Execution information and resources | [Context](context.md), [fs](fs.md), [process](process.md), [storage](storage.md) |
| Questions and answers | [user.ask](ask.md) |
| Return values and files | [Outcome](outcome.md), [file delivery](files.md) |
| Diagnosing runs | [Errors](errors.md), [run state](state.md) |
| From source to installation | [Checks and builds](build.md), [build artifacts](artifact.md) |
| Versions and unsupported features | [Compatibility](versions.md) |

## Import Author APIs {#imports}

```ts
import {
  agent, ask, code, entry, formatStepPath, loomInputSchema,
  outcome, outcomeSchema, workflow,
} from "@intloom/loom-sdk";
import type {
  CodeContext, JsonValue, LoomInput, StepPath, WorkflowInput, WorkflowOutput,
} from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";
```

Import only what you use. A `?` in a parameter table marks an optional field. Illustrative types show the shape of a call. Consult the installed SDK declarations for full generic inference and exports.

A Run represents one task. Each invocation of Code or an Agent as an entry or Workflow step has an execution record, or EXE. Code tools called by an Agent share that Agent's EXE.

## Materials for Coding Assistants {#ai}

Download the <a href="/loom-authoring.md" download="loom-authoring.md">single Markdown file</a> or the <a href="/loom-authoring.tar.gz" download="loom-authoring.tar.gz">Loom Authoring Skill</a>. Both include the authoring contract and implementation status. See [Developing a Loom with AI](../develop/with-ai.md#downloads) for selection and installation.
