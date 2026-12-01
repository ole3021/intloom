import { pathToFileURL } from "node:url";
import {
  type CodeFn,
  type CodeDefinition,
  type JsonValue,
  type Diagnostic,
  type LoomSchema,
  loomInputSchema,
  readDefinition,
  readSchema,
} from "@intloom/loom-sdk";
import { z } from "zod";
import { LoomError } from "../errors.ts";
import type { LoomInputDescription } from "../installations/contracts.ts";
import { assertJsonValue } from "../persistence/json.ts";
import type { ExecResult, ExecutionMetadata } from "./contracts.ts";
import type { executionContext } from "./context.ts";
import { executeCode } from "./execute.ts";
import type { Peer, RunProcessBinding } from "./protocol.ts";
import { observeBoundary } from "./boundary.ts";
import { captureExecutionResult } from "./result.ts";

function invalidExport(
  diagnostics: readonly Diagnostic[],
  module: string,
): never {
  throw new LoomError("load", "Could not read the Loom definition", {
    details: {
      module,
      issues: diagnostics.map(({ code, message, path }) => ({
        code,
        message,
        path: path ?? [],
      })),
    },
    info: "Check the Loom declarations and build the package again.",
  });
}

export async function prepareCall(
  binding: Pick<RunProcessBinding, "entry" | "inputSchema">,
) {
  const entry = readDefinition(
    await import(pathToFileURL(binding.entry.module).href),
    binding.entry.export,
    binding.entry.kind,
  );
  if (!entry.ok) invalidExport(entry.diagnostics, binding.entry.module);
  if (!binding.inputSchema) return { entry, inputSchema: loomInputSchema };
  const schema = readSchema(
    await import(pathToFileURL(binding.inputSchema.module).href),
    binding.inputSchema.export,
  );
  if (!schema.ok) invalidExport(schema.diagnostics, binding.inputSchema.module);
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
  begin: (input: JsonValue) => Promise<{
    input: JsonValue;
    execution: ReturnType<typeof executionContext>;
    metadata: ExecutionMetadata;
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
  const { input, execution, metadata } = await begin(validated);
  return invokeCode(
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

export async function invokeCode(
  definition: CodeDefinition<never, unknown>,
  input: JsonValue,
  execution: ReturnType<typeof executionContext>,
  metadata: ExecutionMetadata,
  signal: AbortSignal,
  peer: Peer,
  outputSchema = definition.outputSchema,
): Promise<ExecResult> {
  return captureExecutionResult(metadata, signal, async () => {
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
