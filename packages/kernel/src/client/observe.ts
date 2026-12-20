import type { HistorySummary } from "../runs/history/view.ts";
import type { RunOutcome } from "../protocol/outcome.ts";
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

async function reconnectClient(client: KernelClient, signal: AbortSignal) {
  try {
    return await connectKernel(client.info.port, signal);
  } catch (error) {
    if (!isDisconnect(error)) throw error;
    const replacement = await probeKernel(
      { dataDir: client.info.dataDir },
      signal,
    );
    if (!replacement) throw error;
    return replacement;
  }
}

type ObservationOptions = {
  signal: AbortSignal;
  onDisconnect?: () => void;
  reconnect?: () => Promise<KernelClient | undefined>;
};

export async function readRunHistory(
  client: KernelClient,
  runId: string,
  signal?: AbortSignal,
  through?: string,
) {
  const entries: HistorySummary[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.call(
      "history",
      { runId, ...(through && { through }), ...(cursor && { cursor }) },
      signal,
    );
    if (page.status === "not-found") return page;
    entries.push(...page.entries);
    cursor = page.nextCursor;
  } while (cursor);
  return { status: "found" as const, entries };
}

export interface RunObservation extends RunStateSnapshot {
  readonly history: readonly HistorySummary[];
  readonly disconnected?: boolean;
  readonly outcome?: RunOutcome;
}

/** The history position includes facts with no state change. The revision chain only advances on updates. */
async function* follow(
  client: KernelClient,
  runId: string,
  options: ObservationOptions,
  withHistory: boolean,
): AsyncGenerator<RunObservation> {
  const { signal } = options;
  let snapshot: RunStateSnapshot | undefined;
  let after: string | undefined;
  let history: HistorySummary[] = [];
  let disconnected = false;
  while (!signal.aborted) {
    try {
      if (disconnected) {
        await delay(200, undefined, { signal });
        const next = await (options.reconnect?.() ??
          reconnectClient(client, signal));
        if (!next) continue;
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
        if (withHistory) {
          const page = await readRunHistory(
            client,
            runId,
            signal,
            read.snapshot.cursor,
          );
          if (page.status !== "found")
            throw new Error(`Run does not exist: ${runId}`);
          history = page.entries;
        }
        snapshot = read.snapshot;
        after = snapshot.cursor;
        disconnected = false;
        if (!withHistory || snapshot.state.status.kind !== "ended")
          yield { ...snapshot, history: [...history] };
      } else if (disconnected && withHistory) {
        yield { ...snapshot, history: [...history] };
      }
      if (snapshot.state.status.kind !== "ended") {
        if (after) snapshot = { ...snapshot, cursor: after };
        for await (const event of client.subscribeRunState(runId, {
          cursor: snapshot.cursor,
          signal,
          fileDeltas: true,
        })) {
          disconnected = false;
          const next: RunStateSnapshot = event.updateState
            ? mergeRunStateUpdate(snapshot, event.updateState)
            : snapshot;
          const added =
            withHistory &&
            event.entry.historyId > (history.at(-1)?.historyId ?? 0);
          if (added) history.push(event.entry);
          if (next === snapshot && !added) continue;
          snapshot = next;
          after = event.cursor;
          if (withHistory && snapshot.state.status.kind === "ended") break;
          yield { ...snapshot, history: [...history] };
          if (snapshot.state.status.kind === "ended") return;
        }
      }
      if (snapshot.state.status.kind === "ended") {
        if (withHistory) {
          const read = await client.call("result", { runId }, signal);
          if (read.status === "not-ready") {
            snapshot = undefined;
            continue;
          }
          if (read.status === "not-found")
            throw new Error(`Run does not exist: ${runId}`);
          yield { ...snapshot, history, outcome: read.outcome };
        }
        return;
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
    if (!disconnected) {
      options.onDisconnect?.();
      if (snapshot && withHistory)
        yield { ...snapshot, history: [...history], disconnected: true };
    }
    disconnected = true;
  }
}

/** Resume reads from the last applied update. Writes are never replayed. */
export async function* observeRun(
  client: KernelClient,
  runId: string,
  options: ObservationOptions,
): AsyncGenerator<RunStateSnapshot> {
  for await (const { state, revision, cursor } of follow(
    client,
    runId,
    options,
    false,
  ))
    yield { state, revision, cursor };
}
export function observeRunHistory(
  client: KernelClient,
  runId: string,
  options: ObservationOptions,
) {
  return follow(client, runId, options, true);
}
