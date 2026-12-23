import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import {
  type CodeFn,
  type CodeDefinition,
  type JsonValue,
  type ReadIssue,
  type LoomSchema,
  type WorkflowStep,
  loomInputSchema,
  describeDefinition,
  readDefinition,
  readEntryTransform,
  readSchema,
} from "@intloom/loom-sdk/framework";
import { LoomError } from "../errors.ts";

import { assertJsonValue } from "../persistence/json.ts";
import type { InvocationResult, ExecutionMetadata } from "./contracts.ts";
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
  reference: NonNullable<RunProcessBinding["mapInput"]>,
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
      const transform = adapter.value;
      const result = await transform(structuredClone(input));
      validateData(result, "input");
      return result;
    } catch (cause) {
      throw new LoomError(
        cause instanceof LoomError ? cause.type : "execution",
        `mapInput failed at ${location}`,
        { cause, details: { stage: "entry.input.transform" } },
      );
    }
  });
}

async function loadDefinition(
  binding: Pick<RunProcessBinding, "entry" | "inputSchema">,
) {
  const namespace = await import(pathToFileURL(binding.entry.module).href);
  const entry = readDefinition(
    namespace,
    binding.entry.export,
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

export async function prepareCall(binding: RunProcessBinding) {
  const loaded = await loadDefinition(binding);
  const actual = describeDefinition(
    loaded.entry,
    binding.inputSchema ? loaded.inputSchema : undefined,
  );
  if (
    !isDeepStrictEqual(binding.definition, actual.definition) ||
    !isDeepStrictEqual(binding.tools, actual.tools)
  )
    throw new LoomError(
      "load",
      "The executing Loom definition does not match its build",
    );
  return loaded;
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

export async function deliverEntry(
  entry: Extract<ReturnType<typeof readDefinition>, { ok: true }>["entry"],
  input: JsonValue,
  executionId: string,
  completion: InvocationResult,
  signal: AbortSignal,
  peer: Peer,
): Promise<InvocationResult> {
  const transform = entry?.mapOutput;
  if (!transform || completion.result.status !== "succeeded") return completion;
  await peer.request("execution.complete", { executionId, completion });
  return captureExecResult(completion.metadata, signal, () =>
    observeBoundary(peer, "entry.output.transform", async () => {
      try {
        const value = await transform(completion.value, input);
        if (value !== undefined) validateData(value, "output");
        return value;
      } catch (cause) {
        throw new LoomError(
          cause instanceof LoomError ? cause.type : "execution",
          "mapOutput failed",
          {
            cause,
            details: { stage: "entry.output.transform" },
          },
        );
      }
    }),
  );
}

export async function callCode(
  binding: RunProcessBinding,
  peer: Peer,
  signal: AbortSignal,
  begin: (
    input: JsonValue,
    publicInput?: JsonValue,
  ) => Promise<{
    executionId: string;
    input: JsonValue;
    execution: ReturnType<typeof executionContext>;
    metadata: ExecutionMetadata;
  }>,
): Promise<InvocationResult> {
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
  const { input, execution, metadata, executionId } = binding.mapInput
    ? await begin(
        await transformEntryInput(binding.mapInput, validated, peer),
        validated,
      )
    : await begin(validated);
  const completion = await execCode(
    prepared.entry.value,
    input,
    execution,
    metadata,
    signal,
    peer,
  );
  return deliverEntry(
    prepared.entry.entry,
    validated,
    executionId,
    completion,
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
  metadata: ExecutionMetadata,
  signal: AbortSignal,
  peer: Peer,
  step?: WorkflowStep,
): Promise<InvocationResult> {
  const outputSchema = step?.output?.schema ?? definition.outputSchema;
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
      await execution.drainWrites();
      throw cause instanceof LoomError && cause.type !== "cancelled"
        ? cause
        : new LoomError("execution", "Code execution failed", {
            cause,
            details: { stage: "fn" },
          });
    }
    await execution.drain();
    signal.throwIfAborted();
    let value =
      raw === undefined && !step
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
        parsedOutput === undefined && !step
          ? undefined
          : await validateBoundaryData(peer, parsedOutput, "output");
    }
    return value;
  });
}
