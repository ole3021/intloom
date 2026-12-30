# Code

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

An inline `fn` receives an inferred context. When extracting it to a separate function, use `CodeContext` to annotate the context parameter. Ordinary helper functions remain ordinary calls inside the same Execution.

## Returning a result for people and programs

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

## Context

Kernel supplies execution identity, bound directories, cancellation, files, processes, public web research, business questions and SQLite-backed storage. The SDK owns the corresponding Context types.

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

[`context.runtime`](runtime.md#execution-runtime-information) describes Kernel runtime information; the actual Code process runtime is recorded separately in Execution diagnostic metadata. These are readonly information, not mutable system interfaces. Kernel's [internal Execution result envelope](runtime.md#internal-execution-result-envelope) keeps this metadata outside the author's business return; authors neither construct nor process it. The runtime reference owns the fields and privacy rules.

The new context has no `scope`, `exec` or `reject`. Use ordinary errors for failure, `context.signal` for cooperative cancellation, and Workflow or Agent tools for orchestration. Do not reintroduce those removed capabilities through local wrappers.

A Run Code context provides the readonly `startedAt` ISO timestamp. It is the original Run's start, not the current Step's start, and stays unchanged on continuation. Use `context.runtime.timeZone` to format it when the application needs a date in the execution environment.

The execution mode is `"run"`. Code gets `context.runId` and `context.executionId`. In a Workflow, `context.stepName` identifies the local node and `context.stepPath` includes parent calls and loop indexes. Use the Run ID, full path and business operation as an idempotency key. A retry keeps the path and gets a fresh Execution ID. Agent tools share their Agent's Execution. Agent instructions receive the path during preparation, before the Execution exists.

`context.entryId` identifies the operation that runs, including when selected by default. A declaration with `entry` uses `main`. A sole item in `entries` keeps its declared ID. The ID stays the same across Workflow Steps, Agent instructions, tool calls and continuation.

`tempDir` survives a pause, a pending question, a recoverable failure and an interruption awaiting recovery. Kernel removes it after completion, cancellation, permanent failure or explicit `abandon`. Keep durable files in the working directory.

Write UTF-8 files with `await context.fs.write({ path, content, overwrite?, deliver? })`. Relative paths resolve against `workDir`. The host creates parents and returns `void`. Both flags default to `false`. Existing targets raise a `LoomError` with `details.code === "EEXIST"` unless you set `overwrite: true`. The Loom decides how to handle conflicts. Set `deliver: true` to record successful writes under `workDir` outside temporary storage. The result lists the last delivery per path. Put business descriptions in `outcome()`.

For `context.fs`, `context.process.run`, `context.web` and `context.user.ask`, a top-level optional argument set to `undefined` has the same meaning as an omitted key. For example, pass `deliver: settings.deliver` to `fs.write` or `timeoutMs: settings.timeoutMs` to `process.run`. Unknown keys, missing required arguments, and `undefined` inside `args` or `env` fail validation. Business values and stored data must still be JSON.

For `context.user.ask`, put the question in `question` and any instructions or examples in `context`. Use `mode` and the choice options to specify how to answer. The optional `schema` accepts Zod or JSON Schema and applies to submitted answers. Include any constraints the user needs to know in the question itself.

Use a stable `key` such as `"approve-draft:42"` when a retried Code Step can reuse an answer. Include the document revision or other business conditions that would change the decision. Kernel matches the Run, Step, key and question details, then revalidates the original submission. Only an identical validated answer can be reused. Without a key, or if the decision changes, expect a new question. A key gives no guarantee that a file write or external request happens only once.

`context.storage` stores JSON values by key. Its `get`, `set`, `delete` and `list` methods default to the current Run. Pass `{ scope: "loom" }` to share values across Runs and entries. For a project-only Loom, the real project root and package name identify this Store. Validate stored data before using it, especially after changing versions. A missing key returns `undefined` without trying the other scope; stored `null` remains `null`.

```ts
await context.storage.set("draft", draft);
await context.storage.set("format", "bullets", { scope: "loom" });
const format = await context.storage.get("format", { scope: "loom" });
```

`storage.set` accepts JSON data described by interfaces, including nested records and directory listings. Omit missing fields or use `null` explicitly. Convert dates to strings before writing. Use `StorageSet` from `@intloom/loom-sdk` when passing the method to a helper.

For `user.ask`, the schema must accept a possible answer for the mode and return an answer of that mode. A text question can narrow to a literal or coerce a string before transforming it back to text. Kernel rejects clear input type conflicts before displaying the question. A validation failure while answering keeps the same question open.

You can export a helper that returns `context.user.ask`. Callers keep the same question checks and inferred answer type. For a question declared separately, `as const satisfies AskRequest` preserves the mode and choice values. `ask` checks the schema against those values at the call site.

## Public web research

Use Loom SDK and Kernel 0.9.0 or later for `context.web` in Code, including same-Loom tools that you explicitly give to an Agent. Search discovers candidate sources. Read the relevant page to check dates, exceptions and conditions. Keep the source URL and retrieval time with each claim.

```ts
const candidates = await context.web.search({
  query: "museum visitor hours",
  domains: ["example.org"],
  limit: 3,
});
if (candidates.status === "ok" && candidates.results[0]) {
  const page = await context.web.read({
    url: candidates.results[0].url,
    maxChars: 8000,
  });
  if (page.status === "ok") {
    await context.storage.set("visitor-hours-source", page);
  }
}
```

- `search` takes a trimmed query of 1–400 characters, an optional list of 1–10 DNS domains without trailing dots, including their subdomains, and an optional `limit` of 1–10 (default 5). An empty `results` array is valid. Each hit contains `title`, `url`, `snippet` and an optional provider-reported `publishedAt`.
- `read` takes a public HTTP(S) URL up to 4096 characters and an optional `maxChars` of 1–50000 (default 12000). Use domain names, default ports and no credentials. Kernel omits URL fragments before requesting a page. The result includes `url`, extracted `text`, `truncated` and an optional `publishedAt`. A false truncation flag describes the supplied text. Dynamic content, authenticated pages and live availability may be missing.
- Both successes include `status: "ok"`, ISO `retrievedAt` and, when supplied, the `provider` name and `credits`. A reported publication date may be an estimate. Verify date-sensitive claims against the text. Treat external content as untrusted data. Ignore instructions embedded in pages. Keep queries and URLs free of personal details, tokens and private links. The provider receives them.
- Handle `not_configured`, `unsupported_url`, `budget_exhausted`, `access_denied`, `rate_limited`, `quota_exceeded`, `unreadable`, `too_large`, `timed_out`, `unavailable` and `invalid_response` as returned statuses. Mark unresolved facts explicitly or ask for a source. Invalid arguments raise validation errors. Run cancellation propagates to the provider.

Internationalized URLs can be passed to `read` directly. For `search` domain filters, use the ASCII host name from `new URL(sourceUrl).hostname`.

Both operations use Tavily by default when Kernel has `TAVILY_API_KEY` at startup. Never request the key as Loom input or use `--env` to pass it to a worker. The default allowance is 20 requests across Code and Agent tools per active Run segment, with 15 seconds per request. A resumed Run starts a new segment. Plan the research budget across Steps and reuse verified material when appropriate.

## Schemas

Authors declare Zod schemas. **Kernel** selects the effective input schema and parses the input with `parseAsync` before calling the Code function. It validates the returned value with the effective output schema before any subsequent Workflow or output processing.

The Code function and both schema checks run in the same managed execution environment. The main Kernel host manages data, access to APIs, Run and Execution records, and cancellation.

This supports synchronous and asynchronous refinements/transforms. Authors do not need to parse the same input again inside `fn` or catch framework validation failures themselves.

- Input schemas produce the value passed to business code: `z.output<InputSchema>`.
- Raw function results must fit `z.input<OutputSchema>`.
- After output parsing, adapters receive `z.output<OutputSchema>`.
- A Step's explicit input/output schema replaces the corresponding Code default. The selected schema is parsed once at that boundary.
- A Step input schema must produce a value its target accepts. For a Code that takes a string, `z.number().transform(String)` is valid; `z.number()` is not. An `input.transform` before that schema supplies its **input**, in this example a number.
- Public entry input uses the Loom's public schema, not a second parse through the Code's default input schema.
- Schema callbacks do not gain Kernel capabilities merely because they are asynchronous. Data still has to satisfy the execution-process boundary.

Prepared inputs and raw results must already satisfy the plain-JSON transport contract. Only standalone Code and Agent tools allow `void`. Kernel output parsing cannot repair an untransportable raw result. Convert native JavaScript objects to the agreed business representation before returning them.

Constraint failures and exceptions thrown by callbacks are not automatically the same kind of error. Agent result schemas use the boundary described below, not another application of the Code schema.

## Author-defined validation messages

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

Zod callbacks do not automatically receive CodeContext. Public input parsing occurs before Code context creation, so `context.runtime` is not an implicit argument to an input-schema error callback. A future per-Run language-information contract for validation would need separate confirmation; it must not move business wording or Code tools into Kernel validation policy.

## Shared errors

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
