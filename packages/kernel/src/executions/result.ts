import type { JsonValue } from "@intloom/loom-sdk";
import { LoomError, toErrorData } from "../errors.ts";
import type { ExecResult, ExecutionMetadata } from "./contracts.ts";

export async function captureExecutionResult(
  metadata: ExecutionMetadata,
  signal: AbortSignal,
  invoke: () => Promise<JsonValue | undefined>,
): Promise<ExecResult> {
  try {
    signal.throwIfAborted();
    const value = await invoke();
    signal.throwIfAborted();
    return {
      result: { status: "succeeded" },
      ...(value === undefined ? {} : { value }),
      metadata,
    };
  } catch (cause) {
    const error = signal.aborted
      ? signal.reason instanceof LoomError && signal.reason.type === "cancelled"
        ? signal.reason
        : new LoomError("cancelled", "Execution cancelled")
      : cause instanceof LoomError
        ? cause
        : new LoomError("execution", "Execution failed", { cause });
    return {
      result: {
        status: error.type === "cancelled" ? "cancelled" : "failed",
        error: toErrorData(error),
      },
      metadata,
    };
  }
}
