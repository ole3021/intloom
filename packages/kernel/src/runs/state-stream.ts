import type { DatabaseSync } from "node:sqlite";
import { transaction } from "../persistence/database.ts";
import {
  cursorPosition,
  cursorScope,
  encodeCursor,
} from "../persistence/pagination.ts";
import type { RunRecords } from "./records.ts";
import { readRunState } from "./state.ts";
import {
  RunStateGapError,
  type ObserveRunStateOptions,
  type RunStateChange,
  type RunStateSnapshot,
  type RunStateUpdate,
} from "./state-view.ts";

export function runStateStream(
  database: DatabaseSync,
  dataDir: string,
  runs: RunRecords,
  closed: AbortSignal,
) {
  const head = database.prepare(
    "SELECT COALESCE(MAX(revision), 0) AS revision FROM run_state_updates WHERE run_id = ?",
  );
  const updates = database.prepare(
    "SELECT revision, change FROM run_state_updates WHERE run_id = ? AND revision > ? ORDER BY revision LIMIT 100",
  );
  function revision(runId: string) {
    return Number(head.get(runId)?.revision);
  }

  return {
    snapshot(runId: string): RunStateSnapshot {
      return transaction(
        database,
        () => {
          const state = readRunState(database, runs.require(runId));
          const current = revision(runId);
          return {
            state,
            revision: current,
            cursor: encodeCursor(
              cursorScope([dataDir, "run-state", runId]),
              current,
            ),
          };
        },
        "read",
      );
    },
    observe(
      runId: string,
      options: ObserveRunStateOptions,
    ): AsyncIterableIterator<RunStateUpdate> {
      runs.require(runId);
      const scope = cursorScope([dataDir, "run-state", runId]);
      const from = cursorPosition(options.cursor, scope);
      if (typeof from !== "number")
        throw new Error("A Run state snapshot cursor is required");
      if (from > revision(runId)) throw new RunStateGapError(runId);
      const controller = new AbortController();
      const signal = AbortSignal.any([
        closed,
        controller.signal,
        ...(options.signal ? [options.signal] : []),
      ]);
      async function* follow(position: number) {
        while (!signal.aborted) {
          const rows = updates.all(runId, position);
          for (const row of rows) {
            if (signal.aborted) return;
            const next = Number(row.revision);
            if (next !== position + 1) throw new RunStateGapError(runId);
            const previousCursor = encodeCursor(scope, position);
            position = next;
            yield {
              runId,
              previousCursor,
              cursor: encodeCursor(scope, next),
              revision: next,
              change: JSON.parse(row.change as string) as RunStateChange,
            };
          }
          if (rows.length) continue;
          // Local commits wake immediately; other processes do not share this emitter.
          await new Promise<void>((resolve) => {
            const wake = () => {
              clearTimeout(timer);
              unsubscribe();
              signal.removeEventListener("abort", wake);
              resolve();
            };
            const timer = setTimeout(wake, 250);
            const unsubscribe = runs.subscribe(runId, wake);
            signal.addEventListener("abort", wake, { once: true });
          });
        }
      }
      const iterator = follow(from);
      return {
        [Symbol.asyncIterator]() {
          return this;
        },
        next: () => iterator.next(),
        return: () => {
          controller.abort();
          return iterator.return(undefined);
        },
        throw: (error) => {
          controller.abort();
          return iterator.throw(error);
        },
      };
    },
  };
}
