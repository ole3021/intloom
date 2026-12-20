# Implemented subset and explicit gaps

This experimental interpreter uses the SDK's public `framework` readers and contains no Kernel/CLI imports. Its implementation target is Loom declaration format 0.6 at repository baseline `2919f13e0de843e2c036c3068b5b6e7e2bd01e40`.

Supported:

- A trusted, already built standalone package selected by directory, with `loom.json` and its installed JavaScript dependencies.
- Manifest validation, concrete module/export selection, entry kind matching, public input schema/default `LoomInput`, and asynchronous `fromEntryInput`.
- Code entry, Agent entry and flat forward-only Workflow. Public input is parsed once; a Code entry does not reparse its component input schema. Step schemas override Code defaults. Agent result schemas are parsed before distinct Step output schemas. Async transforms are awaited.
- Agent invocation instructions, packaged `SKILL.md` bodies, result JSON Schema guidance, final JSON parsing and the original executable result schema. Same-package Code tools receive the same run context. Tool inputs without a schema accept only `{}`. Tool dispatch is serialized and bounded by `maxToolCalls` (default 100); an attempted failure remains fatal even if an adapter catches it.
- `context.mode`, run ID, time, working/temp directories, Loom identity and host runtime metadata. `context.signal` is cooperative cancellation.
- `fs.read`, `write`, `save`, `mkdir`; paths resolve against `workDir`. Save uses exclusive creation unless overwrite is requested, requires a path inside `workDir`, and records confirmed files. These operations are ordinary trusted local filesystem calls, not a security sandbox.
- Run-local in-memory `storage.get/set/delete`. Values must be plain JSON. Calls with `scope: "loom"` are rejected.
- `process.run` validates the SDK command request (including required absolute `cwd`), starts one direct child without a shell, captures a combined bounded output (default 64 KiB), and returns a `ProcessReceipt`. The child receives only inherited `PATH`, `TMPDIR` when present, and explicit request `env`; it does not inherit other parent environment variables. A nonzero exit is a receipt, not an automatic thrown business error. Default timeout is 30 seconds; supplied `timeoutMs` and AbortSignal terminate the child. Process-group cleanup, descendants and crash recovery are not equivalent to Kernel. Split UTF-8 boundaries in truncated output may contain replacement characters.
- Technical results, in-memory ordered execution events and counts, declared output existence observations. Missing static output is reported independently and does not convert normal technical completion into failure.

Unsupported or non-equivalent:

- `usage: project`, npm discovery/acquisition, nested Workflow, cross-Loom calls, conversational Agent and patch mode.
- Durable run state/history/Store, transactions, crash settlement, continuation, durable user questions, other filesystem operations and storage listing. Reading `context.kernel` fails explicitly rather than fabricating a Kernel identity.
- Managed processes, forced interruption, time/token/money limits, model-purpose preflight, provider compatibility, built-in model/tool loop and usage accounting. `maxAgentCalls` only counts Agent invocations; the adapter owns the number of model rounds inside each invocation. An ignored AbortSignal cannot stop arbitrary JavaScript.
- Historical immutable artifact bytes, semantic business acceptance or equivalent Kernel error taxonomy.

API:

```text
executeLoom({ directory, input, workDir, invokeAgent,
              signal?, maxAgentCalls? = Infinity, maxToolCalls? = 100 })
  -> { status: "succeeded" | "failed" | "cancelled",
       value?, error?, events, counts, files, outputs }

invokeAgent({ prompt, instructions, resultSchema?, tools,
              thinking?, signal, stepName? })
  -> string | { text: string, usage?: unknown }

tools[] = { name, description, parameters, execute(input) }
counts = { agentCalls, codeCalls, toolCalls, processCalls }
```

The callback receives the final prepared instructions including selected Skills and result-shape guidance. Usage belongs to the adapter's own evidence log; the interpreter does not estimate or fabricate it. Errors retain their name and message. Events omit prompts, arguments and returned business bodies.

Four different claims must remain separate: reading a package, completing its task, obeying the supported execution subset, and matching Kernel guarantees. Passing this interpreter's tests supports only the third claim for the tested subset; Case outcomes and independent evaluation supply separate evidence.
