# Code, Agent and Workflow

See [implementation status](status.md) for the available Code, Agent and flat Workflow paths and the features that remain pending.

## Code

A Code is an ordinary definition object:

| Field | Required | Meaning |
| --- | --- | --- |
| `fn` | Yes | Business function receiving input and `CodeContext` |
| `name` | Only for Agent tools | Explicit model-facing tool name; not the Workflow Step name or a module export name |
| `description` | No, except for Agent tools | Description of what the Code does; Compiler requires it when an Agent references the Code as a tool |
| `inputSchema` | No | Zod input contract used as the default for a Step or Code tool |
| `outputSchema` | No | Zod contract for the business result |

```ts
type CodeFn<Input, Output> = (
  input: Input,
  context: CodeContext,
) => Output | Promise<Output>;
```

The execution boundary awaits both synchronous and asynchronous functions. `fn` returns its business value directly, such as a string or object, or `void`. It does not have to return Workflow `{ data }` or Kernel task metadata.

An optional `CodeDefinition<Input, Output>` annotation or `satisfies` check expresses the public contract without requiring a factory. Ordinary helper functions remain ordinary calls inside the same EXE; they are not separate Code definitions merely because they are callable.

### Context

The Kernel supplies execution identity, bound directories, cancellation and managed capabilities such as files, processes, user interaction and Store access. The SDK owns their types, not their implementation. The full execution-boundary API must not be guessed from legacy declarations.

The confirmed readonly information groups are:

```ts
interface KernelInfo {
  readonly version: string;
}

interface LoomInfo {
  readonly name: string;
  readonly version: string;
  readonly schemaVersion: string;
}

// On CodeContext:
// readonly kernel: KernelInfo;
// readonly loom: LoomInfo;
```

`context.kernel` is information, not a Kernel instance or database/scheduling API. `context.loom` describes the actual running package. Neither contains npm authentication or runtime token/duration totals.

[`context.runtime`](runtime.md#execution-runtime-information) describes Kernel runtime information; the actual Code process runtime is recorded separately in EXE diagnostic metadata. These are readonly information, not mutable system interfaces. Kernel's [internal EXE result envelope](runtime.md#internal-exe-result-envelope) keeps this metadata outside the author's business return; authors neither construct nor process it. The runtime reference owns the fields and privacy rules.

The new context has no `scope`, `exec` or `reject`. Use ordinary errors for failure, `context.signal` for cooperative cancellation, and Workflow or Agent tools for orchestration. Do not reintroduce those removed capabilities through local wrappers.

A RUN Code context provides the readonly `startedAt` ISO timestamp. It is the original RUN's start, not the current Step's start, and stays unchanged on continuation. Use `context.runtime.timeZone` to format it when the application needs a date in the execution environment.

For files delivered by the RUN, `context.storage.save({ filename, content, description? })` creates a UTF-8 text file under the bound `workDir`. It requires `storage.create` in the declaration, takes a single filename, and returns `"saved"` or `"exists"` without overwriting. Other failures reject. Kernel records successful files; Code does not return their paths to register them. Ordinary `fs` writes do not enter this list.

## Schemas

Authors declare Zod schemas. For Code invocation, **Kernel** chooses and invokes the effective input schema with `parseAsync` before calling Exec, and invokes the effective output schema after Exec returns and before subsequent workflow/output processing. Exec remains a simple execution boundary: it executes the prepared Code and returns its result or failure, without choosing or running author business schemas.

The Code runtime places the Kernel call wrapper and thin Exec in the same managed execution environment. Schema policy belongs to the wrapper, not the Executor; it does not start a separate process for each schema. The main Kernel host owns data, capabilities, RUN/EXE facts and cancellation.

This supports synchronous and asynchronous refinements/transforms. Authors do not need to parse the same input again inside `fn` or catch framework validation failures themselves.

- Input schemas produce the value passed to business code: `z.output<InputSchema>`.
- Raw function results must fit `z.input<OutputSchema>`.
- After output parsing, adapters receive `z.output<OutputSchema>`.
- A Step's explicit input/output schema replaces the corresponding Code default. The selected schema is parsed once at that boundary.
- Public entry input uses the Loom's public schema, not a second parse through the Code's default input schema.
- Schema callbacks do not gain Kernel capabilities merely because they are asynchronous. Data still has to satisfy the execution-process boundary.

Exec inputs and raw results must already satisfy the plain-JSON transport contract; an absent business result may be `void`. Kernel output parsing does not rescue an untransportable raw result: Code may use native JavaScript objects internally, but must explicitly return a supported value. Do not silently serialize instances or delete fields to make a result pass.

Constraint failures and exceptions thrown by callbacks are not automatically the same kind of error. Agent result schemas use the boundary described below, not another application of the Code schema.

### Author-defined validation messages

Loom authors own business validation messages. Zod 4 accepts an `error` string or function on schemas and individual checks, including `min`, `max` and `regex`. Kernel preserves the resulting issue `code`, `path` and `message`; it does not generate nickname-specific wording or replace an author's message with a translated business rule.

```ts
const nickname = z
  .string({ error: "Provide a nickname." })
  .trim()
  .min(1, { error: "A nickname cannot be blank." })
  .max(50, { error: "A nickname can contain at most 50 characters." });
```

Apply the same option to any business format check. `describe()` supplies input metadata, not an error message. Check/schema messages take precedence over per-parse and global error maps. Global `z.config()` localization affects other schemas in the process, so a Loom should prefer its own messages or translation callback rather than changing shared global error policy.

Kernel still owns transport/definition failure categories and the runtime error projection. These generic boundary facts are different from an author's business constraint message. Do not echo sensitive input values into custom messages; the framework cannot remove arbitrary secrets embedded by an author.

Zod callbacks do not automatically receive CodeContext. Public input parsing occurs before Code context creation, so `context.runtime` is not an implicit argument to an input-schema error callback. A future per-RUN language-information contract for validation would need separate confirmation; it must not move business wording or Code tools into Kernel validation policy.

### Shared errors

Kernel owns `LoomError extends Error` and its serializable data contract. Authors do not import the Kernel error class; Compiler and the SDK's semantic readers use definition diagnostics.

| Field | Contract |
| --- | --- |
| `type` | Stable program-readable error category, not a duplicate `code` field or message matching |
| `message` | Concise explanation of what happened |
| `cause` | Original Error/thrown value in memory, using native `Error.cause` |
| `details?` | Readonly JSON-compatible context selected by Kernel, such as stage, target or validation issues; not a live context/schema/resource |
| `info?` | Optional user-facing correction or possible repair guidance, initially plain text; not an automatically executable action |

Authors can throw ordinary errors. Kernel normalizes them at the relevant boundary. A repair hint does not trigger an automatic retry.

In-memory `cause` and an IPC/database record are not the same object. Transfer a validated JSON projection preserving the shared error contract and necessary cause information, not `JSON.stringify(error)` or assumptions about cross-process `instanceof`. User views primarily display `message/info`; technical details, causes and stacks are not automatically dumped to users or logs. Never attach tokens, environment variables or a whole execution context. Framework handling cannot guarantee removal of arbitrary secrets an author embeds in an error message.

## Agent

An Agent definition describes behavior, tools, skills, optional host model selection, and an optional `resultSchema` for its original business result. Without `resultSchema`, the result is text. Agent definitions and result contracts do not import model-framework-specific types; Kernel owns framework/model binding.

Agent invocation accepts a prompt string or `{ prompt, instructions? }`. A string is equivalent to `{ prompt }`. Instructions supplied in the call override only that invocation, not the shared definition. Without an override, definition instructions are resolved using the final prompt. Keep task material separate from trusted behavior and tool configuration.

An optional `inputTrans` adapts parsed public Loom input to that invocation format for an Agent entry. A custom input may already be a string or the call object; otherwise it needs an adapter. Without a custom schema or adapter, a root Agent uses `LoomInput.prompt`. Its prepared prompt cannot be blank, and it does not accept files or folders in the default `LoomInput` or attached `inputResources`. The Kernel does not silently stringify arbitrary data or send attachments to the model. A Workflow's Agent Step uses that Step's input adaptation, not the root `inputTrans`.

One Agent invocation is one EXE, whether as an entry or a flat Workflow Step. Model rounds and tool calls belong to that Agent execution, not separate Workflow Steps or child EXEs.

`Agent.resultSchema` defines the original result. Its input shape must be expressible as JSON Schema. Kernel includes that projection as guidance in the model instructions, not as a provider's native structured-output constraint. When a schema is declared, the final model reply must be a single JSON value without Markdown fences or surrounding prose. The managed process decodes it and applies the author's Zod schema once; refinements and transforms can be asynchronous. Earlier tool rounds and text explicitly marked as progress by the model protocol are not part of the final reply. An unprojectable shape, malformed JSON, or invalid result fails rather than falling back to text, repairing the reply, retrying or asking another model. A distinct Step output schema can further constrain the validated value. Reusing the same schema does not run it again.

Schema descriptions can tell the model when to include an optional field or choose a result branch. Descriptions guide generation; they do not add validation rules. Express requirements that must hold for every accepted result in the schema itself.

### Skills and tools

`skills` lists explicit Loom-relative directories using the [Agent Skills format](https://agentskills.io/specification): a matching directory/name, `SKILL.md` YAML metadata and task instructions. The Compiler packages the selected directories, including their `references/` or `assets/`. Kernel supplies the selected `SKILL.md` bodies, not every resource file. A declared Code tool can read its own packaged references when needed. Skill instructions and `allowed-tools` do not grant capabilities, and packaged scripts are not executed automatically.

Declare `tools` as a list of same-Loom Code objects, for example `tools: [readGuidance]`. Each requires a non-blank `description` and an explicit `name` unique in that Agent. There is no inferred tool name, name-to-Code map or built-in string reference. The same definition can be used as a Workflow Code Step when its schemas fit. Code tools use the existing managed `CodeContext` and its authorization, not framework-specific tool contexts.

For a parameterized tool, declare an `inputSchema` that projects to an object JSON Schema. Without it, Compiler supplies a schema that accepts only `{}` and the tool receives `fn({}, context)`. It cannot silently discard arguments. The actual Code input and optional output schemas are applied by the managed execution boundary; the adapter receives only a JSON Schema projection and ordinary JSON results. A tool with no result can acknowledge completion to the model without inventing a business value. Tool execution is bounded and serial; failure, denial and cancellation do not masquerade as an Agent result.

## Workflow and Step

A Workflow coordinates named Steps. Use `workflow<Input>().step(name, options)…build()`. The implemented flat path uses `exec`; the other targets describe the planned contract, not runnable options.

| Target | Meaning | Execution boundary |
| --- | --- | --- |
| `exec` | Same-package Code or Agent definition | Code/Agent EXE |
| `workflow` | Same-package Workflow definition | Same RUN; no Workflow EXE |
| `loom` | A declared npm dependency's public Loom entry | Child RUN |

Step data flow is:

```text
first Workflow input / previous actual Step result
→ optional input.transform(value, step)
→ selected input schema
→ target invocation
→ selected output schema
→ optional output.transform(value, step)
→ Workflow result validation and commit
→ next position
```

The first Step receives Workflow input. Later Steps receive the previous **actually executed** Step's complete result, not merely its `data` and not a skipped declaration's value. Transformations adapt data; business I/O belongs in Code/Agent.

The optional `input.transform(value, step)` and `output.transform(value, step)` callbacks receive a readonly view: `step.name`, `step.previous?.name`, `step.input` and `step.steps`. Unexecuted positions have no result. Callbacks can be asynchronous; they adapt data and do not receive Kernel tools. The optional schema at each boundary is declared alongside its transform.

### Result and control

Step results contain optional `next` and at most one of `data` or `error`. Without an output transform, the selected Code or Agent result becomes `{ data: value }` (or an empty Step result for `void`). Do not put Workflow control into every `fn`.

- Omitted `next` continues in declaration order. The last position naturally ends the Workflow.
- A normal `next` identifier selects an entry in the Step's static forward mapping, e.g. `next: { deliver: "save" }` on the Step and `{ next: "deliver", data: value }` from its output transform.
- `_completed_` ends the current Workflow, directly or as a mapping target.
- Unknown identifiers are errors. Backward jumps and `next: null` are not supported.
- Author Step names cannot begin or end with `_`.
- `when`, `until`, `repeat`, `max`, `nextInput` and `returns` are not part of this initial contract.

At completion, Workflow strips its internal `next` and returns `{ data }`, `{ error }` or `void`. An explicit `data: null` remains a business value. A nested Workflow completes back into its parent Step; it does not end the whole RUN.

A returned `error` branch can be routed as business data. Throwing or cancellation is a different execution outcome; do not turn a technical failure into a business rejection.
