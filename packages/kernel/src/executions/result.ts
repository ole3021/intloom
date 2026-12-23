import type { JsonValue } from "@intloom/loom-sdk/framework";
import { LoomError, toErrorData } from "../errors.ts";
import type { InvocationResult, ExecutionMetadata } from "./contracts.ts";

export async function captureExecResult(
  metadata: ExecutionMetadata,
  signal: AbortSignal,
  invoke: () => Promise<JsonValue | undefined>,
): Promise<InvocationResult> {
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
