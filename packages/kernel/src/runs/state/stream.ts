import type { DatabaseSync } from "node:sqlite";
import { runPosition } from "./cursor.ts";
import { transaction } from "../../persistence/database.ts";
import { encodeCursor } from "../../persistence/pagination.ts";
import type { RunRecords } from "../records.ts";
import { readRunState } from "./projection.ts";
import { runStatus } from "../outcome.ts";
import { historyDetail } from "../history/query.ts";
import { historySummary } from "../history/view.ts";
import {
  RunStateGapError,
  type SubscribeRunStateOptions,
  type RunStateChange,
  type RunStateSnapshot,
  type RunStateEvent,
} from "../../protocol/event.ts";

export function runStateStream(
  database: DatabaseSync,
  dataDir: string,
  runs: Pick<RunRecords, "require"> & Partial<Pick<RunRecords, "subscribe">>,
  closed: AbortSignal,
) {
  const updates = database.prepare(
    `SELECT e.sequence,e.record,u.revision,u.change FROM run_events e
      LEFT JOIN run_state_updates u ON u.history_id=e.sequence
      WHERE e.run_id=? AND e.sequence>? ORDER BY e.sequence LIMIT 100`,
  );
  return {
    snapshot(runId: string): RunStateSnapshot {
      return transaction(
        database,
        () => {
          const state = readRunState(database, runs.require(runId, "state"));
          const current = runPosition(database, dataDir, runId);
          return {
            state,
            revision: current.revision,
            cursor: encodeCursor(
              current.scope,
              `${current.revision}:${current.sequence}`,
            ),
          };
        },
        "read",
      );
    },
    observe(
      runId: string,
      options: SubscribeRunStateOptions,
    ): AsyncIterableIterator<RunStateEvent> {
      if (options.cursor === undefined) throw new RunStateGapError(runId);
      const { scope, revision, sequence } = runPosition(
        database,
        dataDir,
        runId,
        options.cursor,
      );
      const controller = new AbortController();
      const signal = AbortSignal.any([
        closed,
        controller.signal,
        ...(options.signal ? [options.signal] : []),
      ]);
      async function* follow(position: number, applied: number) {
        let previousCursor = options.cursor;
        while (!signal.aborted) {
          const rows = updates.all(runId, position);
          for (const row of rows) {
            if (signal.aborted) return;
            position = Number(row.sequence);
            const entry = historySummary(
              historyDetail(position, String(row.record)),
            );
            if (row.revision === null) {
              yield {
                entry,
                cursor: encodeCursor(scope, `${applied}:${position}`),
              };
              continue;
            }
            const next = Number(row.revision);
            if (next !== applied + 1) throw new RunStateGapError(runId);
            applied = next;
            const cursor = encodeCursor(scope, `${next}:${position}`);
            // Replayed revisions use the conclusion saved at that point in history.
            const { file, ...change } = JSON.parse(
              row.change as string,
            ) as RunStateChange;
            const set = { ...change.set };
            if (set.resultReady !== undefined)
              set.status = runStatus(set.conclusion?.status);
            const updateState = {
              runId,
              previousCursor,
              cursor,
              revision: next,
              change: {
                ...change,
                set,
                ...(file && { file }),
              },
            };
            previousCursor = cursor;
            yield { entry, cursor, updateState };
          }
          if (rows.length) continue;
          // Local commits wake immediately; other processes do not share this emitter.
          await new Promise<void>((resolve) => {
            const wake = () => {
              clearTimeout(timer);
              unsubscribe?.();
              signal.removeEventListener("abort", wake);
              resolve();
            };
            const timer = setTimeout(wake, 250);
            const unsubscribe = runs.subscribe?.(runId, wake);
            signal.addEventListener("abort", wake, { once: true });
          });
        }
      }
      const iterator = follow(sequence, revision);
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
