# Code, Agent and Workflow

See [implementation status](status.md) for the available Code, Agent and Workflow paths and the features that remain pending.

## Code

Declare a Code with `code({ fn, ... })`. The constructor adds `kind: "code"` and preserves the function without calling it.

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

The execution boundary awaits both synchronous and asynchronous functions. `fn` returns its business value directly. Standalone Code and Agent tools may return `void`. In a Workflow, return a JSON value, including explicit `null` when there is no payload.

An inline `fn` receives an inferred context. When extracting it to a separate function, use `CodeContext` to annotate the context parameter. Ordinary helper functions remain ordinary calls inside the same EXE.

### Returning a result for people and programs

Use `outcome()` from `@intloom/loom-sdk` when the public result needs a readable summary, ordered details, or a file location. Pass only business content. Plain text, other JSON and `void` are also valid public returns.

```ts
import { code, outcome } from "@intloom/loom-sdk";

export default code({
  async fn(_, context) {
    const path = "receipt.txt";
    await context.fs.write({ path, content: "Order Q-1042\n", deliver: true });
    return outcome({
      summary: "Receipt Q-1042 is ready.",
      items: [{ label: "Receipt", text: "Plain text", path }],
      data: { orderId: "Q-1042" },
    });
  },
});
```

`summary`, and each item's `label` and `text`, are non-blank plain text. `items` and `data` are optional; `data` may be any JSON, including `null`, `false` or `0`. An optional, non-blank `path` names a file or directory on the execution host. A relative path starts at this Run's `workDir`. It describes a location; Kernel separately records confirmed writes, and the path may no longer exist when read.

A Workflow can return `outcome(...)` directly. Declare `outputSchema: outcomeSchema()` for a summary and optional items, or `outcomeSchema(dataSchema)` to include typed `data`. For a structured Agent, use `resultSchema: itinerarySchema.transform(plan => outcome({ summary: plan.summary, data: plan }))`. The model sees the business schema's input shape. The helper supplies the format marker.

### Context

Kernel supplies execution identity, bound directories, cancellation, files, processes, business questions and SQLite-backed storage. The SDK owns the corresponding Context types.

The confirmed readonly information groups are:

```ts
interface KernelInfo {
  readonly version: string;
}

interface LoomInfo {
  readonly name: string;
  readonly version: string;
  readonly loomProtocol: string;
}

// On CodeContext:
// readonly kernel: KernelInfo;
// readonly loom: LoomInfo;
```

`context.kernel` is information, not a Kernel instance or database/scheduling API. `context.loom` describes the actual running package. Neither contains npm authentication or runtime token/duration totals.

[`context.runtime`](runtime.md#execution-runtime-information) describes Kernel runtime information; the actual Code process runtime is recorded separately in EXE diagnostic metadata. These are readonly information, not mutable system interfaces. Kernel's [internal EXE result envelope](runtime.md#internal-exe-result-envelope) keeps this metadata outside the author's business return; authors neither construct nor process it. The runtime reference owns the fields and privacy rules.

The new context has no `scope`, `exec` or `reject`. Use ordinary errors for failure, `context.signal` for cooperative cancellation, and Workflow or Agent tools for orchestration. Do not reintroduce those removed capabilities through local wrappers.

A RUN Code context provides the readonly `startedAt` ISO timestamp. It is the original RUN's start, not the current Step's start, and stays unchanged on continuation. Use `context.runtime.timeZone` to format it when the application needs a date in the execution environment.

The execution mode is `"run"`. Code gets `context.runId` and `context.exeId`. In a Workflow, `context.stepName` identifies the local node and `context.stepPath` includes parent calls and loop indexes. Use the Run ID, full path and business operation as an idempotency key. A retry keeps the path and gets a fresh EXE ID. Agent tools share their Agent's EXE. Agent instructions receive the path during preparation, before the EXE exists.

`context.entryId` identifies the operation the caller selected. Single-entry declarations use `main`. The ID stays the same across Workflow Steps, Agent instructions, tool calls and continuation.

`tempDir` survives a pause, a pending question, a recoverable failure and an interruption awaiting recovery. Kernel removes it after completion, cancellation, permanent failure or explicit `abandon`. Keep durable files in the working directory.

Write UTF-8 files with `await context.fs.write({ path, content, overwrite?, deliver? })`. Relative paths resolve against `workDir`. The host creates parents and returns `void`. Both flags default to `false`. Existing targets raise a `LoomError` with `details.code === "EEXIST"` unless you set `overwrite: true`. The Loom decides how to handle conflicts. Set `deliver: true` to record successful writes under `workDir` outside temporary storage. The result lists the last delivery per path. Put business descriptions in `outcome()`.

For `context.fs`, `context.process.run` and `context.user.ask`, a top-level optional argument set to `undefined` has the same meaning as an omitted key. For example, pass `deliver: settings.deliver` to `fs.write` or `timeoutMs: settings.timeoutMs` to `process.run`. Unknown keys, missing required arguments, and `undefined` inside `args` or `env` fail validation. Business values and stored data must still be JSON.

For `context.user.ask`, put the question in `question` and any instructions or examples in `context`. Use `mode` and the choice options to specify how to answer. The optional `schema` accepts Zod or JSON Schema and applies to submitted answers. Include any constraints the user needs to know in the question itself.

Use a stable `key` such as `"approve-draft:42"` when a retried Code Step can reuse an answer. Include the document revision or other business conditions that would change the decision. Kernel matches the Run, Step, key and question details, then revalidates the original submission. Only an identical validated answer can be reused. Without a key, or if the decision changes, expect a new question. A key gives no guarantee that a file write or external request happens only once.

`context.storage` stores JSON values by key. Its `get`, `set`, `delete` and `list` methods default to the current Run. Pass `{ scope: "loom" }` to share values across Runs and entries. For a project Loom, the real project root and package name identify this Store. Validate stored data before using it, especially after changing versions. A missing key returns `undefined` without trying the other scope; stored `null` remains `null`.

```ts
await context.storage.set("draft", draft);
await context.storage.set("format", "bullets", { scope: "loom" });
const format = await context.storage.get("format", { scope: "loom" });
```

`storage.set` accepts JSON data described by interfaces, including nested records and directory listings. Omit missing fields or use `null` explicitly. Convert dates to strings before writing. Use `StorageSet` from `@intloom/loom-sdk` when passing the method to a helper.

For `user.ask`, the schema must accept a possible answer for the mode and return an answer of that mode. A text question can narrow to a literal or coerce a string before transforming it back to text. Kernel rejects clear input type conflicts before displaying the question. A validation failure while answering keeps the same question open.

You can export a helper that returns `context.user.ask`. Callers keep the same question checks and inferred answer type. For a question declared separately, `as const satisfies AskRequest` preserves the mode and choice values. `ask` checks the schema against those values at the call site.

## Schemas

Authors declare Zod schemas. For Code invocation, **Kernel** chooses and invokes the effective input schema with `parseAsync` before calling Exec, and invokes the effective output schema after Exec returns and before subsequent workflow/output processing. Exec remains a simple execution boundary: it executes the prepared Code and returns its result or failure, without choosing or running author business schemas.

The Code runtime places the Kernel call wrapper and thin Exec in the same managed execution environment. Schema policy belongs to the wrapper, not the Executor; it does not start a separate process for each schema. The main Kernel host owns data, capabilities, RUN/EXE facts and cancellation.

This supports synchronous and asynchronous refinements/transforms. Authors do not need to parse the same input again inside `fn` or catch framework validation failures themselves.

- Input schemas produce the value passed to business code: `z.output<InputSchema>`.
- Raw function results must fit `z.input<OutputSchema>`.
- After output parsing, adapters receive `z.output<OutputSchema>`.
- A Step's explicit input/output schema replaces the corresponding Code default. The selected schema is parsed once at that boundary.
- A Step input schema must produce a value its target accepts. For a Code that takes a string, `z.number().transform(String)` is valid; `z.number()` is not. An `input.transform` before that schema supplies its **input**, in this example a number.
- Public entry input uses the Loom's public schema, not a second parse through the Code's default input schema.
- Schema callbacks do not gain Kernel capabilities merely because they are asynchronous. Data still has to satisfy the execution-process boundary.

Exec inputs and raw results must already satisfy the plain-JSON transport contract. Only standalone Code and Agent tools allow `void`. Kernel output parsing cannot repair an untransportable raw result. Convert native JavaScript objects to the agreed business representation before returning them.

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

An Agent declares instructions, optional tools, skills and `resultSchema`. Without a result schema it returns text. Select `default` (the default), `reasoning` or `coding` through `modelPurpose`. Users choose the corresponding models.

With `resultSchema`, malformed JSON or an ordinary schema mismatch triggers one format correction by default. Set `resultRetries` to `0` or `false` to disable it, or `1`–`5` to bound corrections. A correction uses the previous response and validation issues within the same EXE, with tools and questions disabled. Business rejections, thrown schema errors and additional Step validation failures never trigger a correction.

Agent invocation accepts a prompt string or `{ prompt, instructions? }`. A string is equivalent to `{ prompt }`. Instructions supplied in the call override only that invocation and skip the definition's callback. Otherwise the definition supplies text or a synchronous or asynchronous `instructions(context)` function. It receives the final `context.prompt` and execution information. Kernel calls it as an ordinary function in both entries and Steps, without binding the Agent as `this`. Capture definition-specific rules in a closure. Keep task material separate from trusted behavior and tool configuration.

The [entry adapter](package.md#public-input) `fromEntryInput` adapts parsed public Loom input to that invocation format for an Agent entry. A custom input may already be a string or the call object; otherwise it needs an adapter. Without a custom schema or adapter, a root Agent uses `LoomInput.prompt`. Its prepared prompt cannot be blank, and it does not accept files or folders in the default `LoomInput` or attached `inputResources`. The Kernel does not silently stringify arbitrary data or send attachments to the model.

One Agent invocation is one EXE, whether as an entry or a Workflow Step. Model rounds and tool calls belong to that Agent execution, not separate Workflow Steps or child EXEs.

The input shape of `Agent.resultSchema` must be expressible as JSON Schema. Kernel adds it to the model instructions. Each final reply must be a single JSON value without Markdown fences or surrounding prose. The managed process decodes it and applies the original Zod schema once per candidate; refinements and transforms can be asynchronous. Earlier tool rounds and progress messages are excluded. A distinct Step output schema can further constrain the validated value. Reusing the same schema skips a second parse.

Schema descriptions can tell the model when to include an optional field or choose a result branch. Descriptions guide generation; they do not add validation rules. Express requirements that must hold for every accepted result in the schema itself.

Both Agent entries and Steps require a nonblank prompt. Select only `prompt` and optional `instructions` with `fromEntryInput` or `input.transform` if a business object contains additional fields. Model guidance omits default and fallback values; the original schema applies them when parsing the reply.

When supplying tools, let `agent()` infer both the tools and the result. Use `agent({...}) satisfies AgentDefinition<MyResult>` to check a result contract. For reuse across modules, export the inferred component or use `typeof`. Broad annotations can hide a schema or the first Step's input type.

### Reasoning effort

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

### Agent questions

With declaration `0.8`, enable `ask: true` to let the model call `askUser`. This name is reserved in that Agent. Use a model that supports tools and instruct it when to ask:

```ts
import { agent } from "@intloom/loom-sdk";

export const reviewer = agent({
  instructions: "Check the brief. Ask the user if the intended audience is unclear.",
  ask: true,
});
```

The model can request text, confirmation, single or multiple choices. The tool uses the same question and answer records as Code. When an Agent Step retries, its earlier confirmed questions and answers are supplied as user data for that Step. The model starts a new invocation and can ask again. For a mandatory decision, use a [Workflow question](#workflow-questions).

### Skills and tools

`skills` lists explicit Loom-relative directories using the [Agent Skills format](https://agentskills.io/specification): a matching directory/name, `SKILL.md` YAML metadata and task instructions. The Compiler packages the selected directories, including their `references/` or `assets/`. Kernel supplies the selected `SKILL.md` bodies, not every resource file. A declared Code tool can read its own packaged references when needed. Skill instructions and `allowed-tools` do not grant capabilities, and packaged scripts are not executed automatically.

Declare `tools` as a list of same-Loom Code objects, for example `tools: [readGuidance]`. Each requires a non-blank `description` and an explicit `name` unique in that Agent. There is no inferred tool name, name-to-Code map or built-in string reference. The same definition can be used as a Workflow Code Step when its schemas fit. Each tool receives the Run's `CodeContext`.

For a parameterized tool, declare an `inputSchema` that projects to an object JSON Schema. Without it, Compiler supplies a schema that accepts only `{}` and the tool receives `fn({}, context)`. It cannot silently discard arguments. The actual Code input and optional output schemas are applied by the managed execution boundary; the adapter receives only a JSON Schema projection and ordinary JSON results. A tool with no result can acknowledge completion to the model without inventing a business value. Tool execution is bounded and serial; failure, denial and cancellation do not masquerade as an Agent result.

## Workflow and Step

Declare `workflow({ inputSchema, outputSchema })` and finish a nonempty sequence with `.build()`. Export the result as an entry or use it as a component in the same Loom. `WorkflowInput<typeof count>` and `WorkflowOutput<typeof count>` describe the public boundary independently of the internal sequence.

```ts
import { workflow, loomInputSchema } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export const count = workflow({ inputSchema: z.string(), outputSchema: z.number() })
  .map("lines", text => text.split(/\r?\n/).filter(line => line.trim()))
  .map("length", lines => lines.length)
  .build();

export default workflow({ inputSchema: loomInputSchema, outputSchema: z.number() })
  .step("count", count, { input: ({ prompt }) => prompt ?? "" })
  .build();
```

Both Workflow schemas must describe JSON statically. Use primitives, literals, enums, arrays, tuples, strict objects, string-keyed records, unions, nullable and readonly schemas. Optional values belong on object fields. Use simple bounds or regular expressions with no flags or `u`. Avoid `z.object()` field stripping, coercion, defaults, custom refinements, transforms and lazy schemas. Keep normalization inside the sequence. Kernel validates actual inputs and every normal exit with the original Zod schemas. These restrictions do not extend to internal component schemas.

| Target | Meaning | Execution boundary |
| --- | --- | --- |
| `.step(name, component, options?)` | Code or Agent | One EXE per invocation |
| `.step(name, child, options?)` | A built Workflow | Independent input and results in the same Run, with EXEs only for its Code and Agent calls |
| `.step(name, ask(request), options?)` | A required decision | A persisted question without an EXE |
| `.map(name, transform)` | Pure synchronous JSON conversion | An independent history entry and commit without an EXE |

Use technical names matching `^[A-Za-z][A-Za-z0-9]*$`. Names are unique among siblings and cannot hide visible outer results. Use `label` for display. A component Step processes data in this order:

```text
parsed Workflow input / round input / preceding business value
→ optional input.transform(value, step)
→ selected input schema
→ target invocation
→ selected output schema
→ optional output.transform(value, step)
→ JSON validation and route selection
→ Workflow output validation on exit
→ commit value and next position together
```

`input: fn` and `output: fn` mean `{ transform: fn }` at the respective boundary. Use `{ schema, transform }` to select both, or `{ schema }` for validation alone. A Step schema replaces the corresponding Code default. A child still validates its own input and output, and an Agent still validates its result. A transform can be asynchronous. Keep I/O in Code.

A child starts with its own input and empty history of local values. Its caller sees only the validated return. Calls share the Run ID, pinned build, working directory, Store, model settings and file receipts. Recursion and cross-Loom calls are unsupported.

Transforms receive `(value, step)`. The readonly view contains `step.name`, `step.previous?.name`, `step.input`, `step.steps` and `step.loop`. `step.input` is the current Workflow's parsed input. `step.steps` exposes previous business values by local name; skipped nodes are absent. At a join the incoming value is a union of reachable values.

### Workflow questions

Use a dedicated question Step for a decision the Workflow must wait for, even if the service restarts. This `0.8` example asks for a name, then uses the validated name to phrase a confirmation:

```ts
import { ask, loomInputSchema, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

export default workflow({ inputSchema: loomInputSchema, outputSchema: z.boolean() })
  .step("name", ask({
      mode: "text",
      question: "Which name should appear on the report?",
      schema: z.string().trim().min(1),
      allowDefer: true,
  }))
  .step("approve", ask(step => ({
      mode: "confirm",
      question: `Use ${step.steps.name?.value} on the report?`,
  })), { output: answer => answer.value })
  .build();
```

Static `ask` definitions accept Zod or JSON Schema. Kernel can load the original static validator from the pinned build. A synchronous or asynchronous question factory receives the Step view and must return a serializable question. Use JSON Schema or omit the schema there. A factory cannot return a Zod validator that closes over live values.

The Step receives the answer directly: `{ status: "answered", value }` or, with `allowSkip: true`, `{ status: "skipped" }`. Deferral keeps the same question open. An `ask` Step permits `label`, an output transform and `route`. Declare validation on the question itself.

Kernel persists the question before releasing the execution process. A rejected answer keeps the question pending. Kernel stores an accepted answer before acknowledging it and continuing. If continuation fails, resume the Run using the saved answer. A Step advances only when its result and next position commit together.

### Result and control

Every successful data node returns JSON. Use explicit `null` when there is no payload. An empty return, `undefined` or `Promise<void>` is invalid. Fields named `data`, `error` or `next` pass through unchanged. Model an expected rejection with a domain union and throw an exception for a technical failure.

Omitting `route` continues in order. Otherwise select exactly one destination after the output mapping:

- `route: "save"` selects a later sibling.
- `route: { by: "kind", cases: { ready: "save", needs_review: "explain" } }` narrows a discriminated union. Keys may be nonempty business strings, including underscores. Boolean and numeric fields use string keys.
- `route: { select: value => value > 0 ? "some" : "none", cases: { some: "save", none: "explain" } }` keeps the full value type. `select(value, step)` is synchronous.
- `[END_WORKFLOW]` returns the current value to the caller, even from nested loops. `[BREAK]` and `[CONTINUE]` control the nearest loop inside this Workflow.

Declare all possible cases. Unknown keys fail the Step. Backward jumps and jumps across scopes are invalid. `.build()` checks the types of all normal exits. At the entry, the validated terminal value becomes `RunOutcome.value`.

Run `intloom dev inspect [DIR] [--entry ID] [--json]` to check the source and preview schemas, nodes, routes, model purposes and tools. `documents.review.check` identifies an Agent for `--step-effort`. Runtime paths include indexes, such as `documents[16].review.check`.

### Sequential loops

```ts
import { code, workflow } from "@intloom/loom-sdk";
import { z } from "@intloom/loom-sdk/zod";

const length = code({ fn: (s: string) => s.length });
export default workflow({ inputSchema: z.array(z.string()), outputSchema: z.number() })
  .forEach("rows", flow => flow.step("measure", length), {
    label: "Rows",
    initial: 0,
    reduce: (sum, n) => sum + n,
  })
  .build();
```

Sequential groups can be chained or nested. Return a nonempty body builder. Its first node receives the item or state. `step.loop.input` keeps that original value; `step.loop.index` starts at zero. The body sees earlier outer results and results from the current round. Outside the group, use its name to read the aggregate.

`forEach` exposes `step.loop.total`. It collects final values in order, including `null`. `[CONTINUE]` skips aggregation for that item. `[BREAK]` aggregates the current value then exits. An optional `map` runs before collection or `reduce`. Supply `initial` and `reduce` together. An empty input returns `[]` or `initial`.

`repeat` passes each final state into the next round. Keep the initial and resulting state types compatible. `until(state)` runs before the total round limit `max` (available as `step.loop.max`). `[CONTINUE]` consumes a round and checks `until`; `[BREAK]` exits immediately with the state. At the limit, `onLimit` can name a later Step to receive that state. Omitting it makes exhaustion a terminal failure. Resume preserves the count. Keep `map`, `reduce` and `until` pure and synchronous.

Resume uses the original Run ID, entry, pinned build, working directory and committed inputs. A recorded successful EXE or child return can be reused after a mapping or routing failure. A committed Map is skipped. A failed loop `map`, `reduce` or `until` retries the end of that round without repeating the body. Effects performed before a result was recorded can repeat; use idempotent writes or business keys.
