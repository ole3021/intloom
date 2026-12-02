import { pathToFileURL } from "node:url";
import {
  type CodeFn,
  type CodeDefinition,
  type JsonValue,
  type ReadIssue,
  type LoomSchema,
  loomInputSchema,
  readDefinition,
  readEntryTransform,
  readSchema,
} from "@intloom/loom-sdk/framework";
import { z } from "zod";
import { LoomError } from "../errors.ts";
import type { LoomInputDescription } from "../installations/contracts.ts";
import { assertJsonValue } from "../persistence/json.ts";
import type { ExecResult, ExeMetadata } from "./contracts.ts";
import type { executionContext } from "./context.ts";
import { executeCode } from "./execute.ts";
import type { Peer, RunProcessBinding } from "./process/protocol.ts";
import { observeBoundary } from "./boundary.ts";
import { captureExecResult } from "./result.ts";

function invalidExport(issues: readonly ReadIssue[], module: string): never {
  throw new LoomError("load", "Could not read the Loom definition", {
    details: {
      module,
      issues: issues.map(({ code, message, path }) => ({
        code,
        message,
        path,
      })),
    },
    info: "Check the Loom declarations and build the package again.",
  });
}

export async function transformEntryInput(
  reference: NonNullable<RunProcessBinding["fromEntryInput"]>,
  input: JsonValue,
  peer: Peer,
) {
  return observeBoundary(peer, "entry.input.transform", async () => {
    const location = `${reference.module}#${reference.export}`;
    try {
      const adapter = readEntryTransform(
        await import(pathToFileURL(reference.module).href),
        reference.export,
      );
      if (!adapter.ok) invalidExport(adapter.issues, reference.module);
      const result = await adapter.value(structuredClone(input));
      validateData(result, "input");
      return result;
    } catch (cause) {
      throw new LoomError(
        cause instanceof LoomError ? cause.type : "execution",
        `fromEntryInput failed at ${location}`,
        { cause, details: { stage: "entry.input.transform" } },
      );
    }
  });
}

// Earlier 0.6 artifacts have untagged Code in entry, Step and Agent-tool slots.
// The compiled reference selects the entry; ordinary module exports are never scanned.
function tagCompiledCode(value: unknown): unknown {
  if (value && typeof value === "object" && !("kind" in value) && "fn" in value)
    return { ...value, kind: "code" };
  return value;
}

function compiledExec(value: unknown): unknown {
  if (
    value &&
    typeof value === "object" &&
    "kind" in value &&
    value.kind === "agent" &&
    "tools" in value &&
    Array.isArray(value.tools)
  )
    return { ...value, tools: value.tools.map(tagCompiledCode) };
  return tagCompiledCode(value);
}

export async function prepareCall(
  binding: Pick<RunProcessBinding, "entry" | "inputSchema">,
) {
  const namespace = await import(pathToFileURL(binding.entry.module).href);
  const name = binding.entry.export;
  const selected: unknown = namespace[name];
  let definition = compiledExec(selected);
  if (
    binding.entry.kind === "workflow" &&
    selected &&
    typeof selected === "object" &&
    "steps" in selected &&
    Array.isArray(selected.steps)
  ) {
    definition = {
      ...selected,
      steps: selected.steps.map((step: unknown) =>
        step && typeof step === "object" && "exec" in step
          ? { ...step, exec: compiledExec(step.exec) }
          : step,
      ),
    };
  }
  const entry = readDefinition(
    Object.hasOwn(namespace, name) ? { [name]: definition } : namespace,
    name,
    binding.entry.kind,
  );
  if (!entry.ok) invalidExport(entry.issues, binding.entry.module);
  if (!binding.inputSchema) return { entry, inputSchema: loomInputSchema };
  if (binding.inputSchema.property) {
    if (
      entry.kind !== "workflow" ||
      !entry.value.inputSchema ||
      binding.inputSchema.module !== binding.entry.module ||
      binding.inputSchema.export !== binding.entry.export
    )
      throw new LoomError(
        "load",
        "The compiled input schema does not match the Workflow entry",
      );
    return { entry, inputSchema: entry.value.inputSchema };
  }
  const schema = readSchema(
    await import(pathToFileURL(binding.inputSchema.module).href),
    binding.inputSchema.export,
  );
  if (!schema.ok) invalidExport(schema.issues, binding.inputSchema.module);
  return { entry, inputSchema: schema.value };
}

export function describeInput(
  schema: LoomSchema,
  kind: LoomInputDescription["kind"],
): LoomInputDescription {
  try {
    const description = z.toJSONSchema(schema, { io: "input" });
    const parsed = z.record(z.string(), z.json()).safeParse(description);
    if (parsed.success) return { kind, schema: parsed.data };
  } catch {
    // Some Zod effects have no JSON Schema representation. The executable schema remains authoritative.
  }
  return { kind };
}

export async function parseBoundary(
  schema: LoomSchema,
  value: unknown,
  stage: "input" | "output",
) {
  let result: Awaited<ReturnType<LoomSchema["safeParseAsync"]>>;
  try {
    result = await schema.safeParseAsync(value);
  } catch (cause) {
    throw new LoomError("execution", `Loom ${stage} schema raised an error`, {
      cause,
      details: { stage },
    });
  }
  if (!result.success)
    throw new LoomError(
      "validation",
      `Loom ${stage} did not match its schema`,
      {
        cause: result.error,
        details: {
          stage,
          issues: result.error.issues.map(({ code, path, message }) => ({
            code,
            message,
            path: path.map((part) =>
              typeof part === "symbol" ? String(part) : part,
            ),
          })),
        },
        info:
          stage === "input"
            ? "Correct the indicated input fields and try again."
            : "Check the returned value and output schema.",
      },
    );
  return result.data;
}

export function validateData(
  value: unknown,
  stage: "input" | "raw-output" | "output",
): asserts value is JsonValue {
  try {
    assertJsonValue(value);
  } catch (cause) {
    throw new LoomError("validation", `Loom ${stage} must be JSON data`, {
      cause,
      details: { stage },
    });
  }
}

export async function callCode(
  binding: RunProcessBinding,
  peer: Peer,
  signal: AbortSignal,
  begin: (
    input: JsonValue,
    publicInput?: JsonValue,
  ) => Promise<{
    input: JsonValue;
    execution: ReturnType<typeof executionContext>;
    metadata: ExeMetadata;
  }>,
): Promise<ExecResult> {
  let prepared: Awaited<ReturnType<typeof prepareCall>>;
  try {
    prepared = await prepareCall(binding);
  } catch (cause) {
    throw cause instanceof LoomError
      ? cause
      : new LoomError("load", "Could not load the Loom modules", { cause });
  }
  signal.throwIfAborted();
  if (prepared.entry.kind !== "code")
    throw new LoomError("load", "This runtime executes Code entries only");
  const parsed = await observeBoundary(peer, "entry.input.schema", () =>
    parseBoundary(prepared.inputSchema, binding.input, "input"),
  );
  signal.throwIfAborted();
  const validated = await validateBoundaryData(peer, parsed, "input");
  const { input, execution, metadata } = binding.fromEntryInput
    ? await begin(
        await transformEntryInput(binding.fromEntryInput, validated, peer),
        validated,
      )
    : await begin(validated);
  return execCode(
    prepared.entry.value,
    input,
    execution,
    metadata,
    signal,
    peer,
  );
}

export function validateBoundaryData(
  peer: Peer,
  value: unknown,
  stage: "input" | "raw-output" | "output",
) {
  return observeBoundary(peer, `${stage}.json`, () => {
    validateData(value, stage);
    return value;
  });
}

export async function execCode(
  definition: CodeDefinition<never, unknown>,
  input: JsonValue,
  execution: ReturnType<typeof executionContext>,
  metadata: ExeMetadata,
  signal: AbortSignal,
  peer: Peer,
  outputSchema = definition.outputSchema,
): Promise<ExecResult> {
  return captureExecResult(metadata, signal, async () => {
    let raw: unknown;
    try {
      raw = await observeBoundary(peer, "code.fn", () =>
        executeCode(
          definition.fn as CodeFn<JsonValue, unknown>,
          input,
          execution.context,
        ),
      );
    } catch (cause) {
      throw cause instanceof LoomError && cause.type !== "cancelled"
        ? cause
        : new LoomError("execution", "Code execution failed", {
            cause,
            details: { stage: "fn" },
          });
    }
    signal.throwIfAborted();
    let value =
      raw === undefined
        ? undefined
        : await validateBoundaryData(peer, raw, "raw-output");
    if (outputSchema) {
      const parsedOutput = await observeBoundary(
        peer,
        "component.output.schema",
        () => parseBoundary(outputSchema, raw, "output"),
      );
      signal.throwIfAborted();
      value =
        parsedOutput === undefined
          ? undefined
          : await validateBoundaryData(peer, parsedOutput, "output");
    }
    await execution.drain();
    return value;
  });
}
