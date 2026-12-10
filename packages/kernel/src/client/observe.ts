import { setTimeout as delay } from "node:timers/promises";
import {
  mergeRunStateUpdate,
  RunStateGapError,
  type RunStateSnapshot,
} from "../protocol/event.ts";
import { KernelEndpointUnavailableError } from "../protocol/service.ts";
import { connectKernel, type KernelClient } from "./http.ts";
import { probeKernel } from "./local.ts";

function isDisconnect(error: unknown) {
  return (
    error instanceof TypeError ||
    error instanceof KernelEndpointUnavailableError ||
    (error instanceof DOMException && error.name === "TimeoutError")
  );
}

async function reconnectClient(client: KernelClient) {
  try {
    return await connectKernel(client.info.port);
  } catch (error) {
    if (!isDisconnect(error)) throw error;
    const replacement = await probeKernel({ dataDir: client.info.dataDir });
    if (!replacement) throw error;
    return replacement;
  }
}

/** Resume reads from the last applied update. Writes are never replayed. */
export async function* observeRun(
  client: KernelClient,
  runId: string,
  options: {
    signal: AbortSignal;
    onDisconnect?: () => void;
    reconnect?: () => Promise<KernelClient>;
  },
): AsyncGenerator<RunStateSnapshot> {
  const { signal } = options;
  let snapshot: RunStateSnapshot | undefined;
  let disconnected = false;
  while (!signal.aborted) {
    try {
      if (disconnected) {
        await delay(200, undefined, { signal });
        const next = await (options.reconnect?.() ?? reconnectClient(client));
        if (next.info.dataDir !== client.info.dataDir)
          throw new Error(
            "Cannot follow this Run in a different Kernel data directory",
          );
        client = next;
        if (signal.aborted) return;
      }
      if (!snapshot) {
        const read = await client.call("state", { runId }, signal);
        if (read.status !== "found")
          throw new Error(`Run does not exist: ${runId}`);
        disconnected = false;
        snapshot = read.snapshot;
        yield snapshot;
      }
      if (snapshot.state.status.kind === "ended" || signal.aborted) return;
      for await (const event of client.subscribeRunState(runId, {
        cursor: snapshot.cursor,
        signal,
        fileDeltas: true,
      })) {
        disconnected = false;
        if (!event.updateState) continue;
        const next = mergeRunStateUpdate(snapshot, event.updateState);
        if (next === snapshot) continue;
        snapshot = next;
        yield snapshot;
        if (snapshot.state.status.kind === "ended") return;
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof RunStateGapError) {
        snapshot = undefined;
        disconnected = false;
        continue;
      }
      if (!isDisconnect(error)) throw error;
    }
    if (signal.aborted) return;
    if (!disconnected) options.onDisconnect?.();
    disconnected = true;
  }
}
