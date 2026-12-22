import type { AgentAdapter } from "../executions/contracts.ts";
import { LoomError } from "../errors.ts";
import type { ModelRef, ProviderConnection } from "./contracts.ts";
import { runProvider } from "./transport.ts";

export function createProviderAdapter(
  connection: ProviderConnection,
  ref: ModelRef,
): AgentAdapter {
  if (ref.type !== connection.type || ref.instance !== connection.instance)
    throw new LoomError(
      "validation",
      "Model reference does not match the Provider connection",
    );
  return (request, signal, invokeTool, recordReceipt, requestStarted) =>
    runProvider(
      connection,
      { action: "generate", ref, request },
      signal,
      invokeTool,
      recordReceipt,
      requestStarted,
    );
}
